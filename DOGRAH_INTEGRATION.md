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
5. Keep widget authorization separate from workflow linking. Phase 12 retires reusable browser-script attachment until the provider can support the required session controls.
6. Create an immutable demo snapshot and opaque share link. The link becomes live only after all usage/security gates pass.

Use existing `agents.provider_agent_ref` for the canonical provider workflow ID, and the existing UUID and published revision fields for verification. Do not store privileged keys in `model_config`. Preserve composite foreign keys and tenant checks from DATABASE_SCHEMA.md. Do not modify the published voice workflow behind an existing demo snapshot; create a new revision and invalidate the old demo if facts change.

## 5. Browser integration

Dograh documents a headless widget that runs the live call and exposes `window.DograhWidget`. The host renders its own UI. Phase 12 uses the official callback interface for lifecycle handling in QA. Loading a provider script requires a future verified authorization contract.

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

## Phase 12 Cloud contract and integration

The 97-page owner-supplied Dograh Cloud OpenAPI 3.1 export identifies `https://api.dograh.com` as Production. The Cloud network returned HTTP 403 on the public JSON request. The export was checked against Dograh's published authentication, widget and webhook guides and the upstream OpenAPI and implementation at `6007eaf7bd395433a01b699c2e9035b336c27d28`. Relevant paths, parameters and schema fields agreed. The Cloud export also lists hosted workspace and invitation routes absent from the upstream OpenAPI. The production JSON and authenticated Cloud behavior remain unverified. [Cloud specification URL](https://api.dograh.com/api/v1/openapi.json) · [Upstream OpenAPI](https://github.com/dograh-hq/dograh/blob/6007eaf7bd395433a01b699c2e9035b336c27d28/docs/api-reference/openapi.json) · [Dograh API authentication](https://docs.dograh.com/api-reference/authentication)

The owner relayed a direct confirmation from Dograh.

> yes. You can use the signup credits with BYOK at 0.01/min. You should be able to point a coding agent at our openapi spec api.dograh.com/api/v1/openapi.json and try setting up short lived widget tokens. When credit balance is over, we would stop handling calls. There is no additional charges for webrtc/ transcript etc.

This is provider confirmation of the stated BYOK terms. The size and expiry of signup credit, billing granularity, zero-credit handling for ongoing calls, all-in model costs, and practical token lifetimes still require separate evidence. Independent model charges and terms apply. Development is capped at INR 0 and total initial outlay at INR 500.

### Authenticated endpoints

All paths below are relative to `/api/v1`. The Cloud export lists `X-API-Key` and `Authorization` as alternative header inputs on protected routes. For server integration use `X-API-Key`; its workspace scopes the request. Session authentication uses the signed-in user's selected workspace. Permissions below come from upstream source and require confirmation against the Cloud credential. Do not attempt authentication with provider credentials during development. [Authentication implementation](https://github.com/dograh-hq/dograh/blob/6007eaf7bd395433a01b699c2e9035b336c27d28/api/services/auth/depends.py)

| Cloud route | Request and response | Upstream permission |
| --- | --- | --- |
| `GET /organizations/current` | `WorkspaceProfileResponse.id` is the integer workspace ID used to verify the key's scope. | Authenticated workspace member |
| `GET /workflow/fetch` | Optional `status`; `WorkflowListResponse[]` includes workflow ID and optional UUID. | `workflows.read` |
| `GET /workflow/fetch/{workflow_id}` | `WorkflowResponse` includes numeric `id`, stable `workflow_uuid`, workflow `status`, definition, configuration and version fields. Its content prefers a draft. `current_definition_id` is a compatibility field. | `workflows.read` |
| `GET /workflow/{workflow_id}/versions` | Optional `limit` (1–100), `offset`, `version_number`, `status`. Use `status=published` and verify the returned definition ID, `version_number`, `status`, `workflow_json` and `workflow_configurations` as applicable. | `workflows.read` |
| `GET /model-connections/model-configurations/{configuration_uuid}` | Returns `uuid`, `revision`, `is_active` and the named `configuration` with `mode` and service entries containing `provider_connection_uuid`. | `settings.read` |
| `GET /model-connections/provider-connections` | Optional `include_archived`. Returns connection UUIDs, provider IDs, revision, active status, and configured credential field names. | `settings.read` |
| `POST /workflow/create/definition`, `POST /workflow/{workflow_id}/duplicate`, `PUT /workflow/{workflow_id}` | Create requires `name` and `workflow_definition`. Duplicate uses the path ID. Update takes `UpdateWorkflowRequest`. These return `WorkflowResponse`. The Cloud linking implementation uses reads only. | `workflows.write` |
| `POST /workflow/{workflow_id}/publish` | Optional `version_name` and `change_description`. The Cloud response is untyped in OpenAPI. Read the versions endpoint for confirmation. | `workflows.publish` |
| `POST /workflow/{workflow_id}/embed-token` | `EmbedTokenRequest` accepts nullable `allowed_domains`, `settings`, `usage_limit` and integer `expires_in_days` (default 30). One active token per workflow. `EmbedTokenResponse` includes `id`, `token`, `settings`, `allowed_domains`, `is_active`, `usage_count`, `usage_limit`, `expires_at`, `created_at`, `embed_script`. | `workflows.publish` |
| `GET /workflow/{workflow_id}/embed-token`, `DELETE /workflow/{workflow_id}/embed-token` | GET returns the active token response or null. DELETE deactivates the token and returns an object. Session revocation requires separate evidence. | `workflows.read` for GET, `workflows.publish` for DELETE |
| `GET /workflow/{workflow_id}/runs`, `GET /workflow/{workflow_id}/runs/{run_id}` | List accepts `page`, `limit` (1–100), `filters`, `sort_by`, `sort_order`; detail accepts the path run ID. `WorkflowRunResponseSchema` has run `id`, `workflow_id`, `definition_id`, `mode`, `created_at`, `is_completed`, `cost_info`, `usage_info`, `gathered_context`, `annotations`, and artifact references. Upstream run detail can create an artifact access token. The integration uses listing only. | `calls.read`; additional content permission governs sensitive fields |
| `GET /organizations/billing/credits` | Pagination and optional `entry_type`, `start_date`, `end_date`, `timezone`. `MPSBillingCreditsResponse` includes optional `remaining_credits`, `total_credits_used`, `total_quota` and ledger entries. Cloud and connected self-hosted account behavior differ. | `billing.read` |
| `GET /organizations/usage/current-period`, `GET /organizations/usage/daily-breakdown` | Period totals include duration, tokens and optional USD totals/rate. Daily breakdown accepts `days` and returns daily and aggregate minutes, token totals and cost when available. | `calls.read` |
| `GET /organizations/usage/runs`, `GET /organizations/usage/runs/report` | Run list is paginated with date, sort and filter inputs. Exact numeric filters `runId` and `workflowId` use `{ "attribute": "...", "type": "number", "value": { "value": 123 } }`. `WorkflowRunUsageResponse` has `id`, `workflow_id`, `created_at`, `call_duration_seconds`, `dograh_token_usage`, nullable `disposition` and `charge_usd`, and optional context and artifact references. The report accepts date and filter inputs. | `calls.read` for list, `calls.content.read` for report |
| `GET /organizations/concurrent-calls` | `organization_id` and `active_calls` are a point-in-time snapshot; they grant no capacity. | `calls.read` |

### Linking and approved revisions

`DOGRAH_MANAGEMENT_MODE=read-only-link` is an explicit server gate. The default is disabled. Private QA continues to use `mock`. Set `DOGRAH_ACCOUNT_REF` to the numeric Dograh workspace ID and bind the server API key separately. `DOGRAH_APPROVED_WORKFLOWS` is a server-only JSON array. For each reviewed workflow it records `business`, `profile` (the latest reviewed local revision ID), `environment`, `workflow`, `workflowUuid`, `version`, `definition`, `configuration`, `modelRevision`, `mode` and `connectionRevisions` (connection UUID to revision). The owner establishes the application environment and reviews prompts, tools and model credentials in Dograh. Workflow names and browser fields cannot establish those approvals.

Create and publish manually in Dograh. For native audio choose a reviewed, independently billed realtime connection; exclude OpenAI Realtime and Azure OpenAI Realtime. The supported read-only path requires an active named BYOK configuration and pinned connections with configured credentials, no service overrides or model fallback, and a published demo duration setting of at most 120 seconds. This validates saved configuration only. Confirm provider choice, actual routing, model eligibility and absence of demo side effects separately. A changed published revision, profile or model requires explicit review and a new mapping for a separately published workflow. Existing links keep their immutable facts. Prospect conversion still changes the business lifecycle without activating an agent.

### Public widget lifecycle and stop conditions

- `POST /public/embed/init` requires an embed `token` and accepts optional `context_variables`. It returns `session_token`, `workflow_run_id`, `config`, and widget type or chat data where applicable. `GET /public/embed/config/{token}` reads display configuration. `GET /public/embed/turn-credentials/{session_token}` uses the session token. These public contracts use widget or session credentials and origin validation.
- Official headless voice uses `window.DograhWidget.start()`, `end()`, `onStatusChange`, `onCallConnected`, `onCallDisconnected`, `onCallEnd` and `onError`. Upstream connects using `/api/v1/public/signaling/{session_token}` over WebSocket after initialization and microphone permission. Browser `end()` closes its connection and releases media. This lifecycle provides no verified administrative hangup. The documented `POST /public/embed/chat/{session_token}/end` applies to chat.
- Upstream POST updates/reactivates an existing embed token without rotating its value or resetting `usage_count`. Initialization checks active status and expiry separately from its atomic quota increment. Failed initialization after increment can consume quota. The source does not establish ordering between a concurrent revoke and initialization. The embed expiry is in whole days and upstream session expiry is one hour. Upstream voice signaling validates session expiry, workflow and origin and does not establish issued-session invalidation on token deactivation. Cloud rotation, counter reset, simultaneous starts, session reuse and invalidation still require explicit Cloud verification. [Widget guide](https://docs.dograh.com/voice-agent/add-to-website) · [Embed token implementation](https://github.com/dograh-hq/dograh/blob/6007eaf7bd395433a01b699c2e9035b336c27d28/api/routes/workflow_embed.py) · [Session initialization](https://github.com/dograh-hq/dograh/blob/6007eaf7bd395433a01b699c2e9035b336c27d28/api/routes/public_embed.py) · [Voice signaling](https://github.com/dograh-hq/dograh/blob/6007eaf7bd395433a01b699c2e9035b336c27d28/api/routes/webrtc_signaling.py)
- Phase 12 ships no public authorization or provider token issuance path. The legacy browser script loader and reusable-token attachment UI and grant were retired. The branded simulated voice lifecycle and profile-only share page remain available. Existing database controls enforce seven-day link expiry, two sessions, 120 seconds, one project slot, atomic mock budgeting, revocation and Emergency Stop in QA. Real Cloud workflows cannot use the mock reservation RPC.
- For a future release, require a server-verified active lease tied to the reviewed workflow and app reservation, with a single-use short-lived provider authorization, enforceable duration, revocation plus active-call termination, and a verified all-in cap. Recheck stop/revoke at issuance, keep uncertain starts reserved, and settle only from trusted provider records or confirmed non-start. Treat origin checks and client timers as supplemental. Keep public voice disabled until the Cloud and model safeguards and explicit release authorization are in place.

### Post-call verification and private analytics

Dograh's workflow webhook node supports a configured HTTPS POST and bearer credential. Configure a minimal identity template with `workflow_id` set to `{{workflow_id}}` and `run_id` set to `{{workflow_run_id}}`. The provider may append `call_disposition` automatically. The docs describe retries for timeouts, network errors, HTTP 408, 425, 429 and 5xx, up to five attempts. Authenticated callbacks are triggers for server-side verification. They carry no trusted tenant, duration, outcome or cost. The Call Events endpoint tests configuration for BigQuery diagnostics and is separate from webhook delivery. [Webhook developer reference](https://docs.dograh.com/developer/webhooks) · [Call events docs](https://docs.dograh.com/configurations/call-events)

`DOGRAH_POST_CALL_MODE=authorized-readonly` is a separate server gate. A production approval must specify `reportFrom` as the approved UTC start of reporting. The handler requires a configured high-entropy bearer secret and an active local production mapping. It re-verifies workspace, published definition and model, then matches run ID, workflow, definition, browser mode, completion and cutoff through the read-only runs listing. The lookup scans at most 300 recent runs for the mapped workflow. Alert or reconcile missed older runs manually after private verification. An exact usage query contributes the reported usage duration and `charge_usd` independently. If the usage request fails, the verified call is still recorded with its charge unknown and the webhook returns 503 for a later retry. A missing charge remains unknown and may be filled on a later trusted replay. Dograh's charge is the platform charge for that run. Independent model usage and credit balances are separate billing evidence.

The owner may set an optional `outcomes` mapping from reviewed raw Dograh disposition codes to `faq`, `no_action` or `failed`. The optional production `analysis` approval contains an opaque consent/retention `authorizationRef` UUID and permitted `intents`. It permits reading only the workflow-defined `agency_summary` and `agency_intent` gathered fields. The database keeps the summary unreviewed and audited until a separate authorized review. Report only on dedicated production workflows and keep private smoke tests on a distinct demo workflow. Upstream delivery coverage for early hangups, failure and disconnect remains untested on Cloud. The implementation imports no lead contact data, base transcripts, recordings, raw payloads, public URLs or access tokens. Lead capture needs a verified, separately authorized consent and field contract. Appointments require independent booking evidence.
