BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL timezone = 'UTC';
DO $verify$
BEGIN
  IF has_function_privilege('authenticated','public.admin_demo_usage(text,uuid,uuid)','EXECUTE')
     OR has_function_privilege('anon','public.admin_demo_usage(text,uuid,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'QA usage control exposed';
  END IF;
  IF EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace
             AND relkind IN ('r','p') AND NOT relrowsecurity) THEN
    RAISE EXCEPTION 'Missing public table RLS';
  END IF;
  IF EXISTS (SELECT FROM unnest(ARRAY['agency_roles','businesses','business_members','business_profiles',
    'agents','demo_links','demo_snapshots','sessions','leads','call_analyses','usage_events','webhook_events',
    'audit_events','appointment_details','workflow_operations','mock_workflows']) AS t(name)
    WHERE to_regclass('public.' || name) IS NULL) THEN
    RAISE EXCEPTION 'Missing application table';
  END IF;
END
$verify$;
-- Compare data inside PostgreSQL. Only the digest leaves the database.
SELECT encode(sha256(convert_to(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM
    (SELECT id, name, website, industry, timezone, prospect_status, client_status FROM public.businesses) t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM
    (SELECT id, business_id, revision, status, timezone, services, business_hours, faq,
            source_references, reviewed_at FROM public.business_profiles) t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY business_id, user_id) FROM
    (SELECT business_id, user_id, role FROM public.business_members) t),
  (SELECT jsonb_agg(user_id ORDER BY user_id) FROM public.agency_roles WHERE role='admin'),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM
    (SELECT id, email, phone, email_confirmed_at, phone_confirmed_at, banned_until, deleted_at FROM auth.users) t)
)::text, 'UTF8')), 'hex');

DO $authorization$
DECLARE account record;
DECLARE expected uuid[];
DECLARE visible uuid[];
DECLARE forbidden uuid;
BEGIN
  IF has_function_privilege('anon','public.admin_businesses()','EXECUTE') THEN
    RAISE EXCEPTION 'Anonymous admin RPC grant';
  END IF;
  IF NOT EXISTS (SELECT FROM public.agency_roles WHERE role='admin') THEN
    RAISE EXCEPTION 'Administrator verification requires an existing administrator';
  END IF;
  FOR account IN
    SELECT user_id, bool_or(is_admin) AS is_admin FROM (
      SELECT user_id, false AS is_admin FROM public.business_members
      UNION ALL SELECT user_id, true FROM public.agency_roles WHERE role='admin'
      UNION ALL SELECT gen_random_uuid(), false
    ) accounts GROUP BY user_id
  LOOP
    SELECT coalesce(array_agg(b.id ORDER BY b.id), ARRAY[]::uuid[]) INTO expected
      FROM public.businesses b JOIN public.business_members m ON m.business_id=b.id
      WHERE m.user_id=account.user_id AND b.client_status IN ('pilot','active','paused')
        AND b.prospect_status<>'archived';
    SELECT id INTO forbidden FROM public.businesses WHERE NOT (id=ANY(expected)) LIMIT 1;

    PERFORM set_config('request.jwt.claim.sub', account.user_id::text, true);
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', account.user_id, 'role','authenticated')::text, true);
    SET LOCAL ROLE authenticated;
    IF public.workspace_is_admin() IS DISTINCT FROM account.is_admin THEN
      RAISE EXCEPTION 'Administrator role mismatch';
    END IF;
    SELECT coalesce(array_agg(id ORDER BY id), ARRAY[]::uuid[]) INTO visible FROM public.businesses;
    IF visible IS DISTINCT FROM expected OR
       EXISTS (SELECT FROM public.business_members WHERE user_id<>account.user_id OR NOT (business_id=ANY(expected))) OR
       (SELECT count(*) FROM public.business_members) <> cardinality(expected) OR
       EXISTS (SELECT FROM public.sessions WHERE NOT (business_id=ANY(expected))
                 OR environment<>'production' OR data_source<>'provider_verified') OR
       EXISTS (SELECT FROM public.leads WHERE NOT (business_id=ANY(expected))) OR
       EXISTS (SELECT FROM public.call_analyses WHERE NOT (business_id=ANY(expected))) OR
       EXISTS (SELECT FROM public.appointment_details WHERE NOT (business_id=ANY(expected))) THEN
      RAISE EXCEPTION 'Tenant isolation or membership mismatch';
    END IF;
    BEGIN
      PERFORM public.admin_businesses();
      IF NOT account.is_admin THEN RAISE EXCEPTION 'Nonadministrator accessed admin RPC'; END IF;
    EXCEPTION WHEN insufficient_privilege THEN
      IF account.is_admin THEN RAISE; END IF;
    END;
    IF forbidden IS NOT NULL THEN
      BEGIN
        PERFORM public.client_report(forbidden, '-infinity', 'infinity');
        RAISE EXCEPTION 'Cross-tenant report access';
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;
    END IF;
    RESET ROLE;
  END LOOP;
END
$authorization$;
COMMIT;
