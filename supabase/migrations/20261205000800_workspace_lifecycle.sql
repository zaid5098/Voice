BEGIN;

ALTER TABLE public.businesses ADD COLUMN prospect_status_before_archive text
  CHECK (prospect_status_before_archive IN ('draft','reviewed','demo_ready','shared','interested','converted'));

-- Existing policies continue to call the tenant predicate.
CREATE OR REPLACE FUNCTION app_private.is_business_member(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (
    SELECT FROM public.business_members m JOIN public.businesses b ON b.id=m.business_id
    WHERE m.business_id=target AND m.user_id=auth.uid()
      AND b.client_status IN ('pilot','active','paused') AND b.prospect_status<>'archived'
  );
$$;

CREATE FUNCTION public.admin_business_directory() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM app_private.require_admin();
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(d) ORDER BY d.name,d.id) FROM (
    SELECT b.id,b.name,b.timezone,b.prospect_status,b.client_status,p.status AS profile_status
    FROM public.businesses b LEFT JOIN LATERAL (
      SELECT status FROM public.business_profiles WHERE business_id=b.id ORDER BY revision DESC LIMIT 1
    ) p ON true
  ) d),'[]'::jsonb);
END;
$$;

CREATE FUNCTION app_private.business_deletion_blockers(target uuid) RETURNS text[]
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN b.prospect_status<>'archived' THEN 'Archive this business first.' END,
    CASE WHEN b.client_status<>'none' THEN 'The business has a client history.' END,
    CASE WHEN EXISTS (SELECT FROM public.business_members WHERE business_id=target) THEN 'Client memberships exist.' END,
    CASE WHEN EXISTS (SELECT FROM public.agents WHERE business_id=target)
      OR EXISTS (SELECT FROM public.mock_workflows WHERE business_id=target)
      OR EXISTS (SELECT FROM public.workflow_operations WHERE business_id=target) THEN 'Workflow or workflow activity exists.' END,
    CASE WHEN EXISTS (SELECT FROM public.demo_links WHERE business_id=target) THEN 'Demo links exist.' END,
    CASE WHEN EXISTS (SELECT FROM public.sessions WHERE business_id=target)
      OR EXISTS (SELECT FROM public.webhook_events WHERE business_id=target) THEN 'Call or webhook activity exists.' END
  ],NULL)
  FROM public.businesses b WHERE b.id=target;
$$;

CREATE FUNCTION public.admin_business_access(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM app_private.require_admin();
  IF NOT EXISTS (SELECT FROM public.businesses WHERE id=target) THEN RAISE no_data_found; END IF;
  RETURN jsonb_build_object(
    'blockers',app_private.business_deletion_blockers(target),
    'members',coalesce((SELECT jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'role',m.role)
      ORDER BY u.email,u.id) FROM public.business_members m JOIN auth.users u ON u.id=m.user_id WHERE m.business_id=target),'[]'::jsonb)
  );
END;
$$;

CREATE FUNCTION public.admin_set_business_archived(target uuid, archived boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.businesses; new_status text;
BEGIN
  PERFORM app_private.require_admin();
  SELECT * INTO STRICT b FROM public.businesses WHERE id=target FOR UPDATE;
  IF archived IS NULL THEN RAISE EXCEPTION 'Choose archive or restore.'; END IF;
  IF archived=(b.prospect_status='archived') THEN RETURN; END IF;
  IF EXISTS (SELECT FROM public.workflow_operations WHERE business_id=target AND state IN ('pending','uncertain')) THEN
    RAISE EXCEPTION 'Reconcile pending workflow activity before changing archive status.';
  END IF;
  new_status:=CASE WHEN archived THEN 'archived' ELSE coalesce(b.prospect_status_before_archive,
    CASE WHEN b.client_status='none' THEN 'draft' ELSE 'converted' END) END;
  UPDATE public.businesses SET prospect_status=new_status,
    prospect_status_before_archive=CASE WHEN archived THEN b.prospect_status END,updated_at=now() WHERE id=target;
  INSERT INTO public.audit_events(business_id,actor_id,action,metadata)
    VALUES(target,auth.uid(),CASE WHEN archived THEN 'archive_business' ELSE 'restore_business' END,
      jsonb_build_object('previous',b.prospect_status,'current',new_status));
END;
$$;

CREATE FUNCTION public.admin_delete_business(target uuid, confirm_name text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.businesses; blockers text[];
BEGIN
  PERFORM app_private.require_admin();
  SELECT * INTO STRICT b FROM public.businesses WHERE id=target FOR UPDATE;
  IF confirm_name IS DISTINCT FROM b.name THEN RAISE EXCEPTION 'Enter the exact business name.'; END IF;
  blockers:=app_private.business_deletion_blockers(target);
  IF cardinality(blockers)>0 THEN RAISE EXCEPTION 'Deletion blocked. %',array_to_string(blockers,' '); END IF;
  -- Detach existing audit entries and retain the original business ID.
  UPDATE public.audit_events SET business_id=NULL,metadata=metadata || jsonb_build_object('deleted_business_id',target)
    WHERE business_id=target;
  INSERT INTO public.audit_events(actor_id,action,metadata)
    VALUES(auth.uid(),'delete_business',jsonb_build_object('deleted_business_id',target));
  DELETE FROM public.business_profiles WHERE business_id=target;
  DELETE FROM public.businesses WHERE id=target;
END;
$$;

CREATE FUNCTION public.admin_set_business_member(target uuid, account_email text, member_role text, account_id_arg uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.businesses; account_id uuid; previous_role text;
BEGIN
  PERFORM app_private.require_admin();
  SELECT * INTO STRICT b FROM public.businesses WHERE id=target FOR UPDATE;
  IF member_role IS NOT NULL AND member_role NOT IN ('owner','viewer') THEN RAISE EXCEPTION 'Choose a client role.'; END IF;
  IF account_id_arg IS NOT NULL THEN
    SELECT u.id INTO account_id FROM auth.users u JOIN public.business_members m ON m.user_id=u.id
    WHERE u.id=account_id_arg AND m.business_id=target
      AND (member_role IS NULL OR (u.email_confirmed_at IS NOT NULL AND u.deleted_at IS NULL));
  ELSE
    IF member_role IS NULL THEN RAISE EXCEPTION 'Select an existing membership to revoke.'; END IF;
    IF nullif(btrim(account_email),'') IS NULL THEN RAISE EXCEPTION 'Enter the client account email.'; END IF;
    SELECT id INTO account_id FROM auth.users WHERE lower(email)=lower(btrim(account_email))
      AND email_confirmed_at IS NOT NULL AND deleted_at IS NULL;
  END IF;
  IF account_id IS NULL THEN RAISE EXCEPTION 'An existing confirmed client account is required.'; END IF;
  SELECT role INTO previous_role FROM public.business_members WHERE business_id=target AND user_id=account_id;
  IF member_role IS NOT NULL THEN
    IF b.client_status NOT IN ('pilot','active','paused') OR b.prospect_status='archived' THEN
      RAISE EXCEPTION 'Membership requires a pilot, active or paused client business outside the archive.';
    END IF;
    IF EXISTS (SELECT FROM public.agency_roles WHERE user_id=account_id) THEN RAISE EXCEPTION 'Use a separate client account.'; END IF;
  END IF;
  IF previous_role IS NOT DISTINCT FROM member_role THEN RETURN; END IF;
  IF member_role IS NULL THEN
    DELETE FROM public.business_members WHERE business_id=target AND user_id=account_id;
  ELSE
    INSERT INTO public.business_members(business_id,user_id,role) VALUES(target,account_id,member_role)
      ON CONFLICT(business_id,user_id) DO UPDATE SET role=excluded.role;
  END IF;
  INSERT INTO public.audit_events(business_id,actor_id,action,metadata)
    VALUES(target,auth.uid(),CASE WHEN member_role IS NULL THEN 'revoke_client_access' ELSE 'set_client_access' END,
      jsonb_build_object('user_id',account_id,'previous_role',previous_role,'role',member_role));
END;
$$;

-- Serialize the archive check with workflow reservations, including older callers.
CREATE FUNCTION app_private.check_workflow_business() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE state text;
BEGIN
  SELECT prospect_status INTO state FROM public.businesses WHERE id=NEW.business_id FOR UPDATE;
  IF state='archived' THEN RAISE EXCEPTION 'Restore this business before creating a profile revision or workflow operation.'; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER check_workflow_business BEFORE INSERT ON public.workflow_operations
FOR EACH ROW EXECUTE FUNCTION app_private.check_workflow_business();

CREATE TRIGGER check_profile_business BEFORE INSERT ON public.business_profiles
FOR EACH ROW EXECUTE FUNCTION app_private.check_workflow_business();

CREATE FUNCTION app_private.invalidate_stale_publication() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  IF OLD.profile_id<>NEW.profile_id THEN NEW.provider_published_revision:=NULL; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invalidate_stale_publication BEFORE UPDATE OF profile_id ON public.agents
FOR EACH ROW EXECUTE FUNCTION app_private.invalidate_stale_publication();
REVOKE ALL ON FUNCTION app_private.invalidate_stale_publication() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION app_private.business_deletion_blockers(uuid),app_private.check_workflow_business()
  FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.admin_business_directory(),public.admin_business_access(uuid),
  public.admin_set_business_archived(uuid,boolean),public.admin_delete_business(uuid,text),
  public.admin_set_business_member(uuid,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_business_directory(),public.admin_business_access(uuid),
  public.admin_set_business_archived(uuid,boolean),public.admin_delete_business(uuid,text),
  public.admin_set_business_member(uuid,text,text,uuid) TO authenticated;
COMMIT;
