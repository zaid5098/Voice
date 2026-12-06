BEGIN;

-- Replace in place to retain ownership and existing EXECUTE permissions.
CREATE OR REPLACE FUNCTION public.admin_demo_usage(action text DEFAULT 'status', link uuid DEFAULT NULL, request_id uuid DEFAULT NULL)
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
    UPDATE app_private.demo_controls SET stopped=true WHERE singleton = true;
    stopped := true;
  ELSIF action='resume_mock' THEN
    UPDATE app_private.demo_controls SET stopped=false WHERE singleton = true;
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

COMMIT;
