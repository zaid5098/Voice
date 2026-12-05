BEGIN READ ONLY;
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
COMMIT;
