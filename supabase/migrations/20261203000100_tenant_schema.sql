BEGIN;

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon, authenticated;

CREATE TABLE public.agency_roles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role = 'admin'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  website text,
  industry text,
  timezone text NOT NULL DEFAULT 'America/Chicago',
  prospect_status text NOT NULL DEFAULT 'draft'
    CHECK (prospect_status IN ('draft','reviewed','demo_ready','shared','interested','converted','archived')),
  client_status text NOT NULL DEFAULT 'none'
    CHECK (client_status IN ('none','pilot','active','paused','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.business_members (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','viewer')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id,user_id)
);
CREATE INDEX business_members_user_idx ON public.business_members(user_id,business_id);

CREATE TABLE public.business_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  revision integer NOT NULL CHECK (revision > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','reviewed','retired')),
  timezone text NOT NULL,
  services jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(services)='array'),
  business_hours jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(business_hours)='object'),
  faq jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(faq)='array'),
  source_references jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(source_references)='array'),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,id), UNIQUE (business_id,revision),
  CHECK (status <> 'reviewed' OR reviewed_at IS NOT NULL)
);

CREATE TABLE public.agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  profile_id uuid NOT NULL,
  environment text NOT NULL CHECK (environment IN ('demo','production')),
  provider text NOT NULL DEFAULT 'scripted',
  provider_account_ref text,
  provider_agent_ref text CHECK (provider <> 'dograh' OR provider_agent_ref ~ '^[1-9][0-9]*$'),
  provider_workflow_uuid uuid,
  provider_published_revision text,
  widget_config_ref text,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','retired')),
  instructions text NOT NULL DEFAULT '',
  model_config jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(model_config)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,id,environment),
  UNIQUE (business_id,id,environment,provider,provider_account_ref),
  CHECK (provider_workflow_uuid IS NULL OR provider_account_ref IS NOT NULL),
  FOREIGN KEY (business_id,profile_id) REFERENCES public.business_profiles(business_id,id),
  CHECK (environment <> 'production' OR provider <> 'scripted')
);
CREATE UNIQUE INDEX agent_provider_mapping_idx ON public.agents
  (provider,provider_account_ref,provider_agent_ref)
  WHERE provider_account_ref IS NOT NULL AND provider_agent_ref IS NOT NULL;

CREATE UNIQUE INDEX agent_workflow_uuid_idx ON public.agents
  (provider, provider_account_ref, provider_workflow_uuid)
  WHERE provider_workflow_uuid IS NOT NULL;

CREATE TABLE public.demo_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  agent_id uuid NOT NULL,
  environment text NOT NULL DEFAULT 'demo' CHECK (environment='demo'),
  slug_hash text NOT NULL UNIQUE CHECK (slug_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '168 hours'),
  revoked_at timestamptz,
  max_sessions integer NOT NULL DEFAULT 2 CHECK (max_sessions BETWEEN 1 AND 2),
  max_session_seconds integer NOT NULL DEFAULT 120 CHECK (max_session_seconds BETWEEN 15 AND 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,id,agent_id), UNIQUE (business_id,id),
  FOREIGN KEY (business_id,agent_id,environment) REFERENCES public.agents(business_id,id,environment),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '168 hours')
);

CREATE TABLE public.demo_snapshots (
  demo_link_id uuid PRIMARY KEY,
  business_id uuid NOT NULL,
  business_name text NOT NULL,
  agent_name text NOT NULL DEFAULT 'Alex',
  timezone text NOT NULL,
  services jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(services)='array'),
  business_hours jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(business_hours)='object'),
  faq jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(faq)='array'),
  demo_slots jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(demo_slots)='array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id,demo_link_id) REFERENCES public.demo_links(business_id,id)
);

CREATE TABLE public.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  agent_id uuid NOT NULL,
  environment text NOT NULL CHECK (environment IN ('demo','production')),
  demo_link_id uuid,
  channel text NOT NULL CHECK (channel IN ('browser','phone')),
  provider text NOT NULL DEFAULT 'scripted',
  provider_account_ref text,
  provider_run_id text,
  data_source text NOT NULL CHECK (data_source IN ('synthetic','browser_observed','provider_verified')),
  status text NOT NULL DEFAULT 'started' CHECK (status IN ('started','connected','completed','failed','abandoned')),
  outcome text NOT NULL DEFAULT 'unknown' CHECK (outcome IN ('unknown','faq','simulated_lead','simulated_booking','lead','booked','transferred','no_action','failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  connected_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer CHECK (duration_seconds >= 0),
  UNIQUE (business_id,id,environment),
  FOREIGN KEY (business_id,agent_id,environment) REFERENCES public.agents(business_id,id,environment),
  FOREIGN KEY (business_id,agent_id,environment,provider,provider_account_ref)
    REFERENCES public.agents(business_id,id,environment,provider,provider_account_ref),
  FOREIGN KEY (business_id,demo_link_id,agent_id) REFERENCES public.demo_links(business_id,id,agent_id),
  CHECK ((environment='demo' AND demo_link_id IS NOT NULL AND channel='browser') OR
         (environment='production' AND demo_link_id IS NULL AND data_source <> 'synthetic')),
  CHECK (data_source <> 'provider_verified' OR
         (provider <> 'scripted'
          AND provider_account_ref IS NOT NULL AND btrim(provider_account_ref) <> ''
          AND provider_run_id IS NOT NULL AND btrim(provider_run_id) <> '')),
  CHECK (environment <> 'demo' OR outcome NOT IN ('lead','booked','transferred')),
  CHECK (environment <> 'production' OR outcome NOT IN ('simulated_lead','simulated_booking')),
  CHECK (connected_at IS NULL OR connected_at >= started_at),
  CHECK (ended_at IS NULL OR ended_at >= COALESCE(connected_at,started_at)),
  CHECK (duration_seconds IS NULL OR (connected_at IS NOT NULL AND ended_at IS NOT NULL))
);
CREATE UNIQUE INDEX session_provider_run_idx ON public.sessions(provider,provider_account_ref,provider_run_id)
  WHERE provider_account_ref IS NOT NULL AND provider_run_id IS NOT NULL;
CREATE INDEX session_report_idx ON public.sessions(business_id,environment,started_at DESC);
CREATE INDEX session_demo_idx ON public.sessions(demo_link_id,started_at);

CREATE TABLE public.leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  session_id uuid NOT NULL,
  environment text NOT NULL DEFAULT 'production' CHECK (environment='production'),
  service_id text,
  contact_name text,
  contact_phone text,
  contact_email text,
  qualification text NOT NULL DEFAULT 'unreviewed' CHECK (qualification IN ('unreviewed','qualified','not_qualified')),
  follow_up_status text NOT NULL DEFAULT 'new' CHECK (follow_up_status IN ('new','contacted','closed')),
  authorization_ref text NOT NULL,
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,idempotency_key),
  FOREIGN KEY (business_id,session_id,environment) REFERENCES public.sessions(business_id,id,environment)
);

CREATE TABLE public.call_analyses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  session_id uuid NOT NULL,
  environment text NOT NULL CHECK (environment IN ('demo','production')),
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  summary text NOT NULL,
  intent text,
  service_id text,
  unresolved_questions jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(unresolved_questions)='array'),
  follow_up_required boolean NOT NULL DEFAULT false,
  analysis_source text NOT NULL CHECK (analysis_source IN ('scripted_state','human','model')),
  model_ref text,
  review_status text NOT NULL DEFAULT 'unreviewed' CHECK (review_status IN ('unreviewed','approved','corrected','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,session_id,revision),
  FOREIGN KEY (business_id,session_id,environment) REFERENCES public.sessions(business_id,id,environment),
  CHECK (analysis_source <> 'model' OR model_ref IS NOT NULL)
);

CREATE TABLE public.usage_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL,
  session_id uuid NOT NULL,
  environment text NOT NULL CHECK (environment IN ('demo','production')),
  source text NOT NULL,
  event_key text NOT NULL,
  quantity numeric(20,6) NOT NULL CHECK (quantity >= 0),
  unit text NOT NULL CHECK (unit IN ('seconds','input_tokens','output_tokens','characters','requests')),
  rate_snapshot numeric(20,10) CHECK (rate_snapshot >= 0),
  estimated_cost numeric(20,8) CHECK (estimated_cost >= 0),
  reconciled_cost numeric(20,8) CHECK (reconciled_cost >= 0),
  currency char(3) NOT NULL DEFAULT 'USD' CHECK (currency IN ('USD','INR')),
  billing_status text NOT NULL DEFAULT 'observed' CHECK (billing_status IN ('observed','estimated','reconciled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,source,event_key),
  FOREIGN KEY (business_id,session_id,environment) REFERENCES public.sessions(business_id,id,environment),
  CHECK (billing_status <> 'reconciled' OR reconciled_cost IS NOT NULL)
);

CREATE TABLE public.webhook_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  provider text NOT NULL,
  provider_account_ref text NOT NULL,
  delivery_id text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processing_status text NOT NULL DEFAULT 'received' CHECK (processing_status IN ('received','processed','failed')),
  retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  UNIQUE (provider,provider_account_ref,delivery_id)
);

CREATE TABLE public.audit_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid REFERENCES public.businesses(id),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(metadata)='object'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION app_private.is_agency_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.agency_roles r
    WHERE r.user_id = auth.uid() AND r.role='admin');
$$;
CREATE FUNCTION app_private.is_business_member(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.business_members m
    JOIN public.businesses b ON b.id=m.business_id
    WHERE m.business_id=target AND m.user_id=auth.uid()
      AND b.client_status IN ('pilot','active','paused'));
$$;
REVOKE ALL ON FUNCTION app_private.is_agency_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_private.is_business_member(uuid) FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA app_private TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.is_agency_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.is_business_member(uuid) TO authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agency_roles','businesses','business_members','business_profiles',
    'agents','demo_links','demo_snapshots','sessions','leads','call_analyses',
    'usage_events','webhook_events','audit_events']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.%I TO service_role', t);
  END LOOP;
END $$;

GRANT SELECT (id,name,website,industry,timezone,client_status) ON public.businesses TO authenticated;
GRANT SELECT (business_id,user_id,role) ON public.business_members TO authenticated;
GRANT SELECT (id,business_id,environment,channel,data_source,status,outcome,
  started_at,connected_at,ended_at,duration_seconds) ON public.sessions TO authenticated;
GRANT SELECT (id,business_id,session_id,service_id,contact_name,contact_phone,
  contact_email,qualification,follow_up_status,created_at) ON public.leads TO authenticated;
GRANT SELECT (id,business_id,session_id,environment,revision,summary,intent,service_id,
  unresolved_questions,follow_up_required,review_status,created_at) ON public.call_analyses TO authenticated;

CREATE POLICY business_read ON public.businesses FOR SELECT TO authenticated
  USING (app_private.is_business_member(id));
CREATE POLICY membership_read ON public.business_members FOR SELECT TO authenticated
  USING (user_id=auth.uid() AND app_private.is_business_member(business_id));
CREATE POLICY production_session_read ON public.sessions FOR SELECT TO authenticated
  USING (environment='production' AND data_source='provider_verified'
    AND app_private.is_business_member(business_id));
CREATE POLICY production_lead_read ON public.leads FOR SELECT TO authenticated
  USING (environment='production' AND app_private.is_business_member(business_id)
    AND EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.id = leads.session_id AND s.business_id = leads.business_id
        AND s.environment='production' AND s.data_source='provider_verified'
    ));
CREATE POLICY approved_analysis_read ON public.call_analyses FOR SELECT TO authenticated
  USING (environment='production' AND review_status IN ('approved','corrected')
    AND app_private.is_business_member(business_id)
    AND EXISTS (
      SELECT 1 FROM public.sessions s
      WHERE s.id = call_analyses.session_id AND s.business_id = call_analyses.business_id
        AND s.environment='production' AND s.data_source='provider_verified'
    ));

CREATE FUNCTION app_private.validate_business_timezone() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=NEW.timezone) THEN
    RAISE EXCEPTION 'Invalid timezone';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER business_timezone_check BEFORE INSERT OR UPDATE ON public.businesses
FOR EACH ROW EXECUTE FUNCTION app_private.validate_business_timezone();

CREATE FUNCTION app_private.prevent_snapshot_update() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Published demo snapshots cannot be updated; publish a new link';
END;
$$;
CREATE TRIGGER demo_snapshot_immutable BEFORE UPDATE ON public.demo_snapshots
FOR EACH ROW EXECUTE FUNCTION app_private.prevent_snapshot_update();

REVOKE ALL ON FUNCTION app_private.validate_business_timezone() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_private.prevent_snapshot_update() FROM PUBLIC, anon, authenticated;
COMMIT;
