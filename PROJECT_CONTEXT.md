# Voice AI Agency — Project Context

Phase 12 | Connected BYOK preparation | Cloud runtime verification pending

Paste this into a new AI conversation or project knowledge. It is context, not a build task. Wait for a specific implementation prompt before editing code.

## Objective and constraints

- Build a managed AI receptionist agency for US small businesses, initially serving 1–2 clients through limited pilots.
- Acquire prospects with personalized, genuinely conversational browser voice demos and unique shareable links.
- Monetize setup, recurring service and maintenance; provide private client reporting. Pilot pricing is undecided.
- Founder is a beginner. Target ₹0 development cost; maximum initial total outlay ₹500. Include all accounts, credits, taxes and currency conversion. No automatic paid upgrades, purchases or recharges.
- No OpenAI Realtime API. No separate VM or self-hosting initially. Respect provider age, audience, commercial and data-use terms; eligible adults handle accounts and contracts where required. Never bypass eligibility restrictions.

## Latest architecture decisions

| Component | Current direction | Status |
|---|---|---|
| Business model | Managed agency, not public SaaS | Agreed |
| Frontend | React / TypeScript / Tailwind | Agreed |
| Backend | Supabase PostgreSQL/Auth and short server-side functions | Agreed |
| Voice infrastructure | Dograh Cloud API/SDK + official headless widget | Agreed, untested |
| Voice architecture | Native speech-to-speech Live API | Preferred, not finalized |
| Gemini Live | Technical candidate only; eligibility and audience restrictions are blockers | Not approved |
| Modular STT + LLM + TTS | Alternative if cost, quality or eligibility favors it | Open |
| Scripted/browser simulation | Local development and QA only; visibly labeled | Agreed |
| Telephone / real booking / SMS | Separate production phase | Deferred |
| First niche | Clearview Auto Detailing is the canonical test business; actual niche undecided | Fixture agreed |

Dograh is the planned platform for genuine prospect demos before conversion. The voice model remains open.

## System and lifecycle

1. Agency admin enters a reviewed business profile: services, FAQs, hours, timezone and agent instructions.
2. Create and publish agents manually in Dograh Cloud. An agency administrator verifies and links a reviewed Dograh workflow to an approved business profile revision and environment through the gated read-only management path.
3. A personalized `/demo/:slug` page uses the official Dograh headless widget for a real browser conversation, once release gates pass. No real booking, contact capture, SMS or other side effects; use fictional inputs.
4. Track `prospect_status` and `client_status` separately. An authorized conversion marks the prospect converted and moves the client to pilot without activating live services. Reuse the profile and create a separate production workflow; activate only after authorization, eligibility, privacy, budget and reliability checks.
5. An authenticated post-call webhook can trigger server-side verification against an approved, active production mapping. Clients see only their own verified production sessions and authorized reporting. Authorized extracted analysis is held for review before publication. Exclude demo, synthetic and browser-observed activity from production analytics.

Dograh Cloud runs the voice engine. React, TypeScript and Tailwind provide the branded frontend. Supabase is the managed backend. Backend functions manage secrets, short API requests and reporting; they do not proxy persistent audio streams. The widget plays existing published workflows; it is not an agent builder. Keep privileged API keys server-side.

## Cost and release gates

Previously documented Dograh Cloud figures (2026-12-01 integration notes; recheck before purchase): $0.01/platform minute, credit top-ups starting at $5, additional model/telephony charges; no verified recurring free allowance. Native cost = platform + audio/text inference + applicable extras. Modular cost = platform + STT + LLM + TTS + extras. Never double-count STT/TTS for native audio.

Dograh directly confirmed to the owner that signup credits apply to BYOK at $0.01 per platform minute, call handling stops when credits run out, and WebRTC and transcripts carry no extra Dograh charge. Independent model charges still apply. Cloud runtime and balance behavior have not been tested.

Required demo limits: 120 seconds per call, two sessions per link, seven-day expiry and one concurrent demo call project-wide. Live activation stays disabled until provider eligibility, integration and spending controls are verified and activation is explicitly authorized. Upstream enforcement remains unverified. Require provider-enforced duration, quota, concurrency, expiry, revocation, direct widget-token reuse protection and a hard total spending cap. A frontend timer is insufficient. If not enforceable, keep public live demos disabled.

Use tenant-scoped authorization/RLS, opaque expiring links, immutable approved snapshots, verified webhooks and minimal authorized data retention. No raw recordings or real customer transcripts by default. Never fabricate booking confirmations, metrics or test results.

## Reference files and precedence

- Latest explicit user decisions take priority; this file reconciles earlier architecture assumptions.
- `DOGRAH_INTEGRATION.md`: current voice integration specification and release gates.
- `Voice_AI_Agency_PRD_v0.2.md`: overall product requirements.
- `ARCHITECTURE.md`: engineering boundaries and modules.
- `DATABASE_SCHEMA.md`: canonical proposed schema and RLS.
- `VOICE_AGENT_PROMPTS.md`: canonical fictional profile and conversation behavior.
- `CODEX_BUILD_PROMPTS.md`: phased implementation sequence.
- `DECISION_LOG.md`: decisions, evidence and blockers.

## Instructions for AI assistance

- Keep explanations beginner-friendly; keep coding prompts crisp: task, stack, behavior, constraints, acceptance tests. No repeated business strategy or motivational filler in build prompts.
- Check current official docs for exact API capabilities, pricing, terms and free allowances. Never invent endpoints or claim untested integrations work.
- Separate agreed decisions, preferred candidates, assumptions and verified test results. Flag contradictions before changes; update context/decision log when decisions change.
- Build incrementally; preserve existing functionality; report actual tests and blockers. Do not spend credits or enable billing without explicit approval and eligibility.

## Release status

Prompts 1–7 are implemented for local review. Follow README.md for private QA, mobile setup and the proposed free-tier configuration. The application defaults to disabled voice, workflow management and webhook ingestion. Private QA explicitly selects mock workflow management. See DECISION_LOG.md for verified checks and outstanding release gates.

The owner verified Netlify hosting and hosted Supabase sign-in, password recovery and tenant isolation. The product workspace update adds migrations 008 and 009 for operations and demos. They require separate review before any hosted rollout. Archive suspends access without removing retained records. Eligible permanent deletion retains audit references. The workflow handler currently runs only against an explicit private QA mock. See README.md for browser test setup and the decision log for provider rollout gates.

## Controlled delivery

The owner reports nine migrations applied, the redesigned frontend published on Netlify, and automatic builds, publishing and previews disabled. Hosted Edge Functions remain undeployed and authenticated access to admin_demo_usage remains revoked. Routine staging uses disposable local Supabase and fictional tenants. CI produces a short-lived main artifact. Production changes require a separate owner session. See [release operations](RELEASE.md).

Phase 12 keeps public voice off and prepares separate read-only gates for manual linking and post-call reconciliation. The attachment grant for reusable widget credentials is retired by migration 012. The owner-supplied Cloud export documents whole-day token expiry and one active token per workflow. Active-call termination and revocation of already-issued sessions remain release blockers. [Dograh contract](DOGRAH_INTEGRATION.md#phase-12-cloud-contract-and-integration) · [Private acceptance runbook](PRIVATE_DOGRAH_LIVE_TEST.md)
