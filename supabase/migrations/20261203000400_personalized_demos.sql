BEGIN;

CREATE FUNCTION public.admin_demo_catalog() RETURNS jsonb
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
      'id',d.id,'name',s.business_name,'expiresAt',d.expires_at,'revoked',d.revoked_at IS NOT NULL)
      ORDER BY d.created_at DESC)
      FROM public.demo_links d JOIN public.demo_snapshots s ON s.demo_link_id=d.id),'[]'::jsonb));
END;
$$;

CREATE FUNCTION public.create_demo_link(target uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  a public.agents;
  b public.businesses;
  p public.business_profiles;
  link uuid;
  slug text := replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-','');
BEGIN
  PERFORM app_private.require_admin();
  SELECT * INTO a FROM public.agents WHERE id=target;
  IF NOT FOUND THEN RAISE EXCEPTION 'Demo agent unavailable'; END IF;
  SELECT * INTO STRICT b FROM public.businesses WHERE id=a.business_id FOR UPDATE;
  IF EXISTS (SELECT FROM public.workflow_operations WHERE business_id=b.id AND state IN ('pending','uncertain')) THEN
    RAISE EXCEPTION 'Finish workflow management before creating a link';
  END IF;
  SELECT * INTO STRICT a FROM public.agents WHERE id=target;
  SELECT * INTO STRICT p FROM public.business_profiles WHERE id=a.profile_id AND business_id=b.id;
  IF a.environment<>'demo' OR a.provider NOT IN ('dograh','dograh_mock')
    OR a.provider_workflow_uuid IS NULL OR a.provider_published_revision IS NULL
    OR p.status<>'reviewed'
    OR p.revision<>(SELECT max(latest.revision) FROM public.business_profiles latest WHERE latest.business_id=b.id)
    OR a.status NOT IN ('draft','active')
    OR b.prospect_status='archived' OR b.client_status IN ('paused','closed') THEN
    RAISE EXCEPTION 'Choose a published demo agent with a reviewed profile';
  END IF;
  INSERT INTO public.demo_links (business_id,agent_id,slug_hash) VALUES (b.id,a.id,encode(sha256(convert_to(slug,'UTF8')),'hex'))
    RETURNING id INTO link;
  INSERT INTO public.demo_snapshots (demo_link_id,business_id,business_name,timezone,services,business_hours,faq)
    VALUES (link,b.id,b.name,p.timezone,
      (SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('name',x->'name',
       'duration_minutes',CASE WHEN jsonb_typeof(x->'duration_minutes')='number' THEN x->'duration_minutes' END,
       'price_usd',CASE WHEN jsonb_typeof(x->'price_usd')='number' THEN x->'price_usd' END))),'[]'::jsonb)
       FROM jsonb_array_elements(p.services) x WHERE jsonb_typeof(x->'name')='string'),
      (SELECT coalesce(jsonb_object_agg(key,value),'{}'::jsonb) FROM jsonb_each(p.business_hours)
       WHERE key IN ('mon','tue','wed','thu','fri','sat','sun') AND jsonb_typeof(value)='string'),
      (SELECT coalesce(jsonb_agg(jsonb_build_object('question',x->'question','answer',x->'answer')),'[]'::jsonb)
       FROM jsonb_array_elements(p.faq) x
       WHERE jsonb_typeof(x->'question')='string' AND jsonb_typeof(x->'answer')='string'));
  RETURN slug;
END;
$$;

CREATE FUNCTION public.revoke_demo_link(target uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM app_private.require_admin();
  UPDATE public.demo_links SET revoked_at=coalesce(revoked_at,now()) WHERE id=target;
END;
$$;

CREATE FUNCTION public.resolve_demo_link(slug text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('name',s.business_name,'agent',s.agent_name,'timezone',s.timezone,
    'services',s.services,'hours',s.business_hours,'faq',s.faq,'expiresAt',d.expires_at)
  FROM public.demo_links d JOIN public.demo_snapshots s ON s.demo_link_id=d.id
  JOIN public.businesses b ON b.id=d.business_id
  JOIN public.agents a ON a.id=d.agent_id
  WHERE slug ~ '^[a-f0-9]{64}$' AND d.slug_hash=encode(sha256(convert_to(slug,'UTF8')),'hex')
    AND d.revoked_at IS NULL AND d.expires_at>now()
    AND a.status IN ('draft','active') AND b.prospect_status<>'archived' AND b.client_status NOT IN ('paused','closed');
$$;

-- Accept only the dashboard-generated Cloud script URL, in a private mapping.
CREATE FUNCTION public.attach_demo_widget(target uuid, source text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  PERFORM app_private.require_admin();
  IF source IS NULL OR length(source)>2048 OR source !~ '^https://app[.]dograh[.]com/embed/dograh-widget[.]js[?]token=emb_[A-Za-z0-9_-]+&environment=production&apiEndpoint=https://api[.]dograh[.]com/?$' THEN
    RAISE EXCEPTION 'Use the generated Dograh Cloud widget configuration';
  END IF;
  UPDATE public.agents SET widget_config_ref=source
    WHERE id=target AND environment='demo' AND provider='dograh' AND provider_published_revision IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Published Dograh demo workflow required'; END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_demo_catalog(),public.create_demo_link(uuid),public.revoke_demo_link(uuid),
  public.attach_demo_widget(uuid,text),public.resolve_demo_link(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.admin_demo_catalog(),public.create_demo_link(uuid),public.revoke_demo_link(uuid),
  public.attach_demo_widget(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_demo_link(text) TO anon,authenticated;

COMMIT;
