# Dograh integration

Version 0.2 | 2026-12-03 | Design specification, not deployed

Read alongside the PRD, ARCHITECTURE.md, DATABASE_SCHEMA.md and VOICE_AGENT_PROMPTS.md.

## 1. Architecture

- React / TypeScript / Tailwind: agency admin, personalized demo page, client portal.
- Supabase: authentication, PostgreSQL, short server-side API requests, webhook receiver.
- Dograh Cloud: hosted workflow execution and audio transport; no separate VM initially.
- Dograh REST API or TypeScript SDK: workflow management.
- Dograh headless voice widget: actual browser conversations.
- Native speech-to-speech: preferred candidate; modular STT + LLM + TTS remains an alternative. No OpenAI Realtime dependency.
- Scripted browser adapter: local development and testing only, visibly labelled simulation.

```mermaid
flowchart TD
  Admin --> Backend[Managed backend]
  Backend --> DB[(Tenant database)]
  Backend --> API[Dograh management API]
  API --> Cloud[Dograh Cloud]
  Prospect[Personalized demo page] --> Widget[Headless voice widget]
  Widget <--> Cloud
  Cloud --> Model[Approved voice model]
  Cloud --> Webhook[Authenticated post-call receiver]
  Webhook --> DB
  DB --> Portal[Private client portal]
```

## 2. Provider and budget gates

Dograh advertises support for native Gemini Live audio in addition to modular providers. This is technical compatibility, not approval to activate a model. Gemini developer API terms require users to be 18 or older and restrict applications likely to be accessed by minors; do not activate this API for an ineligible user or application. Free quota is not a production entitlement and is unsuitable for personal or confidential customer data under Google's unpaid-service terms. Keep provider selection disabled until an eligible model and commercial/data-use terms are verified. Do not bypass provider restrictions. Eligible adults must handle commercial accounts and contracts where required.

Dograh Cloud published PAYG: $0.01 per platform minute, credit purchases starting at $5, ten concurrent calls. Model charges, generation/analysis charges if applicable, telephone charges, taxes and currency conversion are additional. No verified recurring free allowance. Do not top up or activate billing automatically. Target INR 0 development and INR 500 maximum initial total outlay (including all separate accounts). Verify actual INR checkout amount before any approved purchase.

For native audio: total browser cost = platform charge + audio/text inference + any additional analysis/tool charges. Do not add separate STT/TTS to a native audio call unless actually used. Compare with modular cost = platform + STT + LLM + TTS + other charges. Phone carrier costs are deferred. Measure real usage before quoting a client price.

## 3. Management API contract

Official SDK documentation identifies `https://api.dograh.com` as Cloud API origin (not the dashboard origin `app.dograh.com`). Prefer server-side REST fetch for the first integration; `@dograh/sdk` is optional. Confirm request schemas against the current OpenAPI reference. Store privileged credentials only in backend secrets. Do not expose the organization API key to client browsers or a database view.

Documented operations (verify against deployed API version before enabling):

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/v1/workflow/fetch` | List workflows |
| GET | `/api/v1/workflow/fetch/{id}` | Read workflow and stable UUID |
| POST | `/api/v1/workflow/create/definition` | Create from explicit workflow definition |
| POST | `/api/v1/workflow/{id}/duplicate` | Copy reusable template |
| PUT | `/api/v1/workflow/{id}` | Update draft |
| POST | `/api/v1/workflow/{id}/publish` | Validate and publish |
| GET | `/api/v1/workflow/{id}/runs/{runId}` | Retrieve completed run details |

Use documented `X-API-Key` authentication. Do not use outbound telephone-trigger endpoints for browser calls. Do not invent widget provisioning APIs.

Internal admin operations (our own backend, not Dograh routes): `create-agent`, `update-agent`, `publish-agent`, `attach-widget`, `publish-demo`, `revoke-demo`, `convert-prospect`, `ingest-voice-event`.

Require admin authorization, tenant validation, input allowlists and explicit mutation intent. Serialize mutations per agent, keep operation state and reconcile uncertain create results before retrying. Never automatically retry an ambiguous creation request. Report real provider errors and never show success before confirmation.

## 4. Agent lifecycle

1. Create or import one reusable fictional Clearview Auto Detailing template using the existing prompt file. Disable production tools, outbound calls and real bookings.
2. Duplicate template per business and environment. Apply reviewed business facts and approved conversation instructions to the draft.
3. Validate and publish only after review. Fetch the result and confirm the published configuration, including duration and tool restrictions; do not assume duplication preserves configuration.
4. Store local agent ID, business ID, environment, provider account reference, numeric workflow ID, stable workflow UUID and published revision.
5. Prepare the widget configuration separately. Initially support an administrator attaching a documented provider-generated embed configuration; automatic provisioning is a later gated capability.
6. Create an immutable demo snapshot and opaque share link. The link becomes live only after all usage/security gates pass.

Use existing `agents.provider_agent_ref` for a consistent canonical provider workflow ID; add a reviewed migration for separate UUID, published revision and restricted widget configuration metadata. Do not store privileged keys in `model_config`. Preserve composite foreign keys and tenant checks from DATABASE_SCHEMA.md. Do not modify the published voice workflow behind an existing demo snapshot; create a new revision and invalidate the old demo if facts change.

## 5. Browser integration

Dograh documents a headless widget that runs the live call and exposes `window.DograhWidget`. The host renders its own UI. Use only the official generated widget source; do not accept arbitrary scripts or executable markup from an admin form. Validate allowed HTTPS origins and widget URL structure against the current provider documentation.

Documented voice methods: `start()`, `end()`, `onStatusChange(cb)`, `onCallConnected(cb)`, `onCallDisconnected(cb)`, `onCallEnd(cb)`, `onError(cb)`. Wait for script initialization. Start only following an explicit user gesture. End on navigation/unmount; prevent duplicate starts; isolate agent switching and reset stale callbacks/context. Use a separate full-page navigation if the widget singleton cannot safely be reinitialized between agents.

Expose idle, connecting, connected, ended, failed states. Show microphone and AI/data-processing disclosures before a call. Do not promise live transcription, listening/speaking indicators or audio visualizer data unless the voice SDK actually exposes them. Retrieve authorized completed-call information through the backend instead.

Browser context and lifecycle events are untrusted. Use them for display only, not tenant identity, authorization, booking status or billing. Exclude browser-observed data from production analytics. Do not include secrets or personal data in widget context.

## 6. Demo budget protection — release blocker

Required limits: 120 seconds per call, two sessions per link, seven-day expiry and one concurrent demo call project-wide. The total initial project ceiling is ₹500, including all providers, minimum purchases, taxes and currency conversion. Live activation stays disabled until provider eligibility, integration and spending controls are verified and activation is explicitly authorized.

Current widget docs mention token usage limits and allowed domains. They do not establish for us that expiry, per-link quotas, revocation, concurrency or total monetary caps are enforceable. Verify all of these on the actual service before public publishing. Domain restriction and a JavaScript timer alone do not prevent direct token reuse or multiple simultaneous sessions.

- Enforce atomic reservation of maximum session cost and slot before paid calls. Include all providers, outstanding reservations and uncertain usage.
- Require a provider-enforced bounded authorization mechanism (or equivalent verified upstream token quota and duration controls). Expiry/revocation must block direct token reuse, not just hide the webpage.
- Verify provider termination, meter accuracy, exhaustion behavior and whether credits can go negative or trigger auto-recharge. Disable auto-recharge.
- If a static embed token cannot satisfy these requirements, keep live activation disabled. Use the labeled simulator in development and QA.

No real customer data, real calendar writes, contact capture, SMS, email or telephone actions in demos. Never switch silently to billable mode.

## 7. Prospect conversion and client reporting

Track prospect pipeline status and client status separately. An authorized conversion moves the prospect to converted and the client to pilot without activating live services. Reuse the approved profile; create a separate production workflow and separate credentials/tool permissions. Demo agent and its data remain separate. Production requires authorization, data-processing review, verified provider suitability, appropriate disclosures and fallback routing. Telephone and booking integrations are separate tasks, not part of first browser demo.

For completed runs, configure Dograh's post-call webhook with supported authentication. Map run identity to the trusted provider account and workflow mapping. Verify it server-side, deduplicate by event identity/run, reject mismatched tenant/environment, and reconcile missed events through the run API. Never trust a tenant ID sent in browser context. Store minimal metadata in existing `sessions`, `call_analyses`, `usage_events` and `webhook_events` tables. Treat recording/transcript URLs as sensitive; no public URLs or retention by default. Require appropriate disclosure and permission before collecting real customer information.

Portal metrics use provider-verified production sessions and their authorized related records. Exclude demo, synthetic and browser-observed activity. Booking metrics are deferred until verified booking records exist. AI summaries are not proof of bookings or revenue. Label synthetic examples and reconcile real bookings against source records.

## 8. Implementation order and acceptance

- Build provider-independent UI and backend with mock transport; no external calls in automated tests.
- Implement management adapter and mappings; test authorization, duplicate requests and failed publish.
- Implement headless adapter using fictional profiles; enable actual network integration only when eligible access and budget are approved.
- Verify two isolated agent configurations and route switching.
- Verify upstream limits, token revocation and direct reuse resistance before sharing demos.
- Verify post-call ingestion, duplicate webhook replay and client A/B access isolation.
- Keep live publishing and production activation disabled until all gates pass.

## 9. References and outstanding verification

Official references checked 2026-12-01:

- SDK and Cloud base URL: https://docs.dograh.com/sdks/introduction
- API index: https://docs.dograh.com/llms.txt
- Create definition: https://docs.dograh.com/api-reference/agents/create-from-definition
- Workflow management and run retrieval: https://www.dograh.com/hub/blogs/embed-voice-agent-saas-api
- Widget: https://docs.dograh.com/voice-agent/add-to-website
- Post-call webhook: https://docs.dograh.com/voice-agent/webhook
- Native audio support: https://www.dograh.com/
- Pricing: https://www.dograh.com/pricing
- Gemini eligibility and unpaid-service data rules: https://ai.google.dev/gemini-api/terms

Pending: actual API authentication and integration test; widget provisioning API; enforced token quota and expiry; call termination and hard spend cap; eligible native model and its real pricing; trial credit amount; webhook delivery for browser calls; data retention and commercial terms. No live calls, purchases, database migrations or provider tests performed for this document.

### Prompt 3 implementation evidence

The REST adapter uses Dograh's published create, duplicate, update, publish and fetch contracts. Create accepts a name and graph. Update writes the reviewed graph, duration and model configuration. Fetch supplies the stable UUID, version number and draft/published state. The publish response ID identifies the version, so the adapter re-reads the workflow by its original ID. Model selection uses `model_configuration_override.mode` (`realtime` or `pipeline`) and an optional model configuration UUID. Commercial eligibility, actual Cloud behavior and spending controls remain unverified. [Official OpenAPI](https://github.com/dograh-hq/dograh/blob/621eb54388f3f3c42ea68131758f2ab50499d37e/docs/api-reference/openapi.json) · [Workflow graph schema](https://github.com/dograh-hq/dograh/blob/621eb54388f3f3c42ea68131758f2ab50499d37e/docs/developer/workflow-schema.mdx)

### Prompt 5 enforcement evidence

- Dograh publishes a workflow duration setting and source-level runtime monitoring. The published embed implementation checks token expiry and active status, then atomically reserves quota per token before creating a run. Token deletion deactivates the embed. [Workflow configuration](https://github.com/dograh-hq/dograh/blob/621eb54388f3f3c42ea68131758f2ab50499d37e/api/schemas/workflow_configurations.py) · [Public embed](https://github.com/dograh-hq/dograh/blob/621eb54388f3f3c42ea68131758f2ab50499d37e/api/routes/public_embed.py) · [Token management](https://github.com/dograh-hq/dograh/blob/621eb54388f3f3c42ea68131758f2ab50499d37e/api/routes/workflow_embed.py)
- Cloud deployment and both voice architectures need runtime verification for the 120-second cutoff. Issued session revocation, cross-token concurrency, one-time authorization bound to an app reservation and a hard ceiling for all provider charges remain unverified. The public resolver returns profile details only. The application issues zero live widget tokens and performs zero live calls.
- The local mock ledger locks starts, revocation, emergency stop and reconciliation at project level. Active and uncertain sessions hold one shared slot. Confirmed settlement records duration and actual cost. A confirmed non-start releases its reservation and quota. Timeout in the mock follows the server clock. An uncertain provider outcome requires trusted reconciliation. Mock pricing is fictional.
