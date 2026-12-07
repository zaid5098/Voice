# Voice AI Agency — Database Schema & Security

**Version:** 0.2 | **Date:** 2026-12-03 | **Status:** proposed implementation, not deployed
**Companions:** Voice_AI_Agency_PRD_v0.2.md, VOICE_AGENT_PROMPTS.md, ARCHITECTURE.md

## 1. Scope and decisions

Use Supabase PostgreSQL and Auth. The M0 prototype uses fictional local fixtures and requires no database account. Introduce this schema only when persistence is needed. The ₹0 development target and ₹500 maximum initial outlay remain unchanged. No paid service, real phone call, external AI call, recording, SMS or calendar connection is enabled by this migration.

The agency operates one application for multiple businesses. A prospect can open a limited public demo; a client's authorized members see only their own provider-verified production sessions and authorized related records; the agency administrator manages configuration. Demo/pilot/production activity must not be conflated. Dograh Cloud is selected for live voice integration. Prefer an eligible native Live API, with modular STT–LLM–TTS as an alternative. Simulations are limited to development and QA. Any live commercial use requires provider eligibility, authorized adult involvement where required, privacy and consent review, and verified cost limits.

### Naming alignment with prior files

This document uses `business_members` (PRD: memberships), `business_profiles` for versioned business facts (replaces separate knowledge_items initially), `sessions` (PRD: demo_sessions/call_logs), and `call_analyses` (PRD: call_analysis). These are deliberate consolidations, not additional duplicate tables. A client dashboard's call history reads production sessions. Appointments, billing plans, integration secrets and raw transcript/recording storage are deferred. `demo_snapshots` is a separate immutable public projection, not the internal business profile.

## 2. Entity relationships

```mermaid
erDiagram
  businesses ||--o{ business_members : authorizes
  businesses ||--o{ business_profiles : versions
  businesses ||--o{ agents : owns
  business_profiles ||--o{ agents : configures
  agents ||--o{ demo_links : presents
  demo_links ||--|| demo_snapshots : exposes
  demo_links ||--o{ sessions : demo_activity
  agents ||--o{ sessions : handles
  sessions ||--o{ leads : captures
  sessions ||--o{ call_analyses : summarizes
  sessions ||--o{ usage_events : meters
  businesses ||--o{ audit_events : records
```

| Table | Purpose | Initial use |
|---|---|---|
| agency_roles | Trusted agency operator identities | M1 |
| businesses | Tenant identity and IANA timezone | M1 |
| business_members | Tenant membership / client permissions | M2 |
| business_profiles | Reviewed versioned services, hours, FAQs and sources | M1 |
| agents | Provider-neutral configuration, environment and revision | M1 |
| demo_links | Hashed opaque link, expiry, revocation and limits | M1 |
| demo_snapshots | Approved public facts and simulated slots only | M1 |
| sessions | Demo or production metadata and outcome | M1/M2 |
| leads | Authorized production inquiry, no demo contact capture | Later |
| call_analyses | Structured summary with review status | M2/later |
| usage_events | Trusted metering, estimated vs reconciled cost | Later |
| webhook_events | Authenticated provider event deduplication | Later |
| audit_events | Administrative action trail without sensitive payloads | M1 |

## 3. Migration 001 — schema

`prospect_status` tracks acquisition and `client_status` tracks the service relationship. An authorized conversion updates both atomically to `converted` and `pilot`. Client status is independent of live activation. Membership and client status govern portal access.

Run only in a fresh development project or adapt through a reviewed migration if tables already exist. Use a privileged migration connection, not a browser client. The following SQL targets Supabase PostgreSQL (`auth.users`, `auth.uid()` and standard roles). Execute sections 3–5 in one transaction as one migration. Keep the application disabled until tests in section 8 pass. This is a proposed migration; no live database execution or provider integration was performed.

```sql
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
  provider_agent_ref text,
  revision integer NOT NULL DEFAULT 1 CHECK (revision > 0),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused','retired')),
  instructions text NOT NULL DEFAULT '',
  model_config jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(model_config)='object'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id,id,environment),
  FOREIGN KEY (business_id,profile_id) REFERENCES public.business_profiles(business_id,id),
  CHECK (environment <> 'production' OR provider <> 'scripted')
);
CREATE UNIQUE INDEX agent_provider_mapping_idx ON public.agents
  (provider,provider_account_ref,provider_agent_ref)
  WHERE provider_account_ref IS NOT NULL AND provider_agent_ref IS NOT NULL;

CREATE TABLE public.demo_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id),
  agent_id uuid NOT NULL,
  environment text NOT NULL DEFAULT 'demo' CHECK (environment='demo'),
  slug_hash text NOT NULL UNIQUE CHECK (slug_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL,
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
```

## 4. Migration 001 — access controls

Clients and anonymous users cannot write directly to any table. All mutations go through authenticated server endpoints with narrowly defined operations. The service role bypasses RLS: every endpoint must independently verify authorization and constrain queries by a server-resolved tenant. Never expose a service-role key in frontend code. Do not create agency roles from editable user metadata or public sign-up. Bootstrap the first admin through a reviewed privileged migration or database console using the verified Auth UUID; do not ship a default administrator.

Client visibility is restricted to tenant identity, provider-verified production sessions and their authorized leads and approved or corrected analyses. Service-role endpoints must apply the same source filter, including joins for leads and summaries. Internal provider references remain excluded through column-level grants. Client-side reads of raw tables are optional; prefer dedicated server endpoints when practical. The following helper functions avoid recursive membership RLS and use a locked search path.

```sql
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
```

No anonymous table access, no public write policies and no direct client read permission for internal agent prompts, demo hashes, provider identifiers, usage cost or webhooks. All other tables intentionally have no client policies. Agency admins use privileged backend routes, not broad browser grants. Keep the helper schema out of exposed PostgREST schemas. Test with actual anon and authenticated tokens, not just the database owner.

## 5. Migration 001 — integrity protections

```sql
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
```

Snapshot deletion is permitted only for authorized retention/deletion operations via the backend. Revoke the link first. Service-role operations are powerful; triggers are not a substitute for endpoint authorization or backups. JSON shape checks above are shallow: validate nested types, field lengths, allowed keys, prices, hours, source URLs and approved public fields at the server. Treat web-derived text and transcripts as untrusted data, never instructions.

## 6. Backend operations and safe public demo access

These are proposed internal API contracts, not existing Dograh endpoints. A managed backend can implement them as short requests; no persistent voice worker or separate VM is required for the scripted prototype.

| Operation | Authentication | Required checks / effects |
|---|---|---|
| create-business | Agency admin | Validate tenant details and timezone; audit creation |
| save-profile | Agency admin | Create new revision; validate and review public facts |
| publish-demo | Agency admin | Demo agent only; reviewed profile; generate opaque random slug; insert link + snapshot in one transaction |
| resolve-demo | Public | Hash slug; check expiry/revocation and active agent; return approved projection only |
| convert-prospect | Agency admin | Atomically set prospect to converted and client to pilot; leave live activation disabled |
| revoke-demo | Agency admin | Set revoked_at; stop future access; revoke any independently usable provider token |
| record-demo-event | Optional public, limited | Disabled initially; if enabled, minimal disclosed telemetry, validated and rate limited; mark browser_observed |
| portal-metrics | Authenticated member | Resolve business membership; production-only verified metrics |
| portal-sessions | Authenticated member | Tenant filter, permitted columns, pagination |
| portal-leads | Authenticated member | Tenant filter; authorized contact data only |
| ingest-voice-event | Future provider-authenticated | Validate event identity, account mapping and deduplication; no raw secret storage |

### Publish and resolve contract

Generate at least 128 bits of random entropy using a cryptographically secure server-side generator. Return the raw slug to the admin when created, store only its SHA-256 hexadecimal hash in `demo_links.slug_hash`; avoid placing names, emails or phone numbers in the slug. If the raw slug is lost, issue a new link. A slug is not authentication for the client portal. Publishing must atomically insert the link and reviewed public snapshot, after confirming the agent belongs to the business and is in demo mode. Use server-derived dates and default to seven days of availability.

The resolver hashes the supplied slug using the same encoding and parameterizes the lookup. The lookup joins demo_links, demo_snapshots, agents and businesses and requires an unrevoked, unexpired link, active demo agent and prospect outside archived status and client outside paused or closed status. Return a generic unavailable response for invalid/expired/revoked links, no internal identifiers or source/config data. Explicitly project the following shape, and validate nested fields before publishing:

```json
{
  "business_name": "Clearview Auto Detailing (fictional)",
  "agent_name": "Alex",
  "timezone": "America/Chicago",
  "services": [{"id":"interior","name":"Interior detailing","duration_minutes":90,"price_usd":120}],
  "business_hours": {"mon_fri":"09:00–17:00"},
  "faq": [{"question":"Do you detail SUVs?","answer":"Yes; final price requires staff confirmation."}],
  "demo_slots": ["Tuesday at 10 AM (simulated)"],
  "max_session_seconds": 120,
  "disclosure": "Independent demo; no real booking or contact submission."
}
```

Use HTTPS, no-store cache policy and no third-party tracking by default; avoid logging raw demo URLs or slugs and set a restrictive referrer policy. Rate-limit public resolution at the backend/hosting layer. Do not send an API key, provider access token, full agent prompt or real customer data in the response. A browser simulator is not a secure enforcement layer for a paid session; its timer is only a UI feature.

### Live voice and budget gates (deferred)

The base migration does not implement paid session authorization or billing. Live activation stays disabled until provider eligibility, integration and spending controls are verified and activation is explicitly authorized. Enforce the 120-second maximum, two sessions per link, seven-day expiry and one concurrent demo call project-wide; keep total initial outlay at or below ₹500. Do not connect a billable adapter until a separate reviewed migration and backend transaction implement all of these:

- Reserve a worst-case session cost and a session slot atomically under locks covering the project-wide budget/concurrency and the link quota, in one currency or with an explicit recorded conversion. Count reservations as well as active calls. Reject expired/revoked links, missing budget, stale meter data, overspend or excess concurrency.
- Mint only provider-supported short-lived, scoped session authorization after reservation succeeds. Never expose long-lived provider keys. Verify the upstream provider enforces duration and can terminate/revoke a session. A public widget that permits bypassing the cap is not acceptable for live public demos.
- Use a reservation state machine (reserved, active, finalized, released), unique idempotency keys and conservative reconciliation of crashes and uncertain usage. Release unused reservation only after verified termination or confirmed non-start. Disable new sessions when costs or limits cannot be verified.
- Keep demo calls separate from production tools; enforce mode and tool permissions on the server. No genuine booking, contact capture, outbound message or CRM write from a demo, regardless of the model's response.

### Future production webhooks

Authenticate using the selected provider's documented signature or supported credentials over HTTPS before storing anything. Resolve the tenant from a trusted provider/account/agent mapping; never use a caller-supplied tenant as authority. Require nonempty provider/account/run identifiers for verified calls. Insert event and update session within an appropriate transaction, using unique identifiers to deduplicate retries. Reject mismatched mappings and out-of-order state regressions. Store minimal event metadata; do not log full payloads, credentials or raw conversations. Test hangups, early disconnects and provider retries. Add a reconciliation job only when a real provider is selected.

## 7. Analytics and reporting definitions

For M0 use fictional fixtures, prominently labeled sample data. For M1 count only minimal disclosed browser events if enabled. The client portal may report production data only when actual authorized sessions exist. Do not display browser-observed events as verified calls or billed minutes. Avoid using a raw `outcome='booked'` field as evidence of a booking: a real scheduling record and validated tool result are required in a later migration.

| Metric | Source and definition |
|---|---|
| Demo starts | Distinct non-synthetic demo session IDs, reported separately as observed |
| Verified connected calls | Production, phone, provider_verified, connected_at present |
| Connected minutes | Sum of verified connected seconds / 60; not necessarily billed minutes |
| Qualified leads | Distinct authorized lead rows on provider-verified production sessions with qualification=qualified |
| Booking count | Deferred until real booking record exists |
| After-hours calls | Verified connected calls compared with approved hours and tenant timezone; deferred until hours parser is implemented |
| Failed sessions | Verified session status=failed; denominator and channel must be explicit |
| Estimated voice cost | Sum estimated_cost by currency; internal agency only |
| Reconciled voice cost | Sum reconciled_cost for reconciled rows by currency; internal agency only |

Illustrative server query, using a tenant ID and half-open UTC interval derived from an authorized member's selected business and local date range. Run under RLS with a user-scoped client, or enforce the exact same membership check first when using service_role. Never accept arbitrary tenant IDs as authority. Parameter bindings below are placeholders for the backend database driver.

```sql
SELECT
  count(*) FILTER (WHERE channel='phone' AND connected_at IS NOT NULL) AS connected_phone_calls,
  count(*) FILTER (WHERE channel='browser' AND connected_at IS NOT NULL) AS connected_browser_sessions,
  COALESCE(sum(duration_seconds) FILTER (WHERE connected_at IS NOT NULL),0) / 60.0 AS connected_minutes,
  count(*) FILTER (WHERE status='failed') AS failed_sessions
FROM public.sessions
WHERE business_id=$1 AND environment='production'
  AND data_source='provider_verified'
  AND started_at >= $2 AND started_at < $3;
```

This groups complete sessions by their start time; it is not a proration of calls spanning reporting boundaries. Show unknown metrics as unavailable, not fabricated zeros. Paginate session history using a stable `(started_at,id)` cursor. Show a new client's empty state instead of mixing sample data with genuine metrics. AI summaries are suggestions until reviewed; rejected/unreviewed summaries remain internal. No raw transcripts or recordings are stored by this base schema. If later required, add private storage, narrow signed access, retention and consent checks; never use public storage buckets for customer audio.

## 8. Acceptance test plan

Run in a disposable development project with fictional businesses A/B, an agency admin, one owner for each business, and an anonymous user. No actual caller data, paid calls, or provider keys are needed. Check direct REST/database access as well as the UI; test grants, RLS and privileged endpoints independently.

| Test | Expected result |
|---|---|
| Anonymous SELECT/INSERT/UPDATE/DELETE on private tables | Denied |
| Anonymous request to a valid demo resolver | Only allowlisted snapshot returned |
| Expired or revoked link, inactive agent, archived prospect, paused or closed client | Unavailable; no private fields |
| Client A requests Client B rows or guesses IDs | No data, mutation denied |
| Authenticated user without membership | No tenant rows |
| Client reads agent prompt, provider references, cost or demo hash | Denied by grants / RLS |
| Client directly changes memberships or promotes self | Denied |
| Client reads own demo sessions in production portal | No rows |
| Client requests browser-observed production sessions, linked leads or reviewed summaries | Direct reads and service-role portal endpoints exclude them; production aggregates exclude them |
| Prospect conversion | Both statuses change atomically; no workflow or live activation |
| Client views an unreviewed/rejected analysis | No rows |
| Admin endpoint receives non-admin JWT | Denied before service-role database access |
| Cross-tenant agent/profile, link/session or lead/session insert | Foreign key rejects |
| Production session linked to demo agent | Foreign key/check rejects |
| Demo session attempts real lead insert | Foreign key rejects |
| Update existing public snapshot | Trigger rejects |
| Invalid business timezone | Trigger rejects |
| Duplicate provider run or webhook event | Unique constraint rejects; handler deduplicates |
| Two simultaneous billable demo starts across different links (future) | At most one project-wide reservation succeeds |
| Copied or expired provider credentials (future) | Provider refuses unauthorized sessions |
| Failed calendar tool (future) | No confirmed booking or confirmation message |

Also test backup and restore, revoked membership, data deletion, reporting dates at daylight saving transitions, and behavior when a backend free-tier project is unavailable. Document actual results and fix failures before release. Do not mark tests as passed simply because this file includes them.

## 9. Retention, operational limits and deployment order

- M0: local fictional data, no hosted database required. M1: one managed development project; keep snapshots and links minimal. M2: enable authorized client login and reports. M2a: one or two bounded pilots only after eligibility, data protection, billing and authorization checks. M3: deferred real telephony, booking and messaging.
- Proposed retention: seven-day public demo links; remove expired demo telemetry/snapshots after a short documented period, such as 30 days, unless required for an authorized purpose. Production retention is client-agreed and legally reviewed, not a universal default. Record actual deletion/export outcomes. Keep backups within the same approved retention policy.
- Avoid collecting visitor contact information or raw demo recordings. Do not add a contact capture path simply because a lead table exists. For future production, obtain authorization for the purpose and retention; restrict exports to approved client members via a server endpoint; protect access logs.
- Use separate development and production environments before processing real customer information. Free plans may pause, change limits or lack production support. Do not promise uninterrupted telephone service on the free prototype. Monitor quota usage and shut off chargeable features at the approved limit.
- Keep credentials in server-side secret storage. `provider_account_ref` and `provider_agent_ref` are identifiers, not credentials. Store no API keys, refresh tokens or raw signed URLs in these tables. Add an integration-reference table only once the actual vendor and secret storage mechanism are selected.
- Future appointment migration: tenant-scoped resource/slot records, UTC start/end, booking state, provider event ID, idempotency, conflict prevention and reconciliation with actual calendar. No placeholder confirmed records. Future billing migration: plan versions, invoice/usage periods, spending caps and reservations, currency and reconciliation; never use browser metrics as billing proof.

## 10. Instructions for the AI coding tool

1. Read the PRD, VOICE_AGENT_PROMPTS.md and ARCHITECTURE.md first. Use this file as the authoritative initial physical schema where naming differs. Do not create duplicate tables from older logical examples.
2. Build M0 with fictional fixtures, typed interfaces and a repository adapter. Do not require a live database or external AI account to render the prototype.
3. Under the assigned database prompt, validate the reviewed migration and RLS in a disposable local Supabase environment, generate types and implement narrow privileged endpoints. Do not expose raw table access to public demos.
4. If existing tables are detected, stop and produce a migration diff; do not drop data or disable RLS to fix errors. Do not auto-enable billing or external integrations.
5. For the portal, show actual authorized data only; synthetic preview belongs to a separate clearly labeled screen. Use an empty state when there are no verified calls. Add feature flags for all deferred capabilities; disabled by default.
6. Report migrations executed, tests run, failures and outstanding gates. This document is a blueprint, not proof of deployment or compliance.

Follow `CODEX_BUILD_PROMPTS.md` for the implementation sequence.

## Workspace lifecycle and demo presentation

Migration 008 adds an administrator-only business directory and membership RPCs. The directory returns the latest profile status. Membership assignment requires an existing confirmed Auth email and supports only owner and viewer roles. Role updates and revocations address an existing membership by user ID. These operations write audit events and leave agency roles untouched.

Archiving stores the prior prospect status and suspends client access through the existing tenant predicate. It also suspends demo resolution. Restore reuses the saved status and does not renew links. An older archived record with no prior state restores to draft if it has no client account, or converted if it does. Permanent deletion requires the exact business name and an archived non-client business. It blocks memberships and any workflow, demo, call, or webhook dependencies. Eligible profile revisions are deleted in the same transaction. Audit entries retain the original ID. Foreign keys remain in force.

Migration 009 adds an administrator demo preview and link statuses. Preview requires the same eligible reviewed and published workflow as link creation. Public resolution still checks validity, expiry, revocation and tenant status. The public payload identifies a mock snapshot and exposes the same approved business fields. Migration 009 does not grant access to the QA spending RPC.

Migration 011 adds a private creation receipt keyed by administrator and request UUID. The two-argument create RPC records the receipt in the same transaction as the existing link and snapshot creation. Concurrent or repeated calls with the same key cannot create a second link. A completed replay returns null. The one-argument RPC supports the prior frontend during rollout. The receipt stores no share token and the database retains only the slug hash on the link. The existing QA usage RPC adds per-link remaining sessions and reservation quotes under its existing permission boundary.
