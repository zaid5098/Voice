BEGIN;

-- All admin RPCs check the requesting Auth identity inside PostgreSQL.
CREATE FUNCTION app_private.require_admin() RETURNS void
LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF NOT app_private.is_agency_admin() THEN
    RAISE insufficient_privilege USING MESSAGE = 'Agency administrator required';
  END IF;
END;
$$;

CREATE FUNCTION public.workspace_is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT app_private.is_agency_admin();
$$;

CREATE FUNCTION public.admin_businesses() RETURNS TABLE(id uuid, name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM app_private.require_admin();
  RETURN QUERY SELECT b.id,b.name FROM public.businesses b ORDER BY b.name,b.id;
END;
$$;

CREATE FUNCTION public.admin_profile(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM app_private.require_admin();
  RETURN (SELECT jsonb_build_object('name',b.name,'timezone',b.timezone,
    'prospect_status',b.prospect_status,'client_status',b.client_status,
    'profiles',COALESCE((SELECT jsonb_agg(to_jsonb(p) ORDER BY p.revision DESC)
      FROM public.business_profiles p WHERE p.business_id=b.id),'[]'::jsonb))
    FROM public.businesses b WHERE b.id=target);
END;
$$;

CREATE FUNCTION public.save_profile(target uuid, expected_revision integer, business_name text,
  zone text, services jsonb, hours jsonb, faq jsonb, reviewed boolean) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  latest integer;
  entry jsonb;
BEGIN
  PERFORM app_private.require_admin();
  IF business_name IS NULL OR length(btrim(business_name)) NOT BETWEEN 1 AND 160
     OR reviewed IS NULL OR expected_revision IS NULL
     OR NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=zone)
     OR jsonb_typeof(services) IS DISTINCT FROM 'array'
     OR jsonb_typeof(hours) IS DISTINCT FROM 'object'
     OR jsonb_typeof(faq) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid profile';
  END IF;
  IF jsonb_array_length(services)>100 OR jsonb_array_length(faq)>100
     OR octet_length(hours::text)>4096 THEN RAISE EXCEPTION 'Profile too large'; END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(services) LOOP
    IF jsonb_typeof(entry) IS DISTINCT FROM 'object'
       OR entry - ARRAY['name','duration_minutes','price_usd'] <> '{}'
       OR jsonb_typeof(entry->'name') IS DISTINCT FROM 'string'
       OR length(btrim(entry->>'name')) NOT BETWEEN 1 AND 160
       OR (entry ? 'price_usd' AND (jsonb_typeof(entry->'price_usd') <> 'number' OR (entry->>'price_usd')::numeric < 0))
       OR (entry ? 'duration_minutes' AND (jsonb_typeof(entry->'duration_minutes') <> 'number'
         OR (entry->>'duration_minutes') !~ '^[1-9][0-9]{0,4}$')) THEN
      RAISE EXCEPTION 'Invalid service';
    END IF;
  END LOOP;
  FOR entry IN SELECT value FROM jsonb_array_elements(faq) LOOP
    IF jsonb_typeof(entry) IS DISTINCT FROM 'object' OR entry - ARRAY['question','answer'] <> '{}'
       OR jsonb_typeof(entry->'question') IS DISTINCT FROM 'string'
       OR jsonb_typeof(entry->'answer') IS DISTINCT FROM 'string'
       OR length(btrim(entry->>'question')) NOT BETWEEN 1 AND 500
       OR length(btrim(entry->>'answer')) NOT BETWEEN 1 AND 2000 THEN
      RAISE EXCEPTION 'Invalid FAQ';
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM jsonb_each(hours) WHERE key NOT IN ('mon','tue','wed','thu','fri','sat','sun')
    OR jsonb_typeof(value)<>'string' OR length(btrim(value #>> '{}')) NOT BETWEEN 1 AND 120) THEN
    RAISE EXCEPTION 'Use weekday keys mon through sun and text for hours';
  END IF;

  IF target IS NULL THEN
    INSERT INTO public.businesses(name,timezone) VALUES (btrim(business_name),zone) RETURNING id INTO target;
  ELSE
    PERFORM 1 FROM public.businesses WHERE id=target FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Unknown business'; END IF;
  END IF;
  SELECT COALESCE(max(revision),0) INTO latest FROM public.business_profiles WHERE business_id=target;
  IF latest <> expected_revision THEN RAISE EXCEPTION 'Profile changed. Reload before editing.'; END IF;
  UPDATE public.businesses SET name=btrim(business_name),timezone=zone WHERE id=target;
  INSERT INTO public.business_profiles(business_id,revision,status,timezone,services,business_hours,faq,reviewed_at)
    VALUES (target,latest+1,CASE WHEN reviewed THEN 'reviewed' ELSE 'draft' END,zone,
      services,hours,faq,CASE WHEN reviewed THEN now() END);
  INSERT INTO public.audit_events(business_id,actor_id,action,metadata)
    VALUES(target,auth.uid(),'save_profile',jsonb_build_object('revision',latest+1));
  RETURN target;
END;
$$;

-- Logical deletion preserves revisions referenced by published agents and links.
CREATE FUNCTION public.retire_profile(target uuid, expected_revision integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM app_private.require_admin();
  PERFORM 1 FROM public.businesses WHERE id=target FOR UPDATE;
  INSERT INTO public.business_profiles(business_id,revision,status,timezone,services,business_hours,faq,source_references)
    SELECT business_id, revision+1, 'retired', timezone, services,business_hours,faq,source_references
    FROM public.business_profiles WHERE business_id=target AND status<>'retired'
    AND revision=expected_revision AND revision=(SELECT max(revision) FROM public.business_profiles WHERE business_id=target);
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile changed or unavailable'; END IF;
  INSERT INTO public.audit_events(business_id,actor_id,action,metadata)
    VALUES(target,auth.uid(),'retire_profile',jsonb_build_object('revision',expected_revision+1));
END;
$$;

REVOKE ALL ON FUNCTION app_private.require_admin() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.workspace_is_admin(),public.admin_businesses(),public.admin_profile(uuid),
  public.save_profile(uuid,integer,text,text,jsonb,jsonb,jsonb,boolean),public.retire_profile(uuid,integer)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.workspace_is_admin(),public.admin_businesses(),public.admin_profile(uuid),
  public.save_profile(uuid,integer,text,text,jsonb,jsonb,jsonb,boolean),public.retire_profile(uuid,integer)
  TO authenticated;
COMMIT;
