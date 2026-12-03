import { ClientPortal } from './ClientPortal'
import { AdminDemos, PersonalizedDemo } from './PersonalizedDemos'
import { AgentManagement } from './AgentManagement'
import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useNavigate, useParams } from 'react-router'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { ProspectStatus, ClientStatus } from './domain'

const db = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY)
type BusinessRow = { id: string; name: string }
type Revision = {
  revision: number
  status: 'draft' | 'reviewed' | 'retired'
  timezone: string
  services: unknown[]
  faq: unknown[]
  business_hours: Record<string, string>
}
type Profile = {
  name: string
  timezone: string
  prospect_status: ProspectStatus
  client_status: ClientStatus
  profiles: Revision[]
}

function message(error: unknown) {
  return error && typeof error === 'object' && 'message' in error ? String(error.message) : 'Request failed'
}

function Login() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    try {
      const { error } = await db.auth.signInWithPassword({
        email: String(data.get('email')).trim(), password: String(data.get('password')),
      })
      if (error) throw error
    } catch (reason) { setError(message(reason)) }
    finally { setBusy(false) }
  }
  return <form className="panel section profile-form" onSubmit={submit}>
    <h1>Workspace sign in</h1>
    <label>Email<input name="email" type="email" autoComplete="username" required /></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
    <button className="button primary" disabled={busy}>Sign in</button>
    {error && <p role="alert">{error}</p>}
  </form>
}

// Each mounted resource belongs to one authenticated user and route.
function useResource<T>(load: () => Promise<T>) {
  const [result, setResult] = useState<{ value?: T; error?: string }>({})
  useEffect(() => {
    let active = true
    load().then(value => { if (active) setResult({ value }) })
      .catch(error => { if (active) setResult({ error: message(error) }) })
    return () => { active = false }
  }, [load])
  return result
}

async function readAccess() {
  const { data: admin, error } = await db.rpc('workspace_is_admin')
  if (error) throw error
  const memberships = await db.from('business_members').select('business_id').limit(1)
  if (memberships.error) throw memberships.error
  return { admin: admin === true, member: memberships.data.length > 0 }
}

async function listBusinesses(): Promise<BusinessRow[]> {
  const { data, error } = await db.rpc('admin_businesses')
  if (error) throw error
  return data
}

function Businesses() {
  const { value, error } = useResource(listBusinesses)
  return <section className="panel section"><h1>Businesses</h1>
    <Link className="back" to="/admin/businesses/new">Create business profile</Link>
    {error ? <p role="alert">{error}</p> : !value ? <p>Loading businesses…</p> :
      value.length ? <ul className="rows">{value.map(row =>
        <li key={row.id}><Link className="back" to={'/admin/businesses/' + row.id}>{row.name}</Link></li>)}</ul> : <p>No businesses yet.</p>}
  </section>
}

function ProfileForm({ id, profile, refresh }: { id?: string; profile?: Profile; refresh: () => void }) {
  const navigate = useNavigate()
  const latest = profile?.profiles[0]
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setBusy(true)
    setError('')
    try {
      const result = await db.rpc('save_profile', {
        target: id ?? null, expected_revision: latest?.revision ?? 0,
        business_name: data.get('name'), zone: data.get('zone'),
        services: JSON.parse(String(data.get('services'))), hours: JSON.parse(String(data.get('hours'))),
        faq: JSON.parse(String(data.get('faq'))), reviewed: data.has('reviewed'),
      })
      if (result.error) throw result.error
      if (id) refresh()
      else navigate('/admin/businesses/' + result.data, { replace: true })
    } catch (reason) { setError(message(reason)) }
    finally { setBusy(false) }
  }
  async function retire() {
    if (!latest || !window.confirm('Retire this profile revision? Its history will remain available.')) return
    setBusy(true)
    try {
      const result = await db.rpc('retire_profile', { target: id, expected_revision: latest.revision })
      if (result.error) throw result.error
      refresh()
    } catch (reason) { setError(message(reason)) }
    finally { setBusy(false) }
  }
  return <form className="panel section profile-form" onSubmit={submit}>
    <h1>{profile?.name ?? 'Create business profile'}</h1>
    {profile && <p>Prospect: {profile.prospect_status} · Client: {profile.client_status}</p>}
    <label>Business name<input name="name" required maxLength={160} defaultValue={profile?.name} /></label>
    <label>IANA timezone<input name="zone" required defaultValue={profile?.timezone ?? 'America/Chicago'} /></label>
    <label>Services (JSON array of name, optional duration_minutes and price_usd)
      <textarea name="services" required defaultValue={JSON.stringify(latest?.services ?? [], null, 2)} /></label>
    <label>Hours (JSON object with keys mon through sun)
      <textarea name="hours" required defaultValue={JSON.stringify(latest?.business_hours ?? {}, null, 2)} /></label>
    <label>FAQs (JSON array of question and answer)
      <textarea name="faq" required defaultValue={JSON.stringify(latest?.faq ?? [], null, 2)} /></label>
    <label><input type="checkbox" name="reviewed" /> I have reviewed this revision</label>
    <button className="button primary" disabled={busy}>Save new revision</button>
    {latest && latest.status !== 'retired' && <button type="button" className="button secondary" disabled={busy} onClick={retire}>Retire profile</button>}
    {error && <p role="alert">{error}</p>}
    {profile?.profiles.map(p => <details key={p.revision}>
      <summary>Revision {p.revision} · {p.status}</summary>
      <pre>{JSON.stringify({ timezone: p.timezone, services: p.services, hours: p.business_hours, faq: p.faq }, null, 2)}</pre>
    </details>)}
  </form>
}

function ProductionControls({id,profile,refresh}:{id:string;profile:Profile;refresh:()=>void}) {
  const [busy,setBusy]=useState(false)
  const [note,setNote]=useState('')
  const [costs,setCosts]=useState<{currency:string;estimated:number|null;reconciled:number|null}[]>()
  async function convert() {
    if (!window.confirm('Convert this prospect to a pilot client?')) return
    setBusy(true)
    try {
      const {error}=await db.rpc('convert_prospect',{target:id})
      if (error) throw error
      refresh()
    } catch (error) { setNote(message(error)) }
    finally { setBusy(false) }
  }
  async function usage() {
    setBusy(true)
    try {
      const {data,error}=await db.rpc('admin_production_usage',{target:id})
      if (error) throw error
      setCosts(data)
      setNote('')
    } catch(error) {setNote(message(error))}
    finally {setBusy(false)}
  }
  return <section className="panel section profile-form">
    <h2>Pilot and production usage</h2>
    {profile.client_status==='none' && profile.prospect_status!=='archived' &&
      <button className="button primary" disabled={busy} onClick={convert}>Convert to pilot</button>}
    <button className="button secondary" disabled={busy} onClick={usage}>Load production costs</button>
    {costs && (costs.length ? <ul className="rows">{costs.map(cost=><li key={cost.currency}>
      {cost.currency}<span>Estimated {cost.estimated ?? 'unavailable'} · Reconciled {cost.reconciled ?? 'unavailable'}</span>
    </li>)}</ul> : <p>No verified production cost records.</p>)}
    {note && <p role="alert">{note}</p>}
  </section>
}

function ExistingProfile({ id, refresh }: { id: string; refresh: () => void }) {
  const [load] = useState(() => async (): Promise<Profile | null> => {
    const result = await db.rpc('admin_profile', { target: id })
    if (result.error) throw result.error
    return result.data
  })
  const { value, error } = useResource(load)
  if (error) return <p role="alert">{error}</p>
  if (value === undefined) return <p>Loading profile…</p>
  if (!value) return <p>Business unavailable.</p>
  return <><ProfileForm id={id} profile={value} refresh={refresh} /><ProductionControls id={id} profile={value} refresh={refresh} /><AgentManagement db={db} business={id} /></>
}

function BusinessEditor() {
  const { id } = useParams()
  const [version, setVersion] = useState(0)
  const refresh = () => setVersion(v => v + 1)
  if (!id || id === 'new') return <ProfileForm refresh={refresh} />
  return <ExistingProfile key={id + ':' + version} id={id} refresh={refresh} />
}

function Workspace() {
  const { value: access, error } = useResource(readAccess)
  const [signoutError, setSignoutError] = useState('')
  return <>
    <nav className="choices" aria-label="Workspace">
      {access?.admin && <><Link className="button secondary" to="/admin">Businesses</Link><Link className="button secondary" to="/admin/demos">Demos</Link></>}
      {access?.member && <Link className="button secondary" to="/portal">Client portal</Link>}
      <button className="button secondary" onClick={async () => {
        const { error } = await db.auth.signOut({ scope: 'local' })
        if (error) setSignoutError(error.message)
      }}>Sign out</button>
    </nav>
    {signoutError && <p role="alert">{signoutError}</p>}
    {error ? <p role="alert">{error}</p> : !access ? <p>Checking access…</p> :
      <Routes>
        <Route path="/admin" element={access.admin ? <Outlet /> : <p>Agency administrator access required.</p>}>
          <Route index element={<Businesses />} />
          <Route path="businesses/:id" element={<BusinessEditor />} />
          <Route path="demos" element={<AdminDemos db={db} />} />
        </Route>
        <Route path="/portal/:section?" element={access.member ? <ClientPortal db={db} /> : <p>Business membership required.</p>} />
        <Route path="*" element={<Navigate to={access.admin ? '/admin' : '/portal'} replace />} />
      </Routes>}
  </>
}

export default function AuthenticatedApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])
  return <BrowserRouter><main className="standalone">
    <Routes>
      <Route path="/demo/:slug" element={<PersonalizedDemo db={db} />} />
      <Route path="*" element={session === undefined ? <p>Loading session…</p> :
        session ? <Workspace key={session.user.id} /> : <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>} />
    </Routes>
  </main></BrowserRouter>
}
