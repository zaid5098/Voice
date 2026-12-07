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
export VOICE_QA_DB="supabase_db_$id"
# The Supabase image preloads safeupdate for PostgREST's authenticator.
safeupdate=$(docker exec "$VOICE_QA_DB" psql -U postgres -XAt -v ON_ERROR_STOP=1 -c \
  "SELECT EXISTS (SELECT FROM pg_db_role_setting, unnest(setconfig) AS setting
   WHERE setrole='authenticator'::regrole AND setdatabase=0
   AND setting ~ '^session_preload_libraries=([^,]+, ?)*safeupdate(,|$)')")
[[ $safeupdate == t ]]
if [[ $mode == upgrade ]]; then
  if [[ ! -f supabase/migrations/20261207001000_demo_emergency_stop.sql ]]; then
    node "$root/supabase/tests/demo-stop.mjs" baseline
  fi
  docker exec "supabase_db_$id" psql -U postgres -v ON_ERROR_STOP=1 -c 'revoke execute on function public.admin_demo_usage(text,uuid,uuid) from authenticated'
  export VOICE_UPGRADE_MIGRATIONS="$root/supabase/migrations"
fi
node "$root/supabase/tests/local-auth.mjs"
if [[ $mode == upgrade ]]; then
  # Run the current harness from the archived checkout so Vite and the mock
  # handler serve the published source. Match the UI contract to that checkout.
  demo_ui=legacy
  if git -C "$root" cat-file -e "$base:supabase/migrations/20261207001100_demo_qa_hardening.sql" 2>/dev/null; then
    demo_ui=hardened
  fi
  echo "Testing published frontend $base with the $demo_ui demo UI contract"
  VOICE_RESTRICTED_QA=1 VOICE_DEMO_UI="$demo_ui" node "$root/supabase/tests/browser-qa.mjs"
  VOICE_QA_DB="supabase_db_$id" python3 "$root/scripts/rehearse-push.py"
else
  cd "$root"
  VOICE_SUPABASE_WORKDIR="$stage" npm run test:browser
  cd "$stage"
  node "$root/supabase/tests/demo-stop.mjs"
fi
