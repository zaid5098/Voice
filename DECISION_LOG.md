# Voice AI Agency — Decision Log

Version 0.2 | 2026-12-03 | Planning baseline

**Status:** No application deployment, provider purchase, live voice call or database migration has been verified in this project. Documentation is not evidence of a working integration.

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
| V01 | Eligible provider and commercial/audience/data-use terms; adult involvement where required; no bypass of age restrictions | Open |
| V02 | Dograh Cloud API access, supported native model, actual pricing and minimum combined checkout within ₹500 | Open |
| V03 | Widget attachment, supported origin and agent switching; automated token provisioning optional | Open |
| V04 | Provider-enforced duration, quota, concurrency, expiry/revocation, direct token reuse protection and hard global spending ceiling; no auto-recharge | Blocking public live demos |
| V05 | Actual two-tenant RLS, backend authorization and immutable demo snapshots | Untested |
| V06 | Authentic post-call browser webhook, replay/deduplication, trusted run mapping and reconciliation | Untested |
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

Prompt 1 is the next implementation phase when assigned. Live calls require V01–V04 and explicit authorization. Production also requires V05–V08.

## 6. Update convention

Append date, decision ID, old/new direction, reason, evidence/reference, affected files and test status for each material change. Update PROJECT_CONTEXT.md when active decisions change. Do not mark a candidate as finalized or a gate as passed without evidence.

2026-12-03 — D04–D06, D13–D14 and D19–D20 updated from the project owner’s decisions following Prompt 0. The project references and Codex prompts were reconciled. This was a documentation review; provider access, spending controls and database policies remain untested.
