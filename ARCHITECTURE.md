# Voice AI Agency Platform — Technical Architecture

**Version:** 0.2 | **Date:** 3 December 2026
**Status:** Proposed implementation blueprint; no deployment or provider integration verified.  
**Companion files:** `Voice_AI_Agency_PRD_v0.2.md`, `VOICE_AGENT_PROMPTS.md`

## 1. Architectural decisions and constraints

Build an internal agency platform, not a public Vapi competitor. One reusable application provides personalized browser demonstrations, agency administration and private client reporting. The voice provider is replaceable rather than embedded in every page.

| Decision | Initial implementation | Later option |
|---|---|---|
| Development budget | ₹0 target; ₹500 maximum initial outlay | Explicitly approved budget based on demand |
| First 1–2 clients | Limited browser pilots, free or nominal fee as agreed | Authorized commercial receptionist service |
| Frontend | React + TypeScript + Tailwind CSS | Eligible managed static hosting |
| Backend | Local fixtures for development and QA | Supabase PostgreSQL/Auth and short server-side functions |
| Voice | Labeled simulation for development and QA | Dograh Cloud API/SDK and headless widget; native Live API preferred, modular STT–LLM–TTS alternative |
| Realtime infrastructure | No dedicated VM | Managed voice platform or appropriate persistent worker |
| Telephony | Not in first prototype | Authorized inbound number or forwarding |
| Analytics | Labeled QA fixtures and separate demo telemetry | Provider-verified production sessions and authorized outcomes |
| Billing | Manual arrangements outside prototype | Usage-based plans after validation |

Use the free tier only within its actual allowances and service terms. Do not enable automatic upgrades or assume that hosting, inference, public IPs, calls, SMS or commercial usage are free. No production launch on unverified free allowances. Keep commercial accounts, billing and contracts with eligible parties and appropriate parent/guardian involvement where required. Gemini Live is a technical candidate only; its age and intended-audience restrictions make it unsuitable as the initial implementation. No account workaround or automatic paid fallback.

The PRD defines product scope; this file defines engineering boundaries; the voice prompt file defines conversation behavior. The prompt file's fictional Clearview Auto Detailing profile is the canonical M0 fixture. No real prospect data is required for M0.

## 2. High-level system diagram

```mermaid
flowchart TD
    P[Prospect or tester] --> UI[React / TypeScript / Tailwind browser application]
    A[Agency administrator] --> UI
    C[Authorized client staff] --> UI
    UI --> E[Voice adapter interface]
    E --> M[Local scripted agent]
    M --> S[Optional browser recognition and synthesis]
    M --> F[Approved fictional business profile]
    UI --> B[Managed backend: auth and short APIs]
    B --> DB[(Tenant-scoped PostgreSQL)]
    B --> R[Reports and usage summaries]
    E -. Gated live browser sessions .-> V[Dograh Cloud headless widget and hosted voice]
    V -. Verified post-session events .-> B
    T[Authorized phone service - deferred] -. Later .-> V
    V -. Authorized business tools .-> B
```

M0 does not require B, DB, V or T. M1/M2 introduce managed backend functions as needed. A live speech provider is not required for the UI to be functional. Static hosting serves the application, not an always-running telephone receptionist. Avoid routing long audio streams through short-lived edge functions.

## 3. Application layers and proposed code organization

Keep modules small enough to test independently. The directory names below are proposals for the phased build.

```text
src/
  app/                       # routing and layout
  pages/
    demo/                    # public independent demo
    admin/                   # authenticated agency tools
    portal/                  # authenticated client reports
  components/
    voice/                   # mic, state, transcript, text fallback
    reporting/               # cards, tables, charts
  features/
    businesses/              # reviewed business profiles
    demos/                   # creation, preview, link lifecycle
    voice/                   # conversation controller and adapters
    reports/                 # KPI definitions and read models
  domain/                    # shared validated types
  lib/                       # auth/API client and utility functions
  fixtures/                  # fictional, clearly labeled sample data
backend/                     # adapt to selected managed backend
  migrations/                # schema and row-level policies
  functions/                 # short authenticated endpoints
  tests/                     # permission and integrity tests
```

Use Supabase as the managed source of truth. Keep credentials outside frontend code, repository files and browser storage. The only browser configuration should be public values and properly scoped user sessions.

### Pages and access rules

| Route | Audience | M0/M1 behavior |
|---|---|---|
| `/` | Public | Product explanation or sample demo entry |
| `/demo/:slug` | Public with valid published link | Reviewed public profile and approved live demo when enabled; unavailable state otherwise |
| `/admin` | Agency administrator | Business list and status |
| `/admin/businesses/:id` | Agency administrator | Edit and review a profile |
| `/admin/demos` | Agency administrator | Create, preview, share, revoke demo links |
| `/admin/usage` | Agency administrator | Quotas and usage; estimates distinguished from bills |
| `/portal` | Authorized client member | Tenant-scoped metrics; no production data until available |
| `/portal/calls` | Authorized client member | Session history and approved details |
| `/portal/leads` | Authorized client member | Valid lead records only |
| `/portal/reports` | Authorized client member | Period summaries and outcome trends |

Only the local fictional demo is required in M0. A development or QA dashboard may display clearly labeled synthetic records. Server/database authorization must protect every private route and query; hiding navigation items is insufficient.

## 4. Voice layer: provider-independent design

### 4.1 Initial no-model adapter

The development and QA adapter is a local finite-state conversation engine. It matches supported intents and answers from a validated business profile. Use the state transitions and response rules in `VOICE_AGENT_PROMPTS.md`.

The text interface is mandatory. Speech recognition and synthesis are enhancements where the browser supports them. Speech recognition may use a remote browser vendor even when no API key is needed. It is not guaranteed to be offline, private, unlimited or supported on every browser. Obtain a deliberate user action and explain this limitation; use fictional information only. If speech is unavailable, use typed input and display the reply. Do not require any API key for M0.

### 4.2 Adapter contract

Illustrative TypeScript contract; implement the simulator first. This is our application abstraction, not a vendor SDK.

```ts
type VoiceState = 'idle' | 'connecting' | 'listening' | 'thinking'
  | 'speaking' | 'ending' | 'ended' | 'error';
type VoiceEvent =
  | { type: 'state'; state: VoiceState }
  | { type: 'message'; role: 'visitor' | 'agent'; text: string }
  | { type: 'outcome'; kind: 'faq' | 'simulated_booking' | 'simulated_lead' | 'unknown' }
  | { type: 'error'; code: string };
interface VoiceAdapter {
  start(): Promise<void>;
  sendText(text: string): Promise<void>;
  stop(): Promise<void>;
  subscribe(listener: (event: VoiceEvent) => void): () => void;
}
```

Keep UI state separate from transport state. Only one adapter/session may own the microphone at a time. Start on explicit click; handle permission rejection, unsupported speech API, silence and errors. Stop speech synthesis and release microphone tracks on end, page change or fatal failure. Prevent duplicate sessions and stale callbacks. Browser speech is initially turn-based; do not promise true barge-in or full-duplex audio.

### 4.3 Live adapter and release gates

| Candidate | Purpose | Gate before enabling |
|---|---|---|
| Native audio model | Natural speech-to-speech | Eligibility including audience, secure short-lived sessions, tool support, metering |
| Dograh Cloud | Managed workflows and voice sessions | Account/terms, widget controls, provider pricing, webhook authentication, test calls |
| Modular STT–LLM–TTS | Alternative within Dograh Cloud | Eligibility, compatibility, quality and measured cost |

Do not expose long-lived provider secrets to a browser. If Dograh supports scoped authorization for direct browser access, issue it only after a backend eligibility check and budget reservation. Verify this capability before enabling live calls. Keep live activation disabled until provider eligibility, integration and spending controls are verified and activation is explicitly authorized. Simulations remain limited to development and QA. No vendor endpoints or pricing are asserted in this document.

## 5. Personalized demo flow

```mermaid
sequenceDiagram
    participant Admin as Agency admin
    participant API as Managed backend
    participant DB as Database
    participant Visitor as Demo visitor
    participant Engine as Dograh headless widget
    Admin->>API: Save reviewed profile and publish demo
    API->>DB: Create versioned public snapshot and opaque link
    Visitor->>API: Resolve demo slug
    API->>DB: Check published state and expiry
    API-->>Visitor: Allowlisted public profile or unavailable
    Visitor->>API: Request live session after disclosure
    API-->>Visitor: Authorize bounded session only when gates pass
    Visitor->>Engine: Start live conversation
    Visitor->>Engine: End session
```

For development and QA, exercise the flow with fictional fixtures and a labeled local simulator. In M1, an authenticated administrator prepares a profile manually, reviews facts and publishes an immutable public snapshot. Store unknown values as unknown. A new profile revision does not silently alter published demos. Use an opaque high-entropy link; it does not by itself grant access to private data. A public lookup returns only approved fields, not full internal configuration.

Required live demo limits are 120 seconds per call, two sessions per link, seven-day expiry and one concurrent demo call project-wide. In the local simulator, a client-side timer is a usability feature, not a security control. Before distributing paid/live demos, enforce reservations at the backend and verify upstream limits against direct widget access. Revoking a page alone cannot revoke an independently usable widget token. Test copied tokens and direct provider access. No genuine booking, SMS, email or CRM writes from demo mode, even if a visitor requests them.

## 6. Data and API architecture

`DATABASE_SCHEMA.md` specifies the proposed SQL and access policies. The logical model is:

| Entity | Purpose |
|---|---|
| businesses | Tenant identity, prospect pipeline status, client status, timezone |
| business_members | Authorized user-to-tenant relationships |
| business_profiles | Versioned services, hours, FAQs, source references |
| demo_links | Public snapshot reference, opaque identifier, expiry, revocation |
| agents | Mode, provider reference, configuration revision |
| sessions / call_logs | Environment, channel, start/end, verified outcome |
| leads | Authorized production inquiry records |
| call_analyses | Optional structured summaries, model/review status |
| usage_events | Measured usage, estimated and reconciled costs |
| integrations | Server-only protected connection references |

Appointments, notifications and billing entities are deferred until actual integrations are required. Put a tenant identifier on every tenant-owned record. Use foreign keys and tenant-consistent relationships. Separate simulation and production via explicit environment fields, distinct agent configuration and independent permissions. Store timestamps in UTC with a business IANA timezone for display and reporting. Do not use public read/write RLS policies or trust a browser-provided tenant ID.

### Proposed internal endpoint contracts

These describe our backend, not Dograh's or any other vendor's existing APIs. Concrete names may change with the selected hosting stack.

| Endpoint | Purpose and authority |
|---|---|
| `GET /api/demo/:slug` | Public, allowlisted published profile only |
| `POST /api/admin/businesses` | Authorized agency admin creates profile |
| `POST /api/admin/demos` | Authorized agency admin publishes reviewed snapshot |
| `POST /api/admin/demos/:id/revoke` | Authorized admin disables future access |
| `GET /api/portal/metrics` | Authorized member, tenant derived from membership |
| `GET /api/portal/sessions` | Paginated tenant-specific history |
| `POST /api/voice/session` | Future approved session issuance with atomic quota reservation |
| `POST /api/webhooks/voice/:provider` | Future verified provider event ingestion |

All inputs validated server-side. Return explicit errors for invalid, expired, unauthorized, rate-limited or unavailable requests. Provider webhook authentication is mandatory and must follow documented verification mechanisms; use unique provider event/call IDs for idempotency. Validate the provider-to-tenant mapping using server-owned configuration, not an untrusted payload field. If the provider cannot authenticate events, do not expose a public write endpoint as a shortcut.

## 7. Analytics and reporting architecture

A client is paying for business value and ongoing management, not just access to a microphone interface. Initially build a small set of meaningful measurements rather than complex analytics.

| Metric | Source / definition |
|---|---|
| Browser demo sessions | Distinct sessions started; never labeled telephone calls |
| Connected production sessions | Provider-verified connection events |
| Session minutes | Measured connected seconds divided by 60 |
| Simulated outcomes | Clearly labeled example leads/bookings |
| Production leads | Distinct successfully persisted authorized records |
| Verified bookings | Actual successful booking records; deferred |
| After-hours activity | Verified production sessions outside business local hours |
| Failed sessions | Provider/backend errors when observed |

Aggregate on the backend using authorized tenant, environment and time range. Include only provider-verified production sessions and their authorized related records in production analytics. Deduplicate retries. Keep observed, estimated and provider-billed usage separate. Browser-reported telemetry is untrusted and cannot establish invoice amounts or actual telephone success. For M0, synthetic fixtures must be explicitly labeled. In M1, minimal demo telemetry may be collected only when appropriate and disclosed; do not collect real visitor contact details or recordings.

Post-call analysis is deferred until authorized transcript access and an eligible model are available. A short server task can summarize the transcript, classify intent and suggest follow-up. Treat transcript contents as untrusted data. Validate structured output, record analysis status and allow correction. A model may not declare a real booking successful independently of the scheduling record. Do not claim revenue recovered unless it is supported by actual client data and a defensible attribution method.

## 8. Cost protection, security and operations

- Default external AI integration to disabled. M0 must run with no paid credentials and zero model calls.
- Maintain explicit development, pilot and production environments. Use synthetic test data; do not copy real transcripts into test systems.
- Before enabling live sessions, verify provider age, audience, commercial-use and data-processing terms. Keep secrets server-side; enforce tenant isolation with deny-by-default policies and test cross-tenant access.
- Require a deliberate microphone start and a working stop action. Minimize data collection; publish clear disclosures and obtain applicable consent before recordings or transcription of real calls. Keep retention/export/deletion policies appropriate to authorized client use.
- For billable sessions, reserve worst-case usage atomically before creating credentials; enforce duration/concurrency, release unused reservation after verified termination or confirmed non-start, reconcile provider billing, and disable new sessions if the cap is reached or metering is unavailable. Alerts alone are not hard limits. Never enable a chargeable fallback automatically.
- Keep any future telephone service independent from browser hosting. Test authorized forwarding, human fallback and provider outage behavior. Do not promise 24/7 availability from the prototype.

## 9. Deployment strategy and budget

| Component | M0 | M1/M2 candidate | Financial boundary |
|---|---|---|---|
| Frontend | Local preview | Eligible free managed static hosting | Verify build/hosting quotas |
| Data | Fictional local fixtures | One managed backend free tier | Verify inactivity, storage and auth limits |
| Voice | Scripted text, optional browser speech | Eligible bounded live adapter only if approved | No automatic paid requests |
| Domain | Local/default host URL | Default hosted subdomain | Custom domain optional later |
| Phone / SMS | Disabled | Deferred | Separately budgeted |
| Reports | Synthetic preview | Provider-verified production metrics | No paid analysis required initially |

The ₹500 ceiling covers total initial outlay, including all provider charges, taxes and currency conversion. Free or nominal pilot fees do not guarantee cost coverage. Track total cash outlay and projected obligations before approving purchases. If a free tier becomes unavailable, stop the affected feature or return to the local prototype rather than upgrading automatically. No VM or Dograh Cloud subscription is required for the initial build.

## 10. Implementation order and exit criteria

| Milestone | Deliverable | Exit test |
|---|---|---|
| M0 | One fictional profile, scripted text demo, optional browser speech | Works without provider credentials; no external actions; text fallback and stop work |
| M1a | Branded personalized pages and profile administration | Two distinct fictional profiles resolve correctly; expired/revoked links fail |
| M1b | Gated Dograh browser voice | Eligibility, budget, secure session issuance and revocation tested; may remain deferred |
| M2 | Authenticated client portal and reporting | Tenant isolation and environment separation tested; empty/error states honest |
| M2a | One or two limited authorized browser pilots | Agreed scope, appropriate commercial arrangements, measured costs and privacy checks |
| M3 | Optional managed telephone receptionist | Verified provider terms, funding, routing, consent, failover and real-call acceptance tests |

Start development and QA with Clearview Auto Detailing as the canonical fixture. Follow the assigned phase in `CODEX_BUILD_PROMPTS.md`; keep live services disabled while testing provider-independent behavior.

## 11. Pending technical decisions

1. Verify actual Supabase and frontend hosting quotas and terms.
2. Test browser speech behavior on Android Chrome, desktop Chrome and Safari; record results rather than assuming compatibility.
3. Validate the proposed SQL, tenant membership policies and public demo snapshot access in development.
4. Verify Dograh integration and spending controls and select an eligible voice model. Prefer a native Live API and retain modular STT–LLM–TTS as an alternative.
5. Agree pilot duration, exact scope and fee, then decide which business features are needed. Do not promise telephone reception as part of a browser-only trial.

Follow `CODEX_BUILD_PROMPTS.md` for phase order and `DOGRAH_INTEGRATION.md` for the live release gates.
