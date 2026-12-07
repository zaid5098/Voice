# Voice Agency release checklist

## Android Chrome and Codespaces

1. Open [PR #4](https://github.com/zaid5098/Voice/pull/4), tap **Checks**, and review **Voice CI → readiness** and **Files changed**. If GitHub hides tabs or Settings, use Chrome **⋮ → Desktop site**. An independent review is preferred when a second maintainer is available.
2. On the repository page choose **Code → Codespaces**. Open your existing Codespace or start one within your included quota. In the VS Code web editor use **☰ → Terminal → New Terminal**. Keep forwarded ports **Private** and use fictional records. Stop the Codespace when finished. [Codespaces in the browser](https://docs.github.com/en/codespaces/developing-in-a-codespace/using-github-codespaces-in-your-browser)
3. Use the existing Codespace setup and run the checks below. Use Node 24.22.3. GitHub CI supplies Docker, Chromium and Deno for the full browser and upgrade suite, so you can usually skip installing those in Codespaces.

   ```sh
   npm ci
   npm run lint
   npm run typecheck
   npm test
   npm run build
   python3 -m unittest discover -s scripts/release
   ```

Codespaces is for development, review and fictional QA. Production uses an eligible owner's existing Linux computer with encrypted storage, or a private connection from Android to that computer over an already configured owner-managed SSH service. The account owner controls the workstation and verifies its SSH host key before entering credentials. The release tool blocks normal Codespaces and GitHub Actions execution. Keep production secrets, backups and journals off Codespaces, GitHub, shared Android storage and synced folders. Without an owner-controlled encrypted machine, production release is blocked.

## One-time repository settings

The repository is **public** and had only the owner as a collaborator and no active protection on `main` at review time. Public repositories can use protected branches on GitHub Free. GitHub does not count self-approval, and private repositories on Free lack required environment reviewers. CI and owner authorization remain separate. [Branch protection](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) · [Deployment environments](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)

- [ ] In **Settings → Branches → Add branch protection rule**, enter `main`. Enable **Require a pull request before merging**, leave **Require approvals** unchecked while there is one maintainer, and enable **Require status checks to pass before merging → readiness** and **Require branches to be up to date before merging**. Enable **Do not allow bypassing the above settings**, leave force pushes and deletions off, and save. If a second maintainer with write access joins, require one approval.
- [ ] In **Settings → Actions → General**, allow the four pinned actions in the workflow. Set **Read repository contents and packages permissions** and leave **Allow GitHub Actions to create and approve pull requests** off. Inspect first-time contributor workflow changes before approving their runs.
- [ ] Under **Settings → Secrets and variables → Actions → Variables**, set `PUBLISHED_COMMIT` to the verified full Git SHA of the currently published frontend. Add `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_PUBLISHABLE_KEY` only when the owner prepares an authenticated release artifact. Use the public project origin and its `sb_publishable_` key. Never register a private key, database password or Netlify token here.
- [ ] Confirm included quotas, eligible account ownership and zero paid overage before a release. Supabase documents two active free projects per eligible owner/admin, 500 MB per database and 50,000 monthly active users. Check the Netlify dashboard for the actual legacy or credit-based plan and remaining deploy/traffic allowance. Local QA needs no additional hosted project. [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Netlify pricing](https://www.netlify.com/pricing/)

## One-time owner workstation setup

1. Install Git, gh, Node 24.22.3, Python 3.11+ and PostgreSQL client tools matching the server major version. In the reviewed checkout, run `npm ci --prefix scripts/toolchain` and add `$PWD/scripts/toolchain/node_modules/.bin` to `PATH`. Authenticate gh for repository and Actions artifact reads.
2. On the encrypted machine create a 0700 private release directory outside Git. Set the copied [target.example.json](scripts/release/target.example.json) to 0600. Fill the project ref, database role, site UUID, HTTPS `netlify.app` origin, verified prior deploy ID and its source SHA. Set `public_key_sha256` to the SHA-256 of the public key bytes without a newline. Set `private_state_directory` to the absolute encrypted release directory. Leave `authorized_commit` empty until release.
3. In **Supabase → Connect → Session pooler**, copy the hostname exactly into `database_host`. Use `database_connection: "session"` and set `database_role` to the role before the dot in the displayed username. The tool derives `ROLE.PROJECT_REF`, fixes port **5432** and requires the `postgres` database. Direct connections can instead use `"direct"` and `db.PROJECT_REF.supabase.co`. Download the trusted CA from **Supabase → Project Settings → Database → SSL Configuration** and point `PGSSLROOTCERT` at the owner-maintained CA bundle. The script verifies chain and hostname with `verify-full`. [Supabase connection modes](https://supabase.com/docs/guides/database/connecting-to-postgres) · [TLS verification](https://supabase.com/docs/guides/platform/ssl-enforcement)
4. On the release machine set `PGPASSFILE` to an owner-owned regular 0600 file with one exact `HOST:5432:postgres:ROLE.PROJECT_REF:PASSWORD` entry for session pooling. Use just `ROLE` for direct mode. Edit the file privately with `umask 077`. In the password, escape backslashes and colons per libpq. The database identity needs reviewed DDL privileges, read access for the four backup schemas, and permission to run the verification under `authenticated`. Set `NETLIFY_AUTH_TOKEN` privately for the release session only, with the least site access available. Never paste values in shell command arguments, Chrome developer tools or chat. [PostgreSQL password file](https://www.postgresql.org/docs/current/libpq-pgpass.html)
5. In **Netlify → Project → Deploys**, confirm **auto publishing is stopped** and the currently published deploy shows as **locked**. Record its deploy ID and source SHA independently. Keep automatic builds and PR previews disabled. The lock protects the current frontend during upload. The API can explicitly publish and lock the verified candidate without unlocking the site first. [Netlify lock API](https://open-api.netlify.com/#tag/deploy/operation/lockDeploy)

Use one designated operator and one release directory on that machine. The lock coordinates sessions on that machine. Encryption at rest comes from the owner's encrypted volume, including temporary files and offline copies. A 0600 file or a checksum alone provides no encryption. Verify the encrypted mount before starting and keep recovery keys separate.

## Each separately authorized release

1. Read **Voice CI → readiness** for the exact new main SHA. Confirm the deployed baseline in `PUBLISHED_COMMIT` and the target file. Verify the backup recovery prerequisites on a private disposable database for any migration that needs them. Arrange a write freeze, including manual edits and background writers. Set `authorized_commit` in the private target file to the reviewed SHA.
2. From a clean checkout at that SHA, with the three owner-local credential settings loaded, run one command and type the displayed target and commit. It finds successful main CI automatically. `--run-id` can select a specific successful run. An optional `plan` in place of `release` runs preflight and database dry-run without publishing.

   ```sh
   python3 scripts/release/owner.py release "$TARGET" "$(git rev-parse HEAD)"
   ```

3. Check administrator sign-in and one authorized client view. Update `PUBLISHED_COMMIT` and the target file's prior deploy ID and SHA to the verified published revision. Clear `authorized_commit`, unload the token, and end the freeze.

The release verifies the locked site, commit-specific build and migration history. It captures and decodes a fresh backup before applying pending SQL. It compares a database-generated fingerprint of existing businesses, reviewed profile revisions and fields, memberships, administrator roles and Auth account fields. It also tests role enforcement and tenant visibility under existing member and admin identities without issuing login tokens. After verification, it uploads to the locked site, confirms the previous frontend is still published, and explicitly publishes and locks the candidate. It verifies the deploy ID and checks the public login HTML and security header.

## Interruptions and recovery

- Run `python3 scripts/release/owner.py status "$TARGET" "$SHA"` with the owner Netlify credential to see the journal phase, live deploy ID and candidate ID or upload title. The tool prevents a blind retry for the same candidate. Keep the freeze until you know whether the migration or publication succeeded.
- **database**. Inspect actual migration history and compare it with the verified backup and recorded baseline. Keep the old compatible frontend. Use a reviewed forward migration to correct a database regression.
- **uploading / processing**. Look for the exact journal title or candidate ID in **Netlify → Deploys**. A network timeout can follow a successful upload. Keep the previous deploy locked. Leave an uncertain candidate unpublished and reconcile the upload and database state before approving a new attempt.
- **publishing / rolling-back**. Compare the actual published ID with the journal before repeating an action. If the candidate is the locked live frontend, run `python3 scripts/release/owner.py health "$TARGET" "$SHA"` and the sign-in checks. Use the sign-in checks on a restored prior frontend. If the candidate is live and needs reverting, authorize that same release SHA and run `python3 scripts/release/owner.py rollback "$TARGET" "$SHA"`. This explicitly publishes and locks the recorded prior frontend. Check schema compatibility first. After rollback update `PUBLISHED_COMMIT` and the target file to the restored deploy ID and its source SHA.
- A verified backup covers `public`, `auth`, `app_private` and `supabase_migrations`. The fictional restore required platform roles, ownership privileges, pgcrypto in the extensions schema and a separate destination with no conflicting public schema. Keep an encrypted offline copy of the dump and checksum. Restore only into a private recovery database. Compare grants, records and memberships there and reconcile subsequent writes before any separately approved cutover.
- Keep customer data, archives, output headers and credentials out of GitHub logs and attachments. Record only the commit, check name, deploy ID and sanitized error when reporting failures.

## Full disposable rehearsal

Install the locked CLI, Docker, Deno 2.9.6 and Chromium with `npx --no-install playwright-core install --with-deps chromium`. Run `scripts/disposable-ci.sh fresh origin/main` and then `scripts/disposable-ci.sh upgrade FULL_PREVIOUS_SHA`. The upgrade runner preserves fictional fixtures, reproduces the revoked QA permission and tests the baseline frontend with the candidate migrations. It also checks that a throwaway CLI dry-run leaves history unchanged and that an explicit local apply appends exactly one fictional migration. Keep hosted Edge Functions undeployed and live provider access disabled.

## Retest Emergency Stop in isolated QA

1. Check out the repair in the existing private Codespace. Run `supabase status` and confirm the API and database belong to the loopback Supabase QA stack with fictional Clearview Auto Detailing data. Keep forwarded ports private and keep live voice disabled.
2. From that checkout, run `supabase migration list --local`, confirm the nine existing migrations are recorded and migration `20261207001000` is pending, then run `supabase migration up --local`. The repair preserves the stack's existing QA RPC permission. Use the QA administrator account on a stack where that permission is already enabled.
3. In **Admin → Demos**, select **Emergency stop** with no session running. Reload and confirm **Emergency stop active** and that mock reservations are disabled. Select **Resume mocks**, reserve a session on an eligible fictional demo link, then stop it before its deadline. Confirm the active slot and reserved amount clear, elapsed mock usage is charged, and starts remain blocked after reload.
4. Resume mocks and reserve again on an eligible link. The two-session allowance and project budget still include earlier settled sessions. Use the disposable regression suite for the uncertain-session reconciliation and revoked-permission cases.

For the consolidated demo repair, use the [private Codespaces restart and acceptance checklist](TESTING_CHECKLIST.md). Migration 011 is forward-only. Apply it before serving the updated administrator UI. The prior one-argument create RPC still works for the earlier frontend during a database-first rollout.
