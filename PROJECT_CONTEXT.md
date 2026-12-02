# Voice AI Agency — Project Context

Version 0.1 | 2026-12-01 | Planning baseline; no live integration tested

Paste this into a new AI conversation or project knowledge. It is context, not a build task. Wait for a specific implementation prompt before editing code.

## Objective and constraints

- Build a managed AI receptionist agency for US small businesses, initially serving 1–2 clients through limited pilots.
- Acquire prospects with personalized, genuinely conversational browser voice demos and unique shareable links.
- Monetize setup, recurring service and maintenance; provide private client reporting. Pilot pricing is undecided.
- Founder is a beginner. Target ₹0 development cost; maximum initial total outlay ₹500 (preferred range ₹200–₹500). Include all accounts, credits, taxes and currency conversion. No automatic paid upgrades, purchases or recharges.
- No OpenAI Realtime API. No separate VM or self-hosting initially. Respect provider age, audience, commercial and data-use terms; eligible adults handle accounts and contracts where required. Never bypass eligibility restrictions.

## Latest architecture decisions

| Component | Current direction | Status |
|---|---|---|
| Business model | Managed agency, not public SaaS | Agreed |
| Frontend | Lovable / React / TypeScript / Tailwind | Preferred |
| Backend | One managed PostgreSQL/auth backend: Supabase or Lovable Cloud | Selection pending |
| Voice infrastructure | Dograh Cloud API/SDK + headless widget | Preferred, untested |
| Voice architecture | Native speech-to-speech Live API | Preferred, not finalized |
| Gemini Live | Technical candidate only; eligibility and audience restrictions are blockers | Not approved |
| Modular STT + LLM + TTS | Alternative if cost, quality or eligibility favors it | Open |
| Scripted/browser simulation | Local development and QA only; visibly labeled | Agreed |
| Telephone / real booking / SMS | Separate production phase | Deferred |
| First niche | Fictional Clearview Auto Detailing fixture; actual niche undecided | Open |

Dograh is intended to power real prospect demos **before** conversion, not only after a sale. Do not silently revert to a simulation-only product or assume the modular stack is final.

## System and lifecycle

1. Agency admin enters a reviewed business profile: services, FAQs, hours, timezone and agent instructions.
2. Backend calls Dograh's documented management API to create or duplicate a workflow, update and publish it. Store trusted local tenant, agent and provider-workflow mappings. Manual Dograh setup and widget attachment are acceptable initially.
3. A personalized `/demo/:slug` page uses the official Dograh headless widget for a real browser conversation, once release gates pass. No real booking, contact capture, SMS or other side effects; use fictional inputs.
4. Conversion changes business status only. Reuse the profile and create a separate production workflow; activate only after authorization, eligibility, privacy, budget and reliability checks.
5. Authenticated post-call events reach our backend, which validates tenant mapping, deduplicates and stores permitted results. Clients see only their own verified production sessions, leads, summaries and metrics. Do not count demo calls as production.

Dograh Cloud runs the voice engine. Lovable hosts the branded application. Backend functions manage secrets, short API requests and reporting; they do not proxy persistent audio streams. The widget plays existing published workflows; it is not an agent builder. Keep privileged API keys server-side.

## Cost and release gates

Previously documented Dograh Cloud figures (2026-12-01 integration notes; recheck before purchase): $0.01/platform minute, credit top-ups starting at $5, additional model/telephony charges; no verified recurring free allowance. Native cost = platform + audio/text inference + applicable extras. Modular cost = platform + STT + LLM + TTS + extras. Never double-count STT/TTS for native audio.

Suggested demo limits: 120 seconds/call, two calls/link, seven-day expiry, one concurrent demo. These are requirements, not proven provider features. Require provider-enforced duration, quota, revocation and hard total spending control, including direct widget-token reuse. A frontend timer is insufficient. If not enforceable, keep public live demos disabled.

Use tenant-scoped authorization/RLS, opaque expiring links, immutable approved snapshots, verified webhooks and minimal authorized data retention. No raw recordings or real customer transcripts by default. Never fabricate booking confirmations, metrics or test results.

## Reference files and precedence

- Latest explicit user decisions take priority; this file reconciles earlier architecture assumptions.
- `DOGRAH_INTEGRATION.md`: current voice integration specification; supersedes older simulation-only/optional-Dograh assumptions.
- `Voice_AI_Agency_PRD_v0.2.md`: overall requirements; older voice decisions superseded here.
- `ARCHITECTURE.md`: engineering boundaries and modules, subject to integration updates.
- `DATABASE_SCHEMA.md`: canonical schema/RLS; review migrations for provider mappings and demo limits.
- `VOICE_AGENT_PROMPTS.md`: canonical fictional profile and conversation behavior.
- `LOVABLE_BUILD_PROMPTS_v0.2.md`: superseded for live integration; do not run as final build sequence. Version 0.3 pending.
- `DECISION_LOG.md`: pending creation; maintain latest changes, reasons, evidence and blockers.

## Instructions for AI assistance

- Keep explanations beginner-friendly; keep coding prompts crisp: task, stack, behavior, constraints, acceptance tests. No repeated business strategy or motivational filler in build prompts.
- Check current official docs for exact API capabilities, pricing, terms and free allowances. Never invent endpoints or claim untested integrations work.
- Separate agreed decisions, preferred candidates, assumptions and verified test results. Flag contradictions before changes; update context/decision log when decisions change.
- Build incrementally; preserve existing functionality; report actual tests and blockers. Do not spend credits or enable billing without explicit approval and eligibility.

## Next tasks

1. Create `DECISION_LOG.md` and reconcile stale PRD/architecture voice assumptions.
2. Verify eligible native provider, Dograh Cloud account/API access, full costs, widget provisioning, quota/termination and webhook authentication. Document evidence and unresolved gates.
3. Write `LOVABLE_BUILD_PROMPTS_v0.3.md` for API-first integration, safe disabled live mode and genuine voice demos when approved.
4. Implement and test a fictional business end-to-end. No real customer data or commercial deployment before release gates pass.
