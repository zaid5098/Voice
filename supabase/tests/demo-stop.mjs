// Run only in a disposable Supabase project created by disposable-ci.sh.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import console from 'node:console'
import process from 'node:process'
import { URL } from 'node:url'
import { createClient } from '@supabase/supabase-js'

const db = process.env.VOICE_QA_DB
assert.match(db ?? '', /^supabase_db_voice-ci-[a-z0-9]+$/)
const config = JSON.parse(execFileSync('supabase', ['status', '-o', 'json'], { encoding: 'utf8' }))
const url = new URL(config.API_URL)
assert(['localhost', '127.0.0.1'].includes(url.hostname))
const auth = { persistSession: false, autoRefreshToken: false }
const client = () => createClient(url.href, config.PUBLISHABLE_KEY || config.ANON_KEY, { auth })
const service = createClient(url.href, config.SECRET_KEY || config.SERVICE_ROLE_KEY, { auth })

async function ok(request) {
  const { data, error } = await request
  if (error) throw new Error(error.message)
  return data
}

async function account() {
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  const { user } = await ok(service.auth.admin.createUser({ email, password, email_confirm: true }))
  async function signIn() {
    const connection = client()
    await ok(connection.auth.signInWithPassword({ email, password }))
    return connection
  }
  return { id: user.id, session: await signIn(), signIn }
}

const admin = await account()
await ok(service.from('agency_roles').insert({ user_id: admin.id, role: 'admin' }))
const rpc = (connection, action, link = null, request_id = null) =>
  connection.rpc('admin_demo_usage', { action, link, request_id })
const usage = (...args) => ok(rpc(admin.session, ...args))
const reconcile = (connection, target, outcome, paise = null, seconds = null) =>
  connection.rpc('reconcile_demo_usage', { target, outcome, paise, seconds })

if (process.argv[2] === 'baseline') {
  for (const action of ['stop_all', 'resume_mock']) {
    assert.match((await rpc(admin.session, action)).error?.message ?? '', /UPDATE requires a WHERE clause/i)
  }
  assert.equal((await usage('status')).stopped, false)
  console.log('Baseline reproduced both safeupdate errors through PostgREST.')
} else {
  const outsider = await account()
  for (const connection of [client(), outsider.session]) {
    assert.equal((await rpc(connection, 'stop_all')).error?.code, '42501')
    assert.equal((await rpc(connection, 'resume_mock')).error?.code, '42501')
  }

  const business = await ok(admin.session.rpc('save_profile', { target: null, expected_revision: 0,
    business_name: 'Clearview Auto Detailing (fictional)', zone: 'UTC', services: [], hours: {}, faq: [], reviewed: true }))
  const { id: profile } = await ok(service.from('business_profiles').select('id').eq('business_id', business).single())
  const { id: agent } = await ok(service.from('agents').insert({
    business_id: business, profile_id: profile, environment: 'demo', provider: 'dograh_mock',
    provider_account_ref: 'fictional-stop-test', provider_agent_ref: '1',
    provider_workflow_uuid: randomUUID(), provider_published_revision: '1',
  }).select('id').single())

  async function newLink() {
    const slug = await ok(admin.session.rpc('create_demo_link', { target: agent }))
    const slug_hash = createHash('sha256').update(slug).digest('hex')
    const { id } = await ok(service.from('demo_links').select('id').eq('slug_hash', slug_hash).single())
    return id
  }
  const first = await newLink()
  const second = await newLink()
  const before = await usage('status')
  assert.equal(before.active, null)
  assert.equal((await usage('stop_all')).stopped, true)
  assert.equal((await ok(rpc(await admin.signIn(), 'status'))).stopped, true)
  assert.match((await usage('start', first, randomUUID())).error, /stopped/)
  assert.equal((await usage('resume_mock')).stopped, false)

  const active = randomUUID()
  assert.equal((await usage('start', first, active)).reservedPaise, 12000)
  // Backdate the fictional session to exercise deterministic billable settlement.
  execFileSync('docker', ['exec', db, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-c',
    `UPDATE app_private.demo_usage SET started_at=clock_timestamp()-interval '10 seconds',
      deadline=clock_timestamp()+interval '109 seconds' WHERE id='${active}'`], { stdio: 'ignore' })
  const stopped = await usage('stop_all', null, active)
  assert.equal(stopped.stopped, true)
  assert.equal(stopped.requestState, 'settled')
  assert.equal(stopped.active, null)
  assert.equal(stopped.reservedPaise, 0)
  const charged = stopped.spentPaise - before.spentPaise
  assert(charged >= 1000 && charged < 12000)
  assert.match((await usage('start', second, randomUUID())).error, /stopped/)

  await usage('resume_mock')
  const uncertain = randomUUID()
  assert.equal((await usage('start', first, uncertain)).reservedPaise, 12000)
  assert.equal((await reconcile(admin.session, uncertain, 'uncertain')).error?.code, '42501')
  await ok(reconcile(service, uncertain, 'uncertain'))
  const frozen = await usage('stop_all')
  assert.equal(frozen.active.state, 'uncertain')
  assert.equal(frozen.reservedPaise, 12000)
  assert.equal(frozen.spentPaise, stopped.spentPaise)
  await usage('resume_mock')
  assert.match((await usage('start', second, randomUUID())).error, /reconciliation/)
  await ok(reconcile(service, uncertain, 'settled', 500, 5))
  const reconciled = await usage('status')
  assert.equal(reconciled.reservedPaise, 0)
  assert.deepEqual(reconciled.linkCapacity[first], { remaining: 0, reservePaise: 12000 })
  assert.equal(reconciled.spentPaise, stopped.spentPaise + 500)
  assert.match((await usage('start', first, randomUUID())).error, /session limit/)

  const last = randomUUID()
  assert.equal((await usage('start', second, last)).active.id, last)
  await ok(reconcile(service, last, 'settled', 50000 - reconciled.spentPaise, 120))
  await usage('stop_all')
  const resumed = await usage('resume_mock')
  assert.equal(resumed.spentPaise, 50000)
  assert.equal(resumed.limitPaise, 50000)
  assert.deepEqual(resumed.linkCapacity[second], { remaining: 1, reservePaise: 12000 })
  assert.match((await usage('start', second, randomUUID())).error, /budget/)
  console.log('Emergency Stop, persisted status, settlement, resume, limits and authorization passed through PostgREST.')
}
