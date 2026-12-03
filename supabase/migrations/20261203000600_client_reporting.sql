BEGIN;

CREATE FUNCTION public.convert_prospect(target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item public.businesses;
BEGIN
  PERFORM app_private.require_admin();
  SELECT * INTO STRICT item FROM public.businesses WHERE id=target FOR UPDATE;
  IF item.prospect_status='converted' AND item.client_status='pilot' THEN RETURN; END IF;
  IF item.client_status<>'none' OR item.prospect_status IN ('converted','archived') THEN
    RAISE EXCEPTION 'Business is unavailable for pilot conversion';
  END IF;
  UPDATE public.businesses SET prospect_status='converted',client_status='pilot' WHERE id=target;
  INSERT INTO public.audit_events(business_id,actor_id,action) VALUES(target,auth.uid(),'convert_prospect');
END;
$$;

CREATE OR REPLACE FUNCTION app_private.is_verified_production(source text, stage text, provider_name text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path='' AS $$
  SELECT source='provider_verified' AND stage='production' AND provider_name NOT IN ('scripted','dograh_mock');
$$;
REVOKE ALL ON FUNCTION app_private.is_verified_production(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_private.is_verified_production(text,text,text) TO authenticated;

ALTER POLICY production_session_read ON public.sessions
  USING (app_private.is_verified_production(data_source,environment,provider)
    AND app_private.is_business_member(business_id));
-- The dependent policies on leads and summaries also use the session RLS.

CREATE TABLE public.appointment_details (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  session_id uuid NOT NULL,
  environment text NOT NULL DEFAULT 'production' CHECK(environment='production'),
  external_ref text NOT NULL CHECK(length(btrim(external_ref)) BETWEEN 1 AND 200),
  service text NOT NULL CHECK(length(btrim(service)) BETWEEN 1 AND 160),
  starts_at timestamptz NOT NULL,
  status text NOT NULL CHECK(status IN ('confirmed','cancelled','completed')),
  UNIQUE(business_id,external_ref),
  FOREIGN KEY(business_id,session_id,environment) REFERENCES public.sessions(business_id,id,environment)
);
ALTER TABLE public.appointment_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.appointment_details FROM PUBLIC,anon,authenticated;
GRANT SELECT(id,business_id,session_id,service,starts_at,status) ON public.appointment_details TO authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public.appointment_details TO service_role;
CREATE POLICY appointment_read ON public.appointment_details FOR SELECT TO authenticated
  USING(app_private.is_business_member(business_id) AND EXISTS (
    SELECT FROM public.sessions s WHERE s.id=appointment_details.session_id AND s.business_id=appointment_details.business_id));

CREATE FUNCTION public.client_report(target uuid, from_time timestamptz, to_time timestamptz) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path='' AS $$
BEGIN
  IF NOT app_private.is_business_member(target) THEN RAISE insufficient_privilege; END IF;
  RETURN (WITH calls AS (
    SELECT id,outcome,duration_seconds FROM public.sessions
    WHERE business_id=target AND started_at>=from_time AND started_at<to_time
  ) SELECT jsonb_build_object(
    'calls',(SELECT count(*) FROM calls),
    'measuredCalls',(SELECT count(duration_seconds) FROM calls),
    'seconds',(SELECT sum(duration_seconds) FROM calls),
    'outcomes',coalesce((SELECT jsonb_object_agg(outcome,total) FROM
      (SELECT outcome,count(*) total FROM calls GROUP BY outcome) grouped),'{}'::jsonb),
    'leads',(SELECT count(*) FROM public.leads l JOIN calls c ON c.id=l.session_id WHERE l.business_id=target),
    'appointments',(SELECT count(*) FROM public.appointment_details a JOIN calls c ON c.id=a.session_id
      WHERE a.business_id=target AND a.status IN ('confirmed','completed'))));
END;
$$;

CREATE FUNCTION public.admin_production_usage(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM app_private.require_admin();
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) FROM (
    SELECT u.currency,sum(u.estimated_cost) AS estimated,sum(u.reconciled_cost) AS reconciled
    FROM public.usage_events u JOIN public.sessions s ON s.id=u.session_id AND s.business_id=u.business_id
    WHERE u.business_id=target AND u.environment='production'
      AND app_private.is_verified_production(s.data_source,s.environment,s.provider)
    GROUP BY u.currency ORDER BY u.currency
  ) t);
END;
$$;
-- Completed provider runs may report duration without connection timestamps.
-- Keep the historical timestamp requirement for other sources.
DO $$
DECLARE constraint_name text;
BEGIN
  SELECT conname INTO STRICT constraint_name FROM pg_catalog.pg_constraint
    WHERE conrelid='public.sessions'::regclass AND contype='c'
    AND pg_get_constraintdef(oid) ILIKE '%duration_seconds IS NULL%connected_at IS NOT NULL%ended_at IS NOT NULL%';
  EXECUTE format('ALTER TABLE public.sessions DROP CONSTRAINT %I', constraint_name);
END $$;
ALTER TABLE public.sessions ADD CONSTRAINT duration_evidence
 CHECK(duration_seconds IS NULL OR (connected_at IS NOT NULL AND ended_at IS NOT NULL)
   OR (data_source='provider_verified' AND status='completed'));

CREATE FUNCTION public.ingest_dograh_run(account text, workflow text, run_id text, started timestamptz, duration integer)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE mapped public.agents; session_id uuid; mapped_session public.sessions;
BEGIN
  IF run_id IS NULL OR run_id !~ '^[1-9][0-9]*$' OR started IS NULL OR duration<0 THEN
    RAISE EXCEPTION 'Invalid run metadata';
  END IF;
  SELECT a.* INTO STRICT mapped FROM public.agents a JOIN public.businesses b ON b.id=a.business_id
    WHERE a.provider='dograh' AND a.provider_account_ref=account AND a.provider_agent_ref=workflow
      AND a.environment='production' AND a.status='active' AND b.client_status IN ('pilot','active');
  INSERT INTO public.webhook_events(business_id,provider,provider_account_ref,delivery_id,processing_status)
    VALUES(mapped.business_id,'dograh',account,run_id,'processed')
    ON CONFLICT(provider,provider_account_ref,delivery_id) DO NOTHING;
  IF NOT FOUND THEN
    IF EXISTS (SELECT FROM public.sessions WHERE provider='dograh' AND provider_account_ref=account
      AND provider_run_id=run_id AND business_id=mapped.business_id AND agent_id=mapped.id
      AND environment='production' AND data_source='provider_verified' AND status='completed') THEN
      RETURN false;
    END IF;
    RAISE EXCEPTION 'Run mapping mismatch';
  END IF;
  INSERT INTO public.sessions(business_id,agent_id,environment,channel,provider,provider_account_ref,
    provider_run_id,data_source,status,started_at,duration_seconds)
    VALUES(mapped.business_id,mapped.id,'production','browser','dograh',account,run_id,
      'provider_verified','completed',started,duration)
    ON CONFLICT(provider,provider_account_ref,provider_run_id)
      WHERE provider_account_ref IS NOT NULL AND provider_run_id IS NOT NULL
    DO NOTHING RETURNING id INTO session_id;
  IF session_id IS NULL THEN
    SELECT * INTO STRICT mapped_session FROM public.sessions
      WHERE provider='dograh' AND provider_account_ref=account AND provider_run_id=run_id FOR UPDATE;
    IF mapped_session.business_id<>mapped.business_id OR mapped_session.agent_id<>mapped.id
      OR mapped_session.environment<>'production' OR mapped_session.channel<>'browser' THEN
      RAISE EXCEPTION 'Run mapping mismatch';
    END IF;
    UPDATE public.sessions SET data_source='provider_verified',status='completed',
      duration_seconds=coalesce(duration,duration_seconds) WHERE id=mapped_session.id;
  END IF;
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.ingest_dograh_run(text,text,text,timestamptz,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ingest_dograh_run(text,text,text,timestamptz,integer) TO service_role;

REVOKE ALL ON FUNCTION public.convert_prospect(uuid),public.client_report(uuid,timestamptz,timestamptz),
  public.admin_production_usage(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.convert_prospect(uuid),public.client_report(uuid,timestamptz,timestamptz),
  public.admin_production_usage(uuid) TO authenticated;
COMMIT;
