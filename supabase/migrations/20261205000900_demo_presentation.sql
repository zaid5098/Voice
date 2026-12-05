BEGIN;

CREATE OR REPLACE FUNCTION public.admin_demo_catalog() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM app_private.require_admin();
  RETURN jsonb_build_object(
    'agents',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',a.id,'name',b.name,'workflow',a.provider_agent_ref,'mock',a.provider='dograh_mock',
      'widgetAttached',a.widget_config_ref IS NOT NULL) ORDER BY b.name,a.id)
      FROM public.agents a JOIN public.businesses b ON b.id=a.business_id
      JOIN public.business_profiles p ON p.id=a.profile_id AND p.business_id=b.id
      WHERE a.environment='demo' AND a.provider IN ('dograh','dograh_mock')
        AND a.provider_workflow_uuid IS NOT NULL AND a.provider_published_revision IS NOT NULL
        AND a.status IN ('draft','active') AND p.status='reviewed'
        AND p.revision=(SELECT max(latest.revision) FROM public.business_profiles latest WHERE latest.business_id=b.id)
        AND b.prospect_status<>'archived' AND b.client_status NOT IN ('paused','closed')),'[]'::jsonb),
    'links',COALESCE((SELECT jsonb_agg(jsonb_build_object(
      'id',d.id,'name',s.business_name,'expiresAt',d.expires_at,'revoked',d.revoked_at IS NOT NULL,
      'status',CASE WHEN d.revoked_at IS NOT NULL THEN 'revoked' WHEN d.expires_at<=now() THEN 'expired'
        WHEN b.prospect_status='archived' OR b.client_status IN ('paused','closed') OR a.status NOT IN ('draft','active')
        THEN 'suspended' ELSE 'available' END,'mock',a.provider='dograh_mock')
      ORDER BY d.created_at DESC)
      FROM public.demo_links d JOIN public.demo_snapshots s ON s.demo_link_id=d.id
      JOIN public.businesses b ON b.id=d.business_id JOIN public.agents a ON a.id=d.agent_id),'[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.resolve_demo_link(slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('name',s.business_name,'agent',s.agent_name,'timezone',s.timezone,
    'services',s.services,'hours',s.business_hours,'faq',s.faq,'expiresAt',d.expires_at,'mock',a.provider='dograh_mock')
  FROM public.demo_links d JOIN public.demo_snapshots s ON s.demo_link_id=d.id
  JOIN public.businesses b ON b.id=d.business_id
  JOIN public.agents a ON a.id=d.agent_id
  WHERE slug ~ '^[a-f0-9]{64}$' AND d.slug_hash=encode(sha256(convert_to(slug,'UTF8')),'hex')
    AND d.revoked_at IS NULL AND d.expires_at>now()
    AND a.status IN ('draft','active') AND b.prospect_status<>'archived' AND b.client_status NOT IN ('paused','closed');
$$;

-- Uses the same eligibility check as the admin demo picker and exposes no URL or token.
CREATE FUNCTION public.admin_demo_preview(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM app_private.require_admin();
  IF NOT EXISTS (SELECT FROM jsonb_array_elements(public.admin_demo_catalog()->'agents') a
    WHERE a->>'id'=target::text) THEN RAISE EXCEPTION 'Choose an eligible published demo workflow.'; END IF;
  RETURN (SELECT jsonb_build_object('name',b.name,'agent','Alex','timezone',p.timezone,
    'services',p.services,'hours',p.business_hours,'faq',p.faq,'mock',a.provider='dograh_mock')
    FROM public.agents a JOIN public.business_profiles p ON p.id=a.profile_id
    JOIN public.businesses b ON b.id=a.business_id WHERE a.id=target);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_demo_preview(uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_demo_preview(uuid) TO authenticated;
COMMIT;
