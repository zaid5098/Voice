# Voice

Voice AI Agency is a local application foundation for a managed AI receptionist service. The frontend uses React, TypeScript and Tailwind CSS. Supabase provides Auth and tenant-scoped PostgreSQL storage. Dograh live voice remains disabled.

Start with [Project context](PROJECT_CONTEXT.md), [Decision log](DECISION_LOG.md) and [Codex build prompts](CODEX_BUILD_PROMPTS.md). Live activation is disabled pending provider eligibility, integration and spending-control verification. Simulations are for development and QA.

## Run the local preview

Use Node.js 22.22+ (22.x) or 24 LTS and npm.

```sh
npm ci
npm run dev
```

Open the local URL Vite prints. Start at `/admin`, or open `/login` for the local workspace entry. The overview links to the fictional business, demo catalog and client portal. From the demo catalog, open Clearview Auto Detailing and start the text simulation to try FAQs, pricing and a sample booking.

The development server uses in-memory fixtures. It requires no setup, keys or account. The simulation uses no microphone, network service or personal information. The local workspace entry bypasses authentication for fixture review. The portal shows an empty state for verified production activity.

With both Supabase settings empty, the production build serves an unavailable screen. Fictional fixtures are isolated from the database-backed workspace.

## Run the protected workspace locally

1. With Docker and the Supabase CLI available, run `supabase start` in this repository. A fresh local database applies the migrations on startup. For an existing local development database, review the migrations and run `supabase migration up --local`.
2. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` to the local API URL and `VITE_SUPABASE_PUBLISHABLE_KEY` to its publishable or anon key. Keep secret and service-role keys server-side.
3. Create a confirmed test user in local Studio's Authentication panel. In its SQL editor, grant the intended agency administrator with `insert into public.agency_roles(user_id, role) values ('<verified-auth-uuid>', 'admin');`. For a client account, add its verified UUID to `business_members` as an owner or viewer of the intended pilot, active or paused business.
4. Restart `npm run dev` and sign in at `/login`. Administrators create, review and retire profile revisions under `/admin`. Members access `/portal`. Live voice stays disabled for both roles.

Profile writes go through authenticated database functions that check the admin role, lock the business and reject stale revisions. Retiring a profile preserves its history. Authorized provider mappings and widget configuration references are server-only. The development simulator's timer and database link limits do not enable paid calls.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run preview
```

The security tests apply the migrations to disposable PostgreSQL (PGlite) with Supabase-compatible roles and exercise RLS as anonymous and authenticated users. Use `npm run preview` to inspect the production build. The interactive QA fixture runs through `npm run dev`.

With a disposable local Supabase stack running, run `node supabase/tests/local-auth.mjs` to verify password sign-in, admin RPCs, member isolation through PostgREST, revocation and sign-out. It creates and removes its own local test users and businesses.

## Local workflow management

Apply local migrations and copy `supabase/functions/.env.example` to `supabase/functions/.env.local` and run `supabase functions serve agent-management --env-file supabase/functions/.env.local` with the local Auth workspace. Open a business with a reviewed profile. The workflow panel imports the receptionist template, saves draft edits, duplicates, publishes and refreshes mock workflows. Personality is a business default applied when creating or saving drafts. Existing published workflows retain their saved instructions.

The explicit local mock transport keeps simulated provider records in local PostgreSQL. Manual linking accepts an existing unclaimed provider workflow ID. In mock mode the record must belong to the selected business and environment. Keys and account references for any future authorized Cloud access belong exclusively in the function environment. The management handler accepts only the explicit local/private QA mock mode. Cloud reads, Cloud writes and live calls are gated. The provider adapter remains available for a separately approved integration.

An operation with an unknown outcome blocks further changes to that business. Inspect the server-only `workflow_operations` record and provider state before resolving it. Recover an unclaimed workflow through manual linking after verifying ownership and marking the reconciled operation failed. Never retry an uncertain create blindly.

## Personalized demo links

Apply the latest migration and sign in as an agency administrator. Publish a mock workflow for a reviewed demo profile, then open **Demos** to create a seven-day share link. Copy the URL when it appears. The public route resolves the approved snapshot and shows the current live-voice availability. Revoke links from the same page.

The admin development build includes a mock widget lifecycle test. Dograh's documented headless events report connection state. Listening and speaking are simulated in QA. Published Cloud workflows can be linked through the gated read-only admin path. Live voice and reusable widget attachment are disabled pending the release gates. [Dograh integration](DOGRAH_INTEGRATION.md#phase-12-cloud-contract-and-integration)

Apply the latest local migration to use the demo usage controls in **Demos**. In development, reserve a mock session on a mock workflow link. Use **Refresh usage** after the deadline, or end it early. **Emergency stop** blocks starts and settles active mocks. An uncertain reservation holds its slot until trusted reconciliation. Public links render the approved profile while live calls stay disabled.

## Client portal and production reporting

Apply the latest local migration. In a business profile, select **Convert to pilot** as an administrator. Use the local Auth and membership setup above to sign in as a client member. The portal offers calls, leads, read-only appointments and reports. Its date filters use UTC and record timestamps display the business timezone. Administrators can view estimated and reconciled production costs by currency from the business profile. Use the credential-free development portal for the fictional example.

The post-call receiver defaults to disabled. Its documented Dograh webhook contract uses a configured bearer credential and a JSON payload with `workflow_id` and `run_id`, rendered from `{{workflow_id}}` and `{{workflow_run_id}}`. It verifies completed browser runs against the documented runs listing for the mapped production workflow. A trusted replay of those two IDs can reconcile a missed delivery within the latest 300 runs. Live ingestion still requires authorized Cloud verification. Appointment details require an independently confirmed source record associated with a verified production call. Reviewed summaries and authorized leads come from their existing records.

## Phone and small-screen setup

1. On the computer, run the local fixture instructions above. For a phone on your own trusted Wi-Fi, start Vite with `npm run dev -- --host 0.0.0.0`.
2. On the phone, open the Network URL Vite prints. Tap **Demos**, then **Clearview Auto Detailing**. Use fictional inputs. Stop the server with Ctrl+C when finished.
3. For authenticated testing, use the computer's browser at a mobile viewport. A phone resolves a loopback Supabase address to the phone itself. The local Auth instructions assume the browser and Docker run on the same machine.

## Free-tier deployment preparation

The proposed targets are Netlify Free for static files and Supabase Free for Auth and PostgreSQL. The existing Netlify site uses owner-controlled publishing. Keep automatic builds and previews disabled. Follow the [CI and owner release checklist](RELEASE.md).

1. An eligible account owner must confirm commercial terms, current quotas, project pausing, data retention and a hard stop before charges. Keep the default subdomain and free plans. The ₹500 ceiling includes all providers, tax and currency conversion.
2. For a future approved environment, review and apply all SQL migrations in order to a fresh project. Disable public signup in hosted Auth, restrict site and redirect URLs to the approved HTTPS origin, create confirmed users and assign memberships as described above. Use separate projects for QA and production.
3. For production preparation, leave both Edge Functions undeployed, Dograh secrets unset and demo links unseeded. In the production database revoke the QA control with `REVOKE EXECUTE ON FUNCTION public.admin_demo_usage(text,uuid,uuid) FROM authenticated;`. Use the local function environment template only in private QA.
4. In the static host's build settings, set only the two public variables from the root `.env.example`. The checked-in `netlify.toml` selects Node 24, builds to `dist`, supports direct navigation to protected routes and disables microphone access. Keep automatic builds and deploy previews off until separately authorized.
5. Before admitting clients, sign in as two different test members in the intended environment and verify each can read only their business. Check an expired demo link, a signed-out portal deep link and an empty production report. Keep the previous static artifact for rollback. Review database changes separately before any rollback.

## Missed webhook recovery

Cloud ingestion is disabled. After a separately authorized integration, an operator with trusted provider records can resubmit the known workflow and run IDs through the authenticated receiver. A 204 means the verified run was recorded or already present. For a 425, wait for provider completion. For a 503, check provider availability, database health and possible source conflicts before retrying.

The receiver checks up to three pages of 100 runs in the current active mapping. There is no scheduled backfill, delivery-gap alert or durable retry queue. Unknown IDs, older runs, moved mappings and runs displaced during pagination can remain absent. A 404 leaves the report incomplete. Track unresolved IDs privately and reconcile against provider records. Keep conflicting browser records out of client reports. A bearer credential proves possession and can be replayed. Duplicate records are suppressed, but repeat verification requests still consume API capacity. Verify rotation, delivery retries, rate limits and recovery coverage before relying on reports for a pilot.

## Password recovery

The sign-in page links to **Forgot password**. For each approved frontend origin, add its exact `/reset-password` URL to **Authentication → URL Configuration → Redirect URLs** in that Supabase project. For local QA with the default Vite URL, use `http://localhost:5173/reset-password`. Use the exact deployed HTTPS origin when approving the hosted update.

Keep the reset email template's Supabase confirmation link (`{{ .ConfirmationURL }}`). Request a link, open it in the same browser profile and enter the new password twice. Recovery uses PKCE, so switching browsers or clearing site storage before opening the link requires a new request. This setup is independent of the existing administrator magic-link flow.


## Workspace product update

Migrations **008** and **009** add the administrator directory, client membership controls, archive and restore, dependency-checked permanent deletion, and demo preview and status. Apply them in order on a disposable local stack using `supabase migration up --local`. Any future hosted release requires separate approval and application of these migrations before serving the new frontend. The migrations leave the QA usage grant as configured.

Convert a business to pilot before assigning access. Create and confirm a separate client account in Supabase Auth, then assign it by exact email under **Client access**. Owners and viewers can read the selected business’s verified activity. The UI supports role changes and revocation. Archiving suspends client access and unexpired demo links while preserving the records. Restoring returns eligible links and memberships to their prior state. Permanent deletion is available for archived prospects with no dependent activity or memberships. It removes their profile revisions and retains the audit history and ID.

A reviewed profile and published demo workflow are required before preview and share-link creation. Copy each URL when it is created. Only its hash is stored. Archived or paused businesses can show suspended links. Expired and revoked links no longer resolve. Local mock links display fictional QA labeling and never make audio calls. Reports show authorized provider-verified data. The date filter uses UTC and the interface displays record times in the business timezone.

### Browser regression tests

With local Supabase running and all migrations applied, install Deno and a compatible Chromium browser, then run:

```sh
npm ci
VOICE_CHROMIUM=/path/to/chromium npm run test:browser
```

The runner starts Vite and the real mock Edge Function handler on loopback. It uses local Auth and PostgREST, inserts explicitly labeled fictional reporting records, and expects a disposable database. It retains synthetic records for inspection, so use a fresh local database for a clean run. Set `VOICE_QA_SCREENSHOTS` to an output directory to capture screenshots. `VOICE_SUPABASE_CLI` and `VOICE_DENO` can point to alternate local executable paths.
