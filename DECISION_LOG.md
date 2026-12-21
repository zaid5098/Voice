# Voice AI Agency — Decision Log

Version 0.2 | 2026-12-03 | Planning baseline

**Status:** Prompts 1–7 are ready for private QA. Live provider integration and production release gates remain open.

## 1. Active decisions

Status key: **Agreed** = project requirement; **Preferred** = candidate, not approved for production; **Open** = decision pending; **Deferred** = outside current release.

| ID | Status | Decision | Reason / constraint |
|---|---|---|---|
| D01 | Agreed | Managed voice receptionist agency for US businesses; first 1–2 limited pilots | Avoid full public SaaS scope |
| D02 | Agreed | ₹0 development target; ₹500 maximum initial total investment | Include credits, taxes, FX and all services; no automatic purchases or upgrades |
| D03 | Agreed | Personalized, genuine browser voice demos before prospect conversion | Main acquisition method; simulations are visibly labeled and limited to development and QA |
| D04 | Agreed | React / TypeScript / Tailwind | Branded admin, demo pages and client portal |
| D05 | Agreed | Supabase PostgreSQL/Auth and short server-side functions | One managed backend; verify free allowances |
| D06 | Agreed | Dograh Cloud API/SDK + official headless widget | Hosted audio execution and agent management without own VM; access and budget gates pending |
| D07 | Preferred | Native speech-to-speech Live architecture | Fewer model components; compare measured total cost and quality |
| D08 | Open | Eligible native provider/model | Gemini Live is a technical candidate only; age, intended audience and data terms are blockers, not bypassable |
| D09 | Open | Modular STT + LLM + TTS fallback | Select only if compatible, eligible and justified by measured cost/quality |
| D10 | Agreed | No OpenAI Realtime API; no dedicated VM initially | User preference and low budget |
| D11 | Agreed | Create/manage workflows via backend API; manual setup/widget attachment acceptable initially | Avoid building a visual workflow editor; automation must use documented endpoints |
| D12 | Agreed | Separate demo and production agents, trusted tenant mapping | Demo cannot execute real bookings, messages, calls or contact capture |
| D13 | Agreed | Prospect pipeline status and client status are separate; conversion updates them without activating live services | Production requires explicit authorization and release checks |
| D14 | Agreed | Private client portal: provider-verified production calls, authorized leads and reviewed summaries | Exclude demo, synthetic and browser-observed data from production analytics |
| D15 | Agreed | Backend credentials, tenant RLS, verified webhooks, minimal data retention | Security and privacy baseline |
| D16 | Open | First niche, pilot fee, recurring pricing | Clearview Auto Detailing is a fictional test fixture; actual market not selected |
| D17 | Deferred | Telephony, real booking, SMS, automatic billing, self-hosting | Add only after authorized browser validation and cost review |
| D18 | Agreed | Sequential Codex implementation prompts | Scope each task to the assigned phase |
| D19 | Agreed | 120 seconds per call, 2 sessions per link, 7-day expiry and 1 concurrent demo call project-wide | Verify upstream enforcement before live activation |
| D20 | Agreed | Clearview Auto Detailing is the canonical test business | Simulations and fictional fixtures are limited to development and QA |

## 2. Changes and superseded decisions

| Sequence | Earlier direction | Current direction / reason |
|---|---|---|
| C01 | Tutorial's single-business OpenAI Realtime application | Rejected as production foundation: public RLS, fake calendar success, missing tenant isolation and unreliable booking logic |
| C02 | Build a complete custom Vapi alternative | Reuse hosted voice infrastructure; own the branding, business configuration and reporting |
| C03 | Self-host Dograh on a VM | Managed Dograh preferred for initial low usage; revisit self-hosting only after cost/capacity evidence |
| C04 | Modular pipeline as default | Native Live preferred after budget clarification; modular remains fallback, not final |
| C05 | PRD v0.2: Dograh optional later; browser simulation first | Dograh intended for real prospect demos before conversion; mock remains development-only |
| C06 | Widget treated as full agent builder | Widget runs published agents; API/SDK manages workflows; no standalone builder widget assumed |
| C07 | Dashboard URL used as API base | Integration notes identify `https://api.dograh.com`; verify actual API version/auth before use |
| C08 | Widget limits described as absent | Later docs mention usage limits; effective expiry, termination, revocation and monetary caps remain unverified |
| C09 | 180-second local demo timeout | Required limits recorded in D19 |
| C10 | ₹0 or nominal-cost live commercial service assumed possible | Free development target only; real calls and managed model services can incur charges; no guarantee of free pilots |

## 3. Cost assumptions — recheck before any purchase

Prior documentation recorded Dograh Cloud PAYG at $0.01/platform minute, credit top-ups starting at $5, and additional model/telephony costs. No verified recurring Cloud free allowance or exact trial credit amount. These figures are historical planning inputs, not a current checkout quote.

- Native browser minute = platform + billed audio/text/model consumption + applicable extras. Do not add separate STT/TTS unless actually used.
- Modular browser minute = platform + STT + LLM + TTS + applicable extras.
- Earlier ~$0.023/min demo estimate was **modular**, not native; do not use it as the chosen stack's price.
- Browser demos have no telephone carrier charge; production phone calls may add number rental, carrier/streaming fees and other charges.
- Distinguish marginal usage from minimum credit purchases, taxes, exchange rates, unused credits and fixed hosting costs. No paid account or model activation without approval and eligibility.

## 4. Release blockers and verification register

| ID | Required evidence | Status |
|---|---|---|
| V01 | Eligible provider and commercial/audience/data-use terms | Open. The Gemini Developer API requires eligible adult account holders. Provider and audience eligibility need review before activation. |
| V02 | Dograh Cloud API access, supported native model, actual pricing and minimum combined checkout within ₹500 | Open. The mock rate is test data. Minimum checkout and all-in charges remain unverified. |
| V03 | Widget attachment, supported origin and agent switching; automated token provisioning optional | Headless contract reviewed. Cloud serving, origin and mixed-agent switching remain unverified. |
| V04 | Provider-enforced duration, quota, concurrency, expiry/revocation, direct token reuse protection and hard global spending ceiling; no auto-recharge | Blocking. Published source shows duration configuration, token expiry, atomic per-token quota and deactivation. Cloud enforcement and binding every call start to our reservation remain unverified. |
| V05 | Actual two-tenant RLS, backend authorization and immutable demo snapshots | Local migration tests cover member isolation, admin RPCs and immutable snapshots. Production verification remains open. |
| V06 | Authentic post-call browser webhook, replay/deduplication, trusted run mapping and reconciliation | Mock receiver and database replay checks passed. Cloud delivery and reconciliation remain unverified. |
| V07 | Real voice quality, latency, interruptions, disconnect handling and measured consumption | Untested |
| V08 | Authorized production pilot, consent/privacy, fallback routing, support scope, reliable business tools | Blocking production |

Live activation stays disabled until eligibility, integration and spending controls are verified and activation is explicitly authorized. Use a clearly labeled fictional development fixture, not a misleading simulated sales demo. Do not collect real customer information before production gates pass.

## 5. File precedence and next implementation task

Follow the latest explicit user decisions, then PROJECT_CONTEXT.md and this decision log. DOGRAH_INTEGRATION.md governs voice integration details. DATABASE_SCHEMA.md and VOICE_AGENT_PROMPTS.md remain reference contracts subject to the corrections above. Flag conflicts; do not silently override requirements.

| File | State |
|---|---|
| PROJECT_CONTEXT.md | Current project brief |
| DOGRAH_INTEGRATION.md | Current integration design; untested |
| Voice_AI_Agency_PRD_v0.2.md / ARCHITECTURE.md | Product requirements and engineering blueprint |
| DATABASE_SCHEMA.md / VOICE_AGENT_PROMPTS.md | Proposed data model, access policies and canonical agent behavior |
| AGENTS.md / CODEX_BUILD_PROMPTS.md | Repository instructions and phased implementation sequence |
| COST_AND_PRICING.md / TESTING_CHECKLIST.md | Pending standalone documents |

The local workspace includes workflow management, bounded QA demos, client reporting and deployment preparation. Live calls require V01–V04 and explicit authorization. Production also requires V05–V08.

## 6. Update convention

Append date, decision ID, old/new direction, reason, evidence/reference, affected files and test status for each material change. Update PROJECT_CONTEXT.md when active decisions change. Do not mark a candidate as finalized or a gate as passed without evidence.

2026-12-03 — D04–D06, D13–D14 and D19–D20 updated from the project owner’s decisions following Prompt 0. The project references and Codex prompts were reconciled. This was a documentation review; provider access, spending controls and database policies remain untested.

2026-12-03 — Prompt 3 adds backend-managed workflow mappings and per-business voice personality. The default is warm, cheerful and professional. Drafts prefer native Live audio and support the modular alternative. Management writes run against a local mock. Cloud release gates remain open.

2026-12-03 — Prompt 7, D14–D15 and V04–V06. The final audit found that a webhook run ID collision could promote a browser-observed session, including existing outcomes and linked records. Migration 007 rejects that transition and rolls back the event transaction. The regression test confirms the session and lead stay hidden. Workflow management now requires explicit transport selection. The frontend build rejects privileged Supabase key formats. Netlify configuration and the README prepare a static HTTPS deployment with microphone access disabled.

All 30 automated tests passed. They exercised tenant RLS, conversion and reporting, agent mappings, public snapshot isolation, demo expiry and revocation, serialized mock reservations, budget exhaustion, webhook bearer authentication and replay handling. Lint, frontend type-check, both Deno function checks and a configured production build passed. A synthetic secret key failed the build as intended. Local Supabase migrations, password Auth, two-tenant PostgREST isolation, membership revocation and protected browser routes passed. The container health probe failed initially. Direct application checks passed with the probe ignored. Six fixture routes fit 360 and 390 px Chromium viewports. All five authenticated portal views loaded their empty results at 360 px without horizontal overflow.

V01–V04 and V07–V08 still require owner and provider evidence. The ₹500 ledger and 120-second, two-session, seven-day and one-concurrent-call checks are local evidence only. V06 lacks Cloud delivery, guaranteed retries, gap monitoring and backfill beyond three pages of 100 runs. Collisions require trusted reconciliation. See the README recovery instructions. Free-tier account limits, hosted configuration and production RLS have not been verified. No paid call or public deployment was performed.

2026-12-04 — Dashboard and Auth update. The owner confirmed the seven hosted migrations and migration history, Netlify hosting with automatic publishing disabled, and administrator magic-link access. The hosted QA usage grant is intentionally revoked and Edge Functions remain undeployed. The UI treats both states as unavailable while retaining profile editing and demo link management. Password recovery uses a separate PKCE client with a verified recovery event before password updates. No database changes are required. Local Chromium and Supabase verified a reset email, password change, rejected direct and reused links, magic-link sign-in, structured profile editing and unavailable workflow handling.

2026-12-05 — Product workspace update. Directory metrics use administrator-authorized records. Migration 008 adds auditable business lifecycle and membership mutations, retains profile revisions during archive, and blocks permanent deletion for dependent records. It preserves the existing client policies and makes the tenant predicate deny archived businesses. Migration 009 adds eligible demo preview and link status while leaving the hosted QA spending permission outside its scope. Workflow management uses only the private QA mock. Provider access and voice activation remain gated. Portal charts use the existing verified production report and show duration coverage.

All 37 automated tests, lint, type-check, the configured frontend build and both Deno function checks passed. All nine migrations applied in order to a fresh local Supabase database. Chromium tested actual local Auth, recovery email and magic links, tenant and administrator restrictions, profile revisions, the mock workflow lifecycle, preview/copy/expiry/revocation, membership changes, archive/restore, permanent deletion and verified reporting with pagination. Admin, client and demo routes fit all seven requested viewport widths from 320 to 1440 px. The intentionally revoked QA usage state was simulated as a 42501 response in the browser suite. Local screenshots use fictional records. Hosted migrations 008 and 009 and external provider verification remain pending separate authorization.

## 2026-12-05 · Phase 10

Adopt read-only GitHub CI and ephemeral local staging. Test both a fresh install and the previous frontend on an incrementally upgraded, QA-restricted database. Keep approval and hosted credentials on a designated owner machine. Bind frontend artifacts to the tested main push, public build settings and prior published baseline. Verify database history, backup readability, RLS and revoked access before publication. Roll back the frontend independently and recover database changes through reviewed forward migrations.

A public PUBLISHED_COMMIT variable can identify the actual deployed baseline across multiple main pushes. The release rejects a database behind that baseline or a packaged frontend tested against a different revision.

### Phase 10 mobile release review

Use Codespaces for Android-based development, review and fictional QA. Run approved production releases from an encrypted owner-managed machine. Support the Supabase session pooler on port 5432 with the exact dashboard hostname, project-qualified database user and verified TLS. Check tenant RLS and authorization with existing identities and compare protected data before and after migration. Keep Netlify locked through upload and publish with the explicit publish-and-lock endpoint. Journal every potentially interrupted mutation.

## 2026-12-07 · Emergency Stop and mock recovery

On main at `906f2b6`, both stop and resume failed through disposable Supabase/PostgREST with `UPDATE requires a WHERE clause` and `safeupdate` loaded. The failed stop left the mock-start flag clear. Migration 010 replaces `admin_demo_usage(text,uuid,uuid)` in place and targets the singleton row in both updates. The nine earlier migrations match main byte-for-byte. The replacement preserves the authorization check, security-definer configuration, restricted search path, project lock, settlement, reconciliation and spending limits.

The incremental rehearsal applied 010 to a nine-migration stack with the QA RPC grant revoked. The authenticated administrator still received SQLSTATE 42501, and the baseline browser suite, existing account and tenant checks, and local migration dry run passed. See [the isolated QA retest](RELEASE.md#retest-emergency-stop-in-isolated-qa).

The fresh installation applied all ten migrations with `safeupdate` loaded by PostgREST. Tests passed for idle and active stop, reload persistence, mock settlement and reservation release, stopped-state rejection, resume, retained per-link and budget limits, uncertain reservations and trusted settlement, and anonymous and nonadministrator denials. Chromium also verified that the stopped state survived reload and resume re-enabled reservation. Both disposable browser suites passed across seven viewport widths. The local container health probe returned 403 and the existing runner bypassed that probe. Actual Auth and PostgREST requests passed with database safety enabled. Lint, type checks, the configured frontend build, 37 application tests, seven release tests, both Edge Function type checks and the staged secret scan passed.

## 2026-12-07 · Consolidated demo QA and mobile controls

The operator confirmed prior isolated QA including workflow publishing, mock ledger limits, idle stop and resume after migration 010, and a revoked URL becoming unavailable. The earlier unexpected revocation was not reproduced. This repair separates reservation from a two-step link-specific revocation and puts status and error announcements beside their actions.

Migration 011 uses a private request receipt keyed by administrator and request UUID. The updated UI keeps a retry UUID across failures in the same tab and requires an explicit step to prepare another link. A committed replay returns no URL. The share token remains in page memory after successful creation and only its hash is stored in the database. The prior create RPC supports the previous frontend. The existing usage RPC adds per-link capacity and reservation quotes under the same authorization, locking and permission rules.

Fresh disposable Supabase and Chromium passed with database safe updates enabled. Checks included mobile button position during a delayed failure and retry, rapid taps, three concurrent PostgREST calls producing one link and one URL, replay, unauthorized callers, immutable snapshots and valid public access. Chromium also verified cancel and confirm revocation, expiry, suspension, invalid tokens and active stop through recovery and exhaustion. The dedicated PostgREST suite verified budget enforcement and uncertain session reconciliation. All 37 application tests, seven release tests, lint, typecheck, configured build and both Edge Function checks passed. The local container health probe returned 403 with the existing runner's health-check bypass. Actual Auth and PostgREST requests passed. Manual device acceptance and provider release gates are tracked in [the testing checklist](TESTING_CHECKLIST.md).

The incremental disposable upgrade from main at `23712e5` passed with the intentionally revoked QA RPC grant. An administrator still received SQLSTATE 42501 after the upgrade. The prior frontend passed Chromium on the upgraded database across seven viewport widths, and the local migration dry-run and fictional append passed. All ten prior migrations match main byte-for-byte. The staged secret scan found no leaks.

## Phase 12 — Connected Dograh BYOK agency

- Manual creation and publication in Dograh Cloud are accepted for the initial MVP. Local linking is read-only and requires an explicit business/profile/environment approval pinned to the Dograh workspace, workflow ID and UUID, published definition/revision and named BYOK configuration. Demo and production workflows have distinct mappings. Native audio is preferred, with no OpenAI Realtime.
- Dograh directly confirmed to the owner that signup credits apply to BYOK at $0.01 per platform minute, credit exhaustion stops call handling and WebRTC and transcript carry no additional Dograh charge. Independent model costs, live cutoff behavior and billing granularity remain pending private verification. The INR 0 development target and INR 500 total initial ceiling govern all providers.
- The owner-supplied Cloud OpenAPI PDF established endpoint and schema availability. Official upstream source explains deployment-dependent semantics. The public machine-readable JSON was blocked by the Cloud network. No authenticated Dograh operation or live call was performed.
- Organization-scoped reads and the authenticated post-call receiver are gated separately. Production ingestion checks active approved mapping, definition, time cutoff and provenance, deduplicates runs and reconciles optional USD charges. Authorized extracted analysis stays unreviewed. Client metrics exclude demo, mock, browser-observed and unapproved analysis. Lead and appointment records require independent authorization and evidence.
- Public voice activation remains blocked. Upstream embed update can reactivate the same token with its existing counter, expiry is expressed in days, and the public signaling implementation does not establish revocation of issued sessions or an administrative active-call hangup. The legacy browser attachment path is retired. No reservation or authorization is available for live calls. QA keeps the atomic mock budget and Emergency Stop.
- Migration 012 is forward-only. It closes the reusable token attachment grant and adds service-role wrappers for linking and reporting. Previous migrations remain byte-for-byte identical. [Contract and evidence](DOGRAH_INTEGRATION.md#phase-12-cloud-contract-and-integration) · [Private acceptance runbook](PRIVATE_DOGRAH_LIVE_TEST.md)
