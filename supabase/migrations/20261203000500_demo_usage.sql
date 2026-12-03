BEGIN;

CREATE TABLE app_private.demo_controls (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  stopped boolean NOT NULL DEFAULT false
);
INSERT INTO app_private.demo_controls DEFAULT VALUES;

-- All amounts are integer INR paise. Mock amounts represent the total simulated
-- cost across providers. Uncertain outcomes retain the full reservation and slot.
CREATE TABLE app_private.demo_usage (
  id uuid PRIMARY KEY,
  link_id uuid NOT NULL REFERENCES public.demo_links(id),
  state text NOT NULL CHECK (state IN ('active','uncertain','settled','not_started')),
  reserved_paise integer NOT NULL CHECK (reserved_paise BETWEEN 0 AND 50000),
  actual_paise bigint CHECK (actual_paise >= 0),
  duration_seconds integer CHECK (duration_seconds >= 0),
  started_at timestamptz NOT NULL,
  deadline timestamptz NOT NULL CHECK (deadline <= started_at + interval '120 seconds'),
  CHECK ((state IN ('settled','not_started')) = (actual_paise IS NOT NULL AND duration_seconds IS NOT NULL)),
  CHECK (state <> 'not_started' OR (actual_paise = 0 AND duration_seconds = 0))
);
CREATE UNIQUE INDEX demo_single_slot ON app_private.demo_usage ((true))
  WHERE state IN ('active','uncertain');
CREATE INDEX demo_usage_by_link ON app_private.demo_usage(link_id);

-- The caller holds the project lock. The mock clock is authoritative only
-- because there is no external session. Uncertain rows require reconciliation.
CREATE FUNCTION app_private.finish_mock_demos(at_time timestamptz, target uuid DEFAULT NULL, halt boolean DEFAULT false)
RETURNS void LANGUAGE sql SET search_path='' AS $$
  UPDATE app_private.demo_usage
  SET state='settled',
    duration_seconds=greatest(0,ceil(extract(epoch FROM least(deadline,at_time)-started_at))::integer),
    actual_paise=greatest(0,ceil(extract(epoch FROM least(deadline,at_time)-started_at))::integer)*100
  WHERE state='active' AND (halt OR id=target OR deadline<=at_time);
$$;

CREATE FUNCTION public.admin_demo_usage(action text DEFAULT 'status', link uuid DEFAULT NULL, request_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  stopped boolean;
  tick timestamptz;
  d public.demo_links;
  prior app_private.demo_usage;
  used numeric;
  quoted integer;
  seconds integer;
BEGIN
  PERFORM app_private.require_admin();
  SELECT c.stopped INTO STRICT stopped FROM app_private.demo_controls c FOR UPDATE;
  tick := clock_timestamp();
  IF action='stop_all' THEN
    UPDATE app_private.demo_controls SET stopped=true;
    stopped := true;
  ELSIF action='resume_mock' THEN
    UPDATE app_private.demo_controls SET stopped=false;
    stopped := false;
  ELSIF action IS NULL OR action NOT IN ('status','start','end') THEN
    RAISE EXCEPTION 'Unknown demo control';
  END IF;
  IF action='end' AND request_id IS NULL THEN RAISE EXCEPTION 'Session ID required'; END IF;
  PERFORM app_private.finish_mock_demos(tick, CASE WHEN action='end' THEN request_id END, stopped);
  IF action='start' THEN
    IF stopped THEN RETURN jsonb_build_object('error','Demo starts are stopped'); END IF;
    IF request_id IS NULL OR link IS NULL THEN RAISE EXCEPTION 'Link and request ID required'; END IF;
    SELECT dl.* INTO d FROM public.demo_links dl
      JOIN public.agents a ON a.id=dl.agent_id
      JOIN public.businesses b ON b.id=dl.business_id
      JOIN public.demo_snapshots s ON s.demo_link_id=dl.id
      WHERE dl.id=link AND dl.revoked_at IS NULL AND dl.expires_at>tick
        AND a.provider='dograh_mock' AND a.status IN ('draft','active')
        AND b.prospect_status<>'archived' AND b.client_status NOT IN ('paused','closed');
    IF NOT FOUND THEN RETURN jsonb_build_object('error','Mock demo link unavailable'); END IF;
    SELECT * INTO prior FROM app_private.demo_usage WHERE id=request_id;
    IF FOUND AND prior.link_id<>link THEN RETURN jsonb_build_object('error','Request ID already used'); END IF;
    IF prior.id IS NULL THEN
      IF EXISTS (SELECT FROM app_private.demo_usage WHERE state IN ('active','uncertain')) THEN
        RETURN jsonb_build_object('error','Project slot occupied or awaiting reconciliation');
      END IF;
      IF (SELECT count(*) FROM app_private.demo_usage WHERE link_id=link AND state<>'not_started') >= least(2,d.max_sessions) THEN
        RETURN jsonb_build_object('error','Link session limit reached');
      END IF;
      seconds := least(120,d.max_session_seconds,floor(extract(epoch FROM d.expires_at-tick))::integer);
      IF seconds<1 THEN RETURN jsonb_build_object('error','Mock demo link unavailable'); END IF;
      quoted := seconds*100;
      SELECT coalesce(sum(coalesce(actual_paise,reserved_paise)),0) INTO used FROM app_private.demo_usage;
      IF used+quoted>50000 THEN RETURN jsonb_build_object('error','Project budget exhausted'); END IF;
      INSERT INTO app_private.demo_usage(id,link_id,state,reserved_paise,started_at,deadline)
        VALUES(request_id,link,'active',quoted,tick,tick+make_interval(secs=>seconds));
    END IF;
  END IF;
  RETURN jsonb_build_object('requestState',(SELECT state FROM app_private.demo_usage WHERE id=request_id),
    'mockLinks',coalesce((SELECT jsonb_agg(dl.id) FROM public.demo_links dl
      JOIN public.agents a ON a.id=dl.agent_id WHERE a.provider='dograh_mock'),'[]'::jsonb),
    'stopped',stopped,'limitPaise',50000,
    'spentPaise',coalesce((SELECT sum(actual_paise) FROM app_private.demo_usage),0),
    'reservedPaise',coalesce((SELECT sum(reserved_paise) FROM app_private.demo_usage WHERE state IN ('active','uncertain')),0),
    'sessions',(SELECT count(*) FROM app_private.demo_usage WHERE state<>'not_started'),
    'active',(SELECT jsonb_build_object('id',id,'state',state,'deadline',deadline)
      FROM app_private.demo_usage WHERE state IN ('active','uncertain')));
END;
$$;

-- Trusted settlement accepts only a final result or an uncertain result.
-- A final amount above the quote is recorded in full and blocks further starts
-- when the total reaches the ceiling. Browsers cannot call this function.
CREATE FUNCTION public.reconcile_demo_usage(target uuid, outcome text, paise bigint DEFAULT NULL, seconds integer DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  prior app_private.demo_usage;
BEGIN
  PERFORM 1 FROM app_private.demo_controls FOR UPDATE;
  SELECT * INTO STRICT prior FROM app_private.demo_usage WHERE id=target;
  IF outcome IS NULL OR outcome NOT IN ('uncertain','settled','not_started')
    OR (outcome='uncertain' AND (paise IS NOT NULL OR seconds IS NOT NULL))
    OR (outcome='settled' AND (paise IS NULL OR seconds IS NULL OR paise<0 OR seconds<0))
    OR (outcome='not_started' AND (paise IS DISTINCT FROM 0 OR seconds IS DISTINCT FROM 0)) THEN
    RAISE EXCEPTION 'Invalid usage result';
  END IF;
  IF prior.state IN ('settled','not_started') THEN
    IF prior.state=outcome AND prior.actual_paise=paise AND prior.duration_seconds=seconds THEN RETURN; END IF;
    RAISE EXCEPTION 'Usage already reconciled';
  END IF;
  UPDATE app_private.demo_usage SET state=outcome,actual_paise=paise,duration_seconds=seconds WHERE id=target;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_demo_link(target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  tick timestamptz;
  session_id uuid;
BEGIN
  PERFORM app_private.require_admin();
  PERFORM 1 FROM app_private.demo_controls FOR UPDATE;
  tick := clock_timestamp();
  UPDATE public.demo_links SET revoked_at=coalesce(revoked_at,tick) WHERE id=target;
  SELECT id INTO session_id FROM app_private.demo_usage WHERE link_id=target AND state='active';
  PERFORM app_private.finish_mock_demos(tick,session_id);
END;
$$;

REVOKE ALL ON app_private.demo_usage,app_private.demo_controls FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION app_private.finish_mock_demos(timestamptz,uuid,boolean),
  public.admin_demo_usage(text,uuid,uuid),public.reconcile_demo_usage(uuid,text,bigint,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_demo_usage(text,uuid,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_demo_usage(uuid,text,bigint,integer) TO service_role;

COMMIT;
