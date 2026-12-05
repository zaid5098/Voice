# Voice Agency release checklist

## One-time owner setup

- [ ] In GitHub → Settings → Actions → General, allow the pinned checkout, setup-node, setup-deno and upload-artifact actions. Choose **Read repository contents and packages permissions** and disable Actions approval of pull requests. Restrict the default branch to reviewed PRs with the **readiness** check required and up-to-date branches. Check that a second eligible reviewer can review workflow or migration changes. Inspect each Actions diff before running a first-time contributor workflow.
- [ ] Keep production secrets out of repository, organization and environment secrets accessible to this workflow. CI uses standard GitHub-hosted Linux runners. Under **Secrets and variables → Actions → Variables**, the two optional *public* main-build settings are `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_PUBLISHABLE_KEY` (an `sb_publishable_` key). Blank settings permit CI but block authenticated release. Set the nonsecret variable `PUBLISHED_COMMIT` to the full SHA that the published frontend was built from. Check remaining Actions/artifact allowances and leave paid usage disabled.
- [ ] Confirm current Netlify plan, remaining deploy/traffic allocation, eligible account holder and zero paid overage in the team billing dashboard. Leave builds stopped, automatic publishing and previews disabled. Check access to the existing site and its prior published deploy. A locked site that refuses the requested publish blocks release. Do not change those settings to make the script pass.
- [ ] Confirm Supabase project ref, direct TLS connection, certificate authority, PostgreSQL version and backup permissions. Use a dedicated release identity with access to dump the four schemas and execute the *reviewed* DDL. Check ownership requirements for each migration. Keep hosted functions undeployed, QA usage revoked and provider credentials absent.
- [ ] Designate **one** eligible owner workstation on encrypted storage, one private state directory and one operator. Other machines or dashboard users cannot share its file lock. Coordinate a write freeze and restrict deploy/DDL authority to that operator for the release window.
- [ ] On that workstation install Linux, Python 3.11+, Git, gh and PostgreSQL client tools matching the server major version. Run `npm ci --prefix scripts/toolchain` in the reviewed checkout and add `$PWD/scripts/toolchain/node_modules/.bin` to PATH. Authenticate gh for read access to the repository and Actions artifacts.
- [ ] Copy [target.example.json](scripts/release/target.example.json) outside Git and set file mode 0600. Fill the environment, canonical project ref, role, Netlify site UUID and HTTPS netlify.app origin. Record the *actually published* deploy ID and corresponding full Git SHA from the last trusted release record. Verify the SHA independently for the initial manual deployment. Set `public_key_sha256` to the SHA-256 of the public key bytes without a newline. Use one absolute private state directory (0700). Leave `authorized_commit` empty.
- [ ] For a separately approved release only, provision owner-local `PGPASSFILE` (0600, exact direct host/port/database/user), `PGSSLROOTCERT` and `NETLIFY_AUTH_TOKEN`. Limit token access to the target team/site where the provider supports it and rotate it after use. Use a clean shell with no unrelated PostgreSQL, Netlify or Supabase credentials or connection overrides. Use a different target file and credentials for each environment. No hosted staging project is required.

GitHub Free private repositories cannot enforce required environment reviewers. The repository was public at implementation time. This design requires owner approval independent of repository visibility. Supabase documents two active free projects per eligible owner/admin, 500 MB per database and 50,000 monthly active users. Actual account allowances, Netlify legacy/credit plan and account permissions need owner verification. No new integration, subscription or hosted runner pool is required. [GitHub environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) · [Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions) · [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Netlify pricing](https://www.netlify.com/pricing/)

## Review and fictional staging

PRs and main pushes check appended migrations, incoming commits for leaked secrets, lint, types, tests, both Deno handlers and a production build. Two independent disposable jobs exercise Auth, anonymous access, administrator and client flows, tenant isolation and mock workflows. The incremental job installs the previous revision, revokes the QA privilege, creates accounts, profiles and memberships, applies candidate SQL, checks those sessions and runs the old app on that database. The clean job exercises the full mock lifecycle. Only loopback services receive fictional data. Do not copy hosted data into CI.

Inspect the migration summary and readiness job on the commit. Pending counts in CI compare with the Git baseline. Owner `plan` reads actual migration history. The upgrade job and artifact use PUBLISHED_COMMIT when configured, so several main pushes can accumulate safely before release. Without it they use the PR base or previous main head. The release tool requires that the tested baseline match the published revision.

To reproduce either test on a disposable Linux machine, install the locked CLI, Node 24.22.3, Deno 2.9.6, Docker and the root lockfile dependencies. Install Chromium with `npx --no-install playwright-core install --with-deps chromium`. Run `scripts/disposable-ci.sh fresh origin/main` or `scripts/disposable-ci.sh upgrade FULL_PREVIOUS_SHA`. The local ports in supabase/config.toml and ports 5173/8212 must be free. Each run uses its own project ID.

## Release window

Use a clean checkout at the exact reviewed main SHA. Set shell variables `TARGET` (absolute private target file), `SHA` (full candidate SHA) and `RUN` (successful main push Actions run ID). The checkout contains no release credentials.

1. Inspect all CI jobs and migrations. Require expand/contract compatibility with the published app and explicit SQL review. Confirm the write freeze, current quotas, deploy identity and account authorization.
2. Run the read-only plan, then capture a private logical backup. These commands use direct TLS to the configured database.

   ```sh
   python3 scripts/release/owner.py plan "$TARGET" "$SHA"
   python3 scripts/release/owner.py backup "$TARGET" "$SHA"
   python3 scripts/release/owner.py verify-backup "$TARGET" "$SHA"
   ```

3. Keep an encrypted offline copy of the backup and checksum. The dump covers public, auth, app_private and supabase_migrations. Role definitions, platform configuration, Storage objects and provider secrets need separate owner recovery records if used. Integrity checks read all archive data and check required tables. Before approving DDL, rehearse recovery into a new isolated compatible database and compare schema, grants, counts and memberships. Production data stays in an owner-approved private environment. Never load it into GitHub CI.
4. After separate approval, enter this SHA in the private file's `authorized_commit` field and run the command below. Type the displayed environment, project and SHA confirmation. The command takes a fresh verified snapshot, checks the official push artifact and target, applies only pending migrations, verifies exact history, table RLS and the revoked privilege, then submits the same checked ZIP to the specified Netlify site. It records the prior deploy and checks the published ID, login HTML hash and security header.

   ```sh
   python3 scripts/release/owner.py release "$TARGET" "$SHA" --run-id "$RUN"
   python3 scripts/release/owner.py health "$TARGET" "$SHA"
   ```

5. Confirm administrator sign-in and one authorized client empty state with the owner. Update PUBLISHED_COMMIT to the verified published SHA. Clear `authorized_commit` immediately, end the freeze and retain the release receipt privately. The static health probe reads only /login and no customer data.

## Failure and recovery

- A failed CI check blocks release. Report only job name, commit, run ID, failing assertion and sanitized error class. Never attach database dumps, customer data, environment exports, headers, login links or browser storage. If a credential was committed, revoke it and review history separately.
- Divergent migration history, a missing/corrupt backup, failed SQL check, wrong artifact/configuration, expired artifact or baseline mismatch stops publication. Inspect receipts and provider history before retrying, particularly after a network timeout. Stop other operators. Never use automated migration repair or database restore to unblock release.
- For a frontend regression, verify that the recorded prior app still supports the current schema. Reauthorize that exact release SHA, then run `python3 scripts/release/owner.py rollback "$TARGET" "$SHA"`. It checks the current and previous deploy IDs, requests restoration of that frontend and verifies publication. Update PUBLISHED_COMMIT to the restored revision, clear authorization and repeat the sign-in smoke test.
- For a database regression, keep the old compatible frontend available, contain writes and prepare a reviewed forward migration. If data recovery is necessary, recover first into a separate private database, reconcile writes since backup and obtain separate owner approval for any cutover. No script restores a hosted database.
- If Netlify accepts an upload but leaves it unpublished, inspect the deploy receipt and site lock. Do not retry blindly, unlock automatic publishing, or infer success from a successful upload. [Netlify API](https://open-api.netlify.com/)

The upgrade job also rehearses the pinned CLI release commands on a throwaway migration after testing the real candidate. It verifies that dry-run leaves history unchanged and that approved application appends exactly one test version. The generated file exists only inside the temporary project. Without public build settings CI uses a fictional loopback target so the production build still compiles the authenticated portal. The owner tool rejects that artifact.

A fictional recovery rehearsal preserved archive ownership in a separate disposable Supabase database with the platform roles available, pgcrypto in the extensions schema and an empty destination for the archived public schema. A limited postgres role could not assume supabase_admin ownership. Check these prerequisites in the private recovery destination. The routine release identity does not need platform superuser access.
