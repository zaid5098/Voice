# AGENTS.md

## Project references

Read `PROJECT_CONTEXT.md` and `DECISION_LOG.md` before implementation. Consult `DOGRAH_INTEGRATION.md`, `DATABASE_SCHEMA.md`, `VOICE_AGENT_PROMPTS.md`, `ARCHITECTURE.md` and `Voice_AI_Agency_PRD_v0.2.md` for the relevant task. Follow the latest explicit user decisions and current decision log over older conflicting documents. Use `CODEX_BUILD_PROMPTS.md` as the implementation sequence. Report material conflicts and missing references before implementing affected features.

## Stack and scope

- React, TypeScript, Tailwind CSS; Supabase PostgreSQL/Auth and short server-side functions. Reuse an existing compatible stack if present; flag changes before replacing it.
- Dograh Cloud API/SDK for agent management and official headless widget for live browser audio. Prefer a native speech-to-speech Live API. Retain modular STT–LLM–TTS as an alternative. The model and account remain unapproved. No OpenAI Realtime or dedicated VM.
- Implement the assigned phase in `CODEX_BUILD_PROMPTS.md` only. Do not expand scope or silently change architecture. Preserve working code and migrations.

## Security and spending

- INR 0 development target; INR 500 total initial ceiling. No purchases, paid upgrades, auto-recharges, production calls or external mutations without explicit authorization and verified eligibility. Respect provider age, commercial, audience and privacy terms; never bypass restrictions.
- Keep privileged keys server-side. Commit only `.env.example` placeholders; never commit credentials. Enforce backend authorization and tenant RLS. Review migrations before applying them; do not run destructive commands against shared databases.
- Use fictional Clearview Auto Detailing as the canonical test business. Restrict simulations and mock providers to development and QA. Clearly label simulations; do not claim they are live AI. Separate demo and production workflows, sessions and tools. Demo tools must have no real-world side effects or personal-data collection.
- Live activation stays disabled until provider eligibility, integration and spending controls are verified and activation is explicitly authorized. Enforce 120 seconds per call, 2 sessions per link, 7-day expiry and 1 concurrent demo call project-wide. Require verified provider-side duration, usage, revocation, token reuse protection and hard spending controls before enabling public calls. Frontend timers alone are insufficient. Never invent provider endpoints or treat documented capabilities as tested.
- Validate webhook authenticity, trusted tenant/workflow mappings and idempotency. No raw recordings or customer transcripts by default. Derive production analytics and client-visible call records from provider-verified production sessions and their authorized records. Exclude browser-observed and synthetic data. Track prospect pipeline status separately from client status. Conversion does not activate live services.

## Development workflow

1. Inspect existing repository, instructions, dependency manifests and tests. Make the smallest coherent change for the assigned task.
2. Use typed interfaces, input validation, accessible mobile layouts and explicit loading/error/empty states. Avoid unnecessary dependencies and placeholder buttons.
3. Run relevant tests, lint, typecheck and build as available. Add regression tests for security-sensitive changes. Do not claim tests passed if not run.
4. Report changed files, actual test results, remaining blockers and the next required action. Record material architecture changes in `DECISION_LOG.md` and reconcile `PROJECT_CONTEXT.md`.
5. Leave changes for review. Do not push directly to `main`, publish, or enable live services automatically. Use a reviewed pull request when requested and supported.

Phase 10 uses Voice CI for every PR and main push. Keep applied SQL byte-for-byte immutable. Add migrations with increasing versions and rehearse the previous app against the upgraded schema. Keep release credentials off GitHub Actions. Follow [controlled releases](RELEASE.md) for owner authorization, rollback and failure handling.
