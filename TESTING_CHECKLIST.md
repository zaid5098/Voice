# Demo QA checklist

Use fictional Clearview Auto Detailing data on a private loopback Supabase stack in Codespaces. Keep every forwarded port **Private** and keep live voice disabled.

| Status | Evidence or requirement |
| --- | --- |
| Manually verified on the prior QA build | Business profile, workflow creation and publishing, revision synchronization, personalized demo rendering and mock widget simulation. |
| Manually verified on the prior QA build | One concurrent reservation, two sessions per link, automatic and manual settlement, unused reservation release, and the INR 500 mock ceiling. |
| Manually verified after migration 010 | Idle stop, stopped state after reload, resume and recovery persistence. A revoked public URL displayed **Demo unavailable** after refresh. |
| Automatically verified on disposable Supabase and Chromium | Stable create-button coordinates during mobile request and retry, one submission from rapid taps, retained retry ID, concurrent same-ID requests and replay protection, separate intentional links, and immutable snapshots. |
| Automatically verified on disposable Supabase and Chromium | Mobile reservation and cancel/confirm revocation, anonymous access to valid demos, rejection of expired, revoked, suspended and invalid links, protected admin routes, tenant isolation, active stop, reload and recovery. Browser checks covered 320–1440 px. |
| Automatically verified through PostgREST | Per-link capacity, the INR 500 ceiling, uncertain reservations, trusted settlement and unauthorized RPC denials. |
| Automatically verified on incremental upgrade | Migration 011 applied after the original ten. The prior frontend passed its browser suite, existing tenant and account checks passed, and the intentionally revoked QA RPC grant stayed revoked. |
| Pending manual acceptance for migration 011 | Rapid taps on the owner's mobile device, perceived movement and focus, retry after a failed request, separate intentional links, destructive confirmation, and recovery after an active stop. |
| Unresolved observation | Earlier unexpected revocation was not reproduced in controlled manual QA. Capture the action, visible state and time if it recurs. Omit share URLs and credentials from reports. |
| Production-blocking | Provider eligibility, legal and privacy review, verified provider-side duration, quota, expiry, concurrency, revocation, spending and reconciliation controls, and separate release authorization. Mock evidence covers local enforcement. See the decision log. |

## Manual acceptance

1. After separate approval for the private QA stack, review the migration list, apply migration 011 locally, and sign in with the existing QA administrator account.
2. On a narrow viewport, select a published fictional agent and tap **Create seven-day link** rapidly. Check that the button holds its position, creation feedback appears nearby, and the list grows by one. Copy the link before leaving. Use **Prepare another link** and create a second link deliberately.
3. Open a share URL in a separate browser context without signing in. Confirm the approved snapshot is visible. Check that changing profile facts does not update an existing snapshot.
4. Reserve a mock session. Verify that the revocation prompt stays closed. Open **Revoke**, then choose **Keep link** and verify public access still works. Open the prompt again and choose **Confirm revocation**. Refresh the visitor page and verify **Demo unavailable**.
5. Use a new eligible link to reserve a mock session, then select **Emergency stop** while it is active. Confirm the slot clears, elapsed usage is settled, and the unused reservation is released. Reload, resume and verify that a permitted start works. Check that an exhausted link or insufficient mock balance gives feedback near Reserve.
6. Verify an ordinary account cannot access administrator actions and that the separate visitor can still open a valid demo. Use disposable automation for budget exhaustion and uncertain-session accounting so those tests do not consume the ongoing QA ledger.

## Restart the existing private QA stack

Use the same Codespace, checkout directory, Docker daemon and `project_id` as the existing QA stack. Keep the existing private environment file or secrets binding and the current database password. In a private terminal, install the repository-pinned CLI and check its version.

```sh
npm ci --prefix scripts/toolchain
CLI="$PWD/scripts/toolchain/node_modules/.bin/supabase"
"$CLI" --version
ss -ltnp
docker ps --format 'table {{.Names}}\t{{.Ports}}'
```

The pinned CLI is **3.5.0**. Compare listeners with the ports in `supabase/config.toml` and your existing Vite and mock Edge commands. The repository defaults include 54320–54322, 5173 and 8212. Supabase may use additional service ports. If a port belongs to another process or project, identify its owner and resolve the conflict before starting. Leave unrelated services running. If the QA stack is already healthy, keep it running and restart only your own Vite and mock Edge processes as needed.

For a full restart of that same QA project, stop its Vite and mock Edge processes with Ctrl+C in their own terminals. Use the normal CLI stop so the local data volume is preserved. Then start the same project with the same environment.

```sh
"$CLI" stop
"$CLI" start
"$CLI" status
"$CLI" migration list --local
```

Inspect status in the private terminal only because it can display connection credentials. Confirm loopback addresses, the expected QA project and migration history. Authenticate with the existing QA password and verify the fictional profile is still present. Avoid `db reset`, `stop --no-backup`, volume removal, project-ID changes and password rotation during restart. If the expected data or password is unavailable, stop and identify the original project and private configuration.

Restart the existing mock Edge command with its existing private configuration and `DOGRAH_MANAGEMENT_MODE=mock`, then restart Vite with `npm run dev -- --strictPort` and the existing private interface settings. Keep the same private Codespaces forwards. For an approved local migration, first verify the QA target and then use `"$CLI" migration up --local`. Avoid linking a hosted project for this procedure.

## Phase 12 acceptance

| Status | Evidence |
| --- | --- |
| Passed locally | 56 Vitest tests, including mocked Cloud contract reads, draft versus published verification, stale account and model rejection, duplicate mapping and replay rejection, authenticated webhook and usage reconciliation during a usage outage, tenant isolation and headless failure handling. |
| Passed locally | Lint, TypeScript, Deno Edge typechecking, Vite builds with and without fictional Supabase settings, seven owner-release unit tests, and the production dependency audit. |
| Passed on standalone PostgreSQL 17.12 | Fresh application of all 12 migrations and incremental migration 012 over the original 11. Preserved the prior restricted QA grant, checked attach denial, replayed an existing verified call, verified tenant RLS, raced two verified ingestions and raced two mock reservations for the shared project slot. |
| Passed in local Chromium | At 320 and 1440 px, the credential-free preview reported live disabled and the fictional text simulation started with no external requests. |
| Blocked in Cloud | Full disposable Supabase/Auth/PostgREST/Chromium suite. The registry returned HTTP 403, and the PostgreSQL fallback image failed to unpack because the Docker daemon ran out of storage. |
| Pending private provider verification | Credential permissions, actual balance behavior and platform/model cost, short-lived single-use voice authorization, provider-side 120-second enforcement, issued-session revocation, active-call termination and delivery coverage on early hangups. Follow the [private acceptance runbook](PRIVATE_DOGRAH_LIVE_TEST.md) after separate owner authorization. |
