# Codex build prompts — v0.2

Use one prompt per task, in order. Review changes and merge each successful phase before starting the next. `AGENTS.md` supplies persistent constraints; use current project references for the assigned phase.

## 0 — Repository verification

```text
Inspect the current Git repository. Run git status, git remote -v and list tracked project files. Read AGENTS.md, PROJECT_CONTEXT.md, DECISION_LOG.md and DOGRAH_INTEGRATION.md. Confirm the repository, branch, available references and current implementation state. Identify contradictions or missing files. Do not modify files.
```

## 1 — Application foundation

```text
Implement the application foundation following AGENTS.md and the project references. If no app exists, scaffold React + TypeScript + Vite + Tailwind. Add responsive routes /login, /admin, /admin/businesses/:id, /admin/demos, /demo/:slug and /portal. Use dark charcoal, lime accent, accessible controls and mobile navigation. Implement reusable types, repository interfaces, a voice adapter interface and clearly labeled fictional fixtures using Clearview Auto Detailing. Provide functional local preview without external credentials. Add README setup commands, .env.example, .gitignore, build/typecheck/test scripts. Keep live features disabled. Run checks and report results.
```

## 2 — Database and authorization

```text
Implement Supabase migrations and auth integration from DATABASE_SCHEMA.md. Review SQL and reconcile provider mappings and demo limits with DOGRAH_INTEGRATION.md. Add agency admin and business member roles, tenant-scoped RLS, server-side authorization and trusted provider IDs. Persist separate prospect pipeline and client statuses. Restrict client reads to provider-verified production sessions and their authorized related records. Implement business profile CRUD with reviewed revisions, services, FAQs, hours and timezone. Keep fictional fixtures separate. Add migration and two-tenant access tests, including anonymous and unauthorized requests. Do not apply migrations to a remote database. Report any setup or test prerequisites.
```

## 3 — Dograh agent management

```text
Implement a typed server-side Dograh adapter using verified official REST/SDK contracts from DOGRAH_INTEGRATION.md. Support create/import template, duplicate, update draft, publish, status refresh and manual workflow linking. Store trusted tenant, environment, workflow ID/UUID and revision mappings. Add corresponding admin controls, validation, idempotency, serialized mutations and actionable provider errors. Default to mock transport; do not make live mutations. Use VOICE_AGENT_PROMPTS.md for agent behavior. Keep demo and production workflows separate. Prefer a native speech-to-speech Live API and retain modular STT–LLM–TTS as an alternative. Keep the model configurable. Test success, failures, retries and unauthorized access. Mark unverified endpoints as blocked, not implemented guesses.
```

## 4 — Personalized demo and widget

```text
Implement /admin/demos and /demo/:slug. Create, preview and revoke opaque expiring demo links; let the admin copy the URL at creation with immutable reviewed snapshots. Resolve links server-side; return approved public fields only. Default expiry seven days. Support manual attachment of documented Dograh widget configuration. Integrate official headless widget behind VoiceAdapter using verified lifecycle APIs; no arbitrary script injection. Add Start/End, microphone permission, connection/error states, cleanup and prevention of duplicate starts or wrong-agent reuse. Label independent AI demo and simulated booking. Keep live activation disabled; restrict visibly labeled mock mode to development and QA. Test two distinct businesses, expired/revoked links, denial and disconnect.
```

## 5 — Live release and budget gates

```text
Implement fail-closed live authorization, admin release checklist and mocked budget enforcement. Required limits: 120 seconds per call, two sessions per link, seven-day expiry and one concurrent demo call project-wide. Preserve the ₹500 maximum initial outlay. Add atomic maximum-cost reservation, idempotency and usage reconciliation. Record evidence for DECISION_LOG.md gates V01–V04: eligible provider, full cost including minimum checkout, actual widget contract and upstream hard duration/quota/revocation/spending enforcement. Do not activate paid or restricted APIs; keep live activation disabled until provider eligibility, integration and spending controls are verified and activation is explicitly authorized. Test parallel starts across different links, expiry, token reuse, revocation, exhaustion and uncertain usage. Never treat a client timer as a hard cap.
```

## 6 — Prospect conversion and client analytics

```text
Implement authorized conversion that atomically sets prospect status to converted and client status to pilot. Keep live activation independent. Prepare separate production workflow mapping. Add /portal/calls, /portal/leads and /portal/reports with tenant-scoped provider-verified production sessions, duration, outcomes, authorized leads and reviewed summaries. Implement post-call webhook receiver against verified authentication and event contracts; deduplicate, reject mapping mismatches and reconcile missing events. Use clearly labeled fixtures in development and QA; keep the client portal empty when verified data is unavailable. Add date filters, pagination, empty states and admin-only usage/cost reporting. No invented metrics, raw recordings or real booking/SMS/telephony. Test tenant isolation, exclusion of demo and browser-observed activity from records and aggregates, conversion, invalid signatures and replay.
```

## 7 — Final review and deployment preparation

```text
Audit the implementation against AGENTS.md and current project references. Fix confirmed defects. Run build, typecheck, lint and available automated tests. Verify mobile layouts, RLS, credential handling, provider mappings, demo isolation, fail-closed gates and webhook validation. Update README with reproducible setup and a free-tier deployment checklist; do not deploy, purchase or enable live services. Update DECISION_LOG.md with actual evidence, failed/unrun checks and remaining blockers. Prepare changes for review.
```

## Repair prompt

```text
Fix [issue] in [route/component]. Reproduce: [steps]. Actual: [sanitized error]. Expected: [behavior]. Inspect existing code, make the smallest safe fix and run relevant tests. Preserve working features, schema, authorization and budget gates. Report changes and results.
```

## Review / pull request prompt

```text
Review the current diff for regressions, secrets, unsafe migrations and unauthorized external actions. Run relevant checks. Summarize changes and blockers. If requested and supported by the environment, create a pull request against main; do not merge or push directly to main.
```
