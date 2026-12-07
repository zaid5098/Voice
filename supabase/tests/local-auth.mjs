// Run against a disposable local CLI stack. Credentials stay in this process.
import process from 'node:process'
import { cpSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import console from "node:console"
import { URL } from "node:url"
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'

const status = JSON.parse(execFileSync('supabase', ['status', '-o', 'json'], { encoding: 'utf8' }))
const url = new URL(status.API_URL)
assert(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Local stack required')
const options = { auth: { persistSession: false, autoRefreshToken: false } }
const client = () => createClient(url.href, status.PUBLISHABLE_KEY || status.ANON_KEY, options)
const backend = createClient(url.href, status.SECRET_KEY || status.SERVICE_ROLE_KEY, options)
const users = []
const businesses = []

async function ok(request) {
  const { data, error } = await request
  if (error) throw new Error(error.message)
  return data
}

async function user() {
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  const { user } = await ok(backend.auth.admin.createUser({ email, password, email_confirm: true }))
  users.push(user.id)
  const session = client()
  await ok(session.auth.signInWithPassword({ email, password }))
  return { id: user.id, session }
}

try {
  const anon = client()
  assert((await anon.rpc('admin_businesses')).error)
  assert((await anon.from('businesses').select('id')).error)
  const admin = await user()
  assert.equal(await ok(admin.session.rpc('workspace_is_admin')), false)
  assert((await admin.session.rpc('admin_businesses')).error)
  await ok(backend.from('agency_roles').insert({ user_id: admin.id, role: 'admin' }))
  assert.equal(await ok(admin.session.rpc('workspace_is_admin')), true)
  const members = []
  for (const name of ['Fixture A', 'Fixture B']) {
    const id = await ok(admin.session.rpc('save_profile', { target: null, expected_revision: 0,
      business_name: name, zone: 'UTC', services: [], hours: {}, faq: [], reviewed: true }))
    businesses.push(id)
    const member = await user()
    members.push(member)
    await ok(backend.from('businesses').update({ client_status: 'pilot' }).eq('id', id))
    await ok(backend.from('business_members').insert({ user_id: member.id, business_id: id, role: 'viewer' }))
  }
  if (process.env.VOICE_UPGRADE_MIGRATIONS) {
    const snapshot = async () => Promise.all([
      ok(backend.from('business_profiles').select('id,business_id,revision,status,services,business_hours,faq,reviewed_at')
        .in('business_id', businesses).order('id')),
      ok(backend.from('businesses').select('id,name,timezone,client_status,prospect_status')
        .in('id', businesses).order('id')),
      ok(backend.from('business_members').select('user_id,business_id,role')
        .in('business_id', businesses).order('business_id')),
    ])
    const verifyRelease = () => execFileSync('docker', [
      'exec', '-i', process.env.VOICE_QA_DB, 'psql', '-U', 'postgres', '-XqAt',
      '-v', 'ON_ERROR_STOP=1', '-f', '-',
    ], {
      input: readFileSync(new URL('../../scripts/release/verify.sql', import.meta.url)),
      stdio: ['pipe', 'pipe', 'inherit'],
      encoding: 'utf8',
    }).trim()
    const existing = await snapshot()
    const fingerprint = verifyRelease()
    assert.match(fingerprint, /^[a-f0-9]{64}$/)
    cpSync(process.env.VOICE_UPGRADE_MIGRATIONS, 'supabase/migrations', { recursive: true })
    execFileSync('supabase', ['migration', 'up', '--local'], { stdio: 'inherit' })
    assert.equal(verifyRelease(), fingerprint)
    const denied = await admin.session.rpc('admin_demo_usage', { action: 'stop_all' })
    assert.equal(denied.error?.code, '42501')
    assert.deepEqual(await snapshot(), existing)
    assert.equal(await ok(admin.session.rpc('workspace_is_admin')), true)
  }
  for (const [index, member] of members.entries()) {
    const id = businesses[index]
    assert.deepEqual(await ok(member.session.from('businesses').select('id')), [{ id }])
    assert.deepEqual(await ok(member.session.from('businesses').select('id').eq('id', businesses[1-index])), [])
    assert((await member.session.rpc('admin_profile', { target: id })).error)
    assert((await member.session.from('agency_roles').insert({ user_id: member.id, role: 'admin' })).error)
  }
  await ok(backend.from('business_members').delete().eq('user_id', members[0].id))
  assert.deepEqual(await ok(members[0].session.from('businesses').select('id')), [])
  await ok(admin.session.auth.signOut({ scope: 'local' }))
  assert((await admin.session.rpc('admin_businesses')).error)
  console.log('Local Auth, authenticated RPCs, two-tenant REST isolation, revocation and sign-out passed.')
} finally {
  for (const id of businesses) {
    await ok(backend.from('audit_events').delete().eq('business_id', id))
    await ok(backend.from('business_profiles').delete().eq('business_id', id))
    await ok(backend.from('businesses').delete().eq('id', id))
  }
  for (const id of users) await ok(backend.auth.admin.deleteUser(id))
}
