BEGIN;

-- Retire the browser-facing write path for reusable embed credentials.
REVOKE EXECUTE ON FUNCTION public.attach_demo_widget(uuid,text) FROM authenticated;

-- Recheck the local authorization and profile after the provider read.
CREATE FUNCTION public.finish_dograh_link(op uuid, profile_id_arg uuid, confirmed jsonb, settings jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  item public.workflow_operations;
  business public.businesses;
  profile public.business_profiles;
  result jsonb;
BEGIN
  SELECT * INTO STRICT item FROM public.workflow_operations WHERE id=op;
  SELECT * INTO STRICT business FROM public.businesses WHERE id=item.business_id FOR UPDATE;
  SELECT * INTO STRICT item FROM public.workflow_operations WHERE id=op AND state='pending' FOR UPDATE;
  PERFORM 1 FROM public.agency_roles WHERE user_id=item.actor AND role='admin' FOR SHARE;
  IF NOT FOUND THEN RAISE insufficient_privilege; END IF;
  SELECT * INTO STRICT profile FROM public.business_profiles WHERE business_id=business.id ORDER BY revision DESC LIMIT 1;
  IF business.prospect_status='archived' OR profile.id IS DISTINCT FROM profile_id_arg OR profile.status<>'reviewed'
    OR item.request->>'provider' IS DISTINCT FROM 'dograh'
    OR item.request->>'action' NOT IN ('link','refresh')
    OR confirmed->>'version_status' IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'Workflow approval no longer current';
  END IF;
  IF item.request->>'action'='link' AND item.request->>'workflow' IS DISTINCT FROM confirmed->>'id' THEN
    RAISE EXCEPTION 'Workflow approval mismatch';
  END IF;
  IF item.request->>'action'='refresh' AND NOT EXISTS (
    SELECT FROM public.agents a WHERE a.id=(item.request->>'agent')::uuid AND a.business_id=business.id
      AND a.profile_id=profile.id AND a.environment=item.request->>'environment' AND a.provider='dograh'
      AND a.provider_account_ref=item.request->>'account' AND a.provider_agent_ref=confirmed->>'id'
      AND a.provider_workflow_uuid=(confirmed->>'workflow_uuid')::uuid
      AND a.provider_published_revision=confirmed->>'version_number'
      AND a.model_config->>'definition'=settings->>'definition'
      AND a.model_config->>'configuration'=settings->>'configuration'
      AND a.model_config->>'modelRevision'=settings->>'modelRevision'
  ) THEN
    RAISE EXCEPTION 'Workflow approval mismatch';
  END IF;
  result:=public.finish_workflow_operation(op,profile_id_arg,confirmed,'',settings);
  IF item.request->>'action'='link' THEN
    INSERT INTO public.audit_events(business_id,actor_id,action,metadata)
    VALUES(business.id,item.actor,'link_dograh_workflow',jsonb_build_object('agent',result->>'agent',
      'environment',item.request->>'environment','revision',confirmed->>'version_number'));
  END IF;
  RETURN result;
END;
$$;

-- The existing ingestion transaction owns run deduplication and provenance.
-- The approved definition and tenant must still match when we write.
CREATE FUNCTION public.ingest_dograh_cloud_run(account text, workflow text, workflow_uuid_arg uuid,
  target uuid, profile uuid, published text, definition bigint, config uuid, model_revision bigint,
  run_id text, started timestamptz, report_from timestamptz, duration integer, normalized_outcome text,
  billed_seconds integer, charge_usd numeric, analysis jsonb, analysis_authorization uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
  mapped public.agents;
  stored_session uuid;
  inserted boolean;
BEGIN
  IF started IS NULL OR report_from IS NULL OR started<report_from
    OR (normalized_outcome IS NOT NULL AND normalized_outcome NOT IN ('faq','no_action','failed'))
    OR billed_seconds<0 OR charge_usd<0 OR charge_usd>=1000000000000
    OR (charge_usd IS NOT NULL AND billed_seconds IS NULL) THEN
    RAISE EXCEPTION 'Invalid approved run metadata';
  END IF;
  PERFORM 1 FROM public.businesses WHERE id=target AND prospect_status<>'archived'
    AND client_status IN ('pilot','active') FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Business is unavailable for reporting'; END IF;
  SELECT a.* INTO STRICT mapped FROM public.agents a
    WHERE a.business_id=target AND a.profile_id=profile AND a.provider='dograh' AND a.environment='production'
      AND a.status='active' AND a.provider_account_ref=account AND a.provider_agent_ref=workflow
      AND a.provider_workflow_uuid=workflow_uuid_arg AND a.provider_published_revision=published
      AND a.model_config->>'definition'=definition::text AND a.model_config->>'configuration'=config::text
      AND a.model_config->>'modelRevision'=model_revision::text
      AND a.profile_id=(SELECT p.id FROM public.business_profiles p WHERE p.business_id=target
        ORDER BY p.revision DESC LIMIT 1)
      AND EXISTS (SELECT FROM public.business_profiles p WHERE p.id=profile AND p.status='reviewed')
    FOR UPDATE;
  inserted:=public.ingest_dograh_run(account,workflow,run_id,started,duration);
  UPDATE public.sessions s SET
    duration_seconds=coalesce(s.duration_seconds,duration),
    outcome=CASE WHEN s.outcome='unknown' THEN coalesce(normalized_outcome,s.outcome) ELSE s.outcome END
    WHERE s.provider='dograh' AND s.provider_account_ref=account AND s.provider_run_id=run_id
      AND s.business_id=target AND s.agent_id=mapped.id AND s.environment='production'
      AND s.data_source='provider_verified' AND s.status='completed'
    RETURNING id INTO STRICT stored_session;
  IF billed_seconds IS NOT NULL THEN
    INSERT INTO public.usage_events AS prior (business_id,session_id,environment,source,event_key,quantity,unit,
      reconciled_cost,billing_status)
    VALUES (target,stored_session,'production','dograh_cloud',account || ':' || run_id,billed_seconds,'seconds',
      charge_usd,CASE WHEN charge_usd IS NULL THEN 'observed' ELSE 'reconciled' END)
    ON CONFLICT (business_id,source,event_key) DO UPDATE SET
      quantity=excluded.quantity,
      reconciled_cost=coalesce(excluded.reconciled_cost,prior.reconciled_cost),
      billing_status=CASE WHEN excluded.reconciled_cost IS NULL THEN prior.billing_status ELSE 'reconciled' END
    WHERE prior.session_id=excluded.session_id;
  END IF;
  IF analysis IS NOT NULL THEN
    IF analysis_authorization IS NULL OR jsonb_typeof(analysis) IS DISTINCT FROM 'object'
      OR jsonb_typeof(analysis->'summary') IS DISTINCT FROM 'string'
      OR length(btrim(analysis->>'summary')) NOT BETWEEN 1 AND 1000
      OR (analysis->>'intent' IS NOT NULL AND analysis->>'intent' !~ '^[a-z0-9_-]{1,64}$') THEN
      RAISE EXCEPTION 'Invalid or unauthorized call analysis';
    END IF;
    INSERT INTO public.call_analyses(business_id,session_id,environment,summary,intent,analysis_source,model_ref)
    VALUES(target,stored_session,'production',analysis->>'summary',analysis->>'intent','model',config::text)
    ON CONFLICT (business_id,session_id,revision) DO NOTHING;
    IF FOUND THEN
      INSERT INTO public.audit_events(business_id,action,metadata)
      VALUES(target,'import_dograh_analysis',jsonb_build_object('session',stored_session,'authorization',analysis_authorization));
    END IF;
  END IF;
  RETURN inserted;
END;
$$;

REVOKE ALL ON FUNCTION public.finish_dograh_link(uuid,uuid,jsonb,jsonb),
  public.ingest_dograh_cloud_run(text,text,uuid,uuid,uuid,text,bigint,uuid,bigint,text,timestamptz,timestamptz,integer,text,integer,numeric,jsonb,uuid)
  FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.finish_dograh_link(uuid,uuid,jsonb,jsonb),
  public.ingest_dograh_cloud_run(text,text,uuid,uuid,uuid,text,bigint,uuid,bigint,text,timestamptz,timestamptz,integer,text,integer,numeric,jsonb,uuid)
  TO service_role;
COMMIT;
