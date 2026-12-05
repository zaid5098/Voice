#!/usr/bin/env bash
set -euo pipefail
mode=${1:?fresh or upgrade}
base=${2:?baseline commit}
[[ $mode == fresh || $mode == upgrade ]]
root=$PWD
stage=$(mktemp -d)
id="voice-ci-$(basename "$stage" | tr -cd 'a-zA-Z0-9' | tr '[:upper:]' '[:lower:]')"
cleanup() {
  (cd "$stage" && supabase stop --no-backup >/dev/null) || true
  rm -rf -- "$stage"
}
trap cleanup EXIT
if [[ $mode == upgrade ]]; then
  base=$(git rev-parse --verify --end-of-options "$base^{commit}")
  git merge-base --is-ancestor "$base" HEAD
  git archive "$base" | tar -x -C "$stage"
  (cd "$stage" && npm ci)
else
  cp -R supabase "$stage/"
fi
sed -i "1cproject_id = \"$id\"" "$stage/supabase/config.toml"
cd "$stage"
supabase start --ignore-health-check -x studio,imgproxy,edge-runtime,storage-api,realtime,logflare,vector,supavisor,postgres-meta >/dev/null
if [[ $mode == upgrade ]]; then
  docker exec "supabase_db_$id" psql -U postgres -v ON_ERROR_STOP=1 -c 'revoke execute on function public.admin_demo_usage(text,uuid,uuid) from authenticated'
  export VOICE_UPGRADE_MIGRATIONS="$root/supabase/migrations"
fi
node "$root/supabase/tests/local-auth.mjs"
if [[ $mode == upgrade ]]; then
  docker exec -i "supabase_db_$id" psql -U postgres -v ON_ERROR_STOP=1 < "$root/scripts/release/verify.sql"
  # Load the baseline Vite app, dependencies and mock handler from the baseline checkout.
  browser_suite="$stage/supabase/tests/browser-qa.mjs"
  # The initial pre-Phase-10 harness expected to be able to reserve QA calls.
  if ! grep -q VOICE_RESTRICTED_QA "$browser_suite"; then browser_suite="$root/supabase/tests/browser-qa.mjs"; fi
  VOICE_RESTRICTED_QA=1 node "$browser_suite"
  VOICE_QA_DB="supabase_db_$id" python3 "$root/scripts/rehearse-push.py"
else
  cd "$root"
  VOICE_SUPABASE_WORKDIR="$stage" npm run test:browser
fi
