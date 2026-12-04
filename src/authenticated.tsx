import { AudioLines, ArrowRight, Building2, LogOut, Plus, Radio, ShieldCheck } from 'lucide-react'
import { ForgotPassword, Login, ResetPassword, resetPath } from './AuthPages'
import { FaqFields, HoursFields, ServicesFields, TimezoneField } from './ProfileFields'
import { profileDetails, weekdays } from './profileData'
import type { ProfileFaq, ProfileService } from './profileData'
import { ClientPortal } from './ClientPortal'
import { AdminDemos, PersonalizedDemo } from './PersonalizedDemos'
import { AgentManagement } from './AgentManagement'
import { useEffect, useState } from 'react'
import { createClient } from '@supabase/supabase-js'
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useLocation, useMatch, useNavigate, useParams } from 'react-router'
import type { FormEvent } from 'react'
import type { Session } from '@supabase/supabase-js'
import type { ProspectStatus, ClientStatus } from './domain'

const db = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth:{detectSessionInUrl:url=>url.pathname.replace(/\/$/,'')!==resetPath},
})
type BusinessRow = { id: string; name: string }
type Revision = {
  revision: number
  status: 'draft' | 'reviewed' | 'retired'
  timezone: string
  services: ProfileService[]
  faq: ProfileFaq[]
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
  return <>
    <header className="page-heading heading-actions">
      <div><h1>Businesses</h1><p>Manage business profiles and review their latest revisions.</p></div>
      <Link className="button primary" to="/admin/businesses/new"><Plus size={17} aria-hidden="true" /> Create business profile</Link>
    </header>
    <section className="panel registry" aria-labelledby="business-directory">
      <div className="section-heading"><h2 id="business-directory">Business directory</h2>
        {value && <span className="muted">{value.length} {value.length===1 ? 'business' : 'businesses'}</span>}
      </div>
      {error ? <p className="feedback error margin-inset" role="alert">{error}</p> :
        !value ? <p className="feedback margin-inset" role="status">Loading businesses…</p> :
        value.length ? value.map(row=>
          <Link key={row.id} className="record" to={'/admin/businesses/' + row.id}>
            <span className="record-icon"><Building2 size={18} aria-hidden="true" /></span>
            <span className="record-name"><strong>{row.name}</strong></span>
            <ArrowRight size={17} aria-hidden="true" />
          </Link>) : <div className="empty-state"><h2>No business profiles yet</h2><p>Create a profile to record services, hours and answers.</p></div>}
    </section>
  </>
}

function ProfileForm({ id, profile, refresh }: { id?: string; profile?: Profile; refresh: (text:string) => void }) {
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
        ...profileDetails(data), reviewed: data.has('reviewed'),
      })
      if (result.error) throw result.error
      const feedback=data.has('reviewed') ? 'Reviewed revision saved.' : 'Draft revision saved.'
      if (id) refresh(feedback)
      else navigate('/admin/businesses/' + result.data, { replace:true, state:{profileNotice:feedback} })
    } catch (reason) { setError(message(reason)) }
    finally { setBusy(false) }
  }
  async function retire() {
    if (!latest || !window.confirm('Retire this profile revision? Its history will remain available.')) return
    setBusy(true)
    setError('')
    try {
      const result = await db.rpc('retire_profile', { target: id, expected_revision: latest.revision })
      if (result.error) throw result.error
      refresh('Profile retired. Its revision history is still available.')
    } catch (reason) { setError(message(reason)) }
    finally { setBusy(false) }
  }
  return <form className="profile-form" onSubmit={submit} aria-busy={busy}>
    <header className="page-heading">
      <Link className="back" to="/admin">← Businesses</Link>
      <h1>{profile?.name ?? 'Create business profile'}</h1>
      {profile && <div className="profile-status">
        <span className="record-status">Prospect · {profile.prospect_status.replaceAll('_',' ')}</span>
        <span className="record-status">Client · {profile.client_status==='none' ? 'No client account' : profile.client_status}</span>
        {latest && <span className="record-status">Revision {latest.revision} · {latest.status}</span>}
      </div>}
    </header>
    <section className="panel section profile-form">
      <h2>Business details</h2>
      <label>Business name<input name="name" required maxLength={160} defaultValue={profile?.name} /></label>
      <TimezoneField initial={profile?.timezone ?? 'America/Chicago'} />
    </section>
    <ServicesFields services={latest?.services ?? []} />
    <HoursFields hours={latest?.business_hours ?? {}} />
    <FaqFields faq={latest?.faq ?? []} />
    <section className="panel section profile-form">
      <h2>Save revision</h2>
      <label className="review-check"><input type="checkbox" name="reviewed" /> I have reviewed this revision</label>
      <p className="muted">A reviewed revision can be used to configure a workflow. Leave unchecked to save a draft.</p>
      {error && <p className="feedback error" role="alert">{error}</p>}
      <div className="action-row">
        <button className="button primary" disabled={busy}>{busy ? 'Saving…' : 'Save new revision'}</button>
        {latest && latest.status!=='retired' && <button type="button" className="button secondary" disabled={busy} onClick={retire}>Retire profile</button>}
      </div>
    </section>
  </form>
}

function RevisionHistory({ revisions }: {revisions:Revision[]}) {
  if (!revisions.length) return null
  return <section className="panel section profile-form">
    <h2>Revision history</h2>
    {revisions.map(p=><details className="history-entry" key={p.revision}>
      <summary>Revision {p.revision} · {p.status}</summary>
      <p className="muted">{p.timezone}</p>
      <dl className="faq">
        {p.services.map((item,index)=><div key={'service'+index}><dt>{item.name}</dt><dd>{[
          item.duration_minutes===undefined ? '' : item.duration_minutes+' min',
          item.price_usd===undefined ? '' : '$'+item.price_usd,
        ].filter(Boolean).join(' · ') || 'No duration or price entered'}</dd></div>)}
        {weekdays.map(([key,label])=>p.business_hours[key] && <div key={key}><dt>{label}</dt><dd>{p.business_hours[key]}</dd></div>)}
        {p.faq.map((item,index)=><div key={'faq'+index}><dt>{item.question}</dt><dd>{item.answer}</dd></div>)}
      </dl>
    </details>)}
  </section>
}

function ProductionControls({id,profile,refresh}:{id:string;profile:Profile;refresh:(text:string)=>void}) {
  const [busy,setBusy]=useState(false)
  const [note,setNote]=useState('')
  const [costs,setCosts]=useState<{currency:string;estimated:number|null;reconciled:number|null}[]>()
  async function convert() {
    if (!window.confirm('Convert this prospect to a pilot client?')) return
    setBusy(true)
    try {
      const {error}=await db.rpc('convert_prospect',{target:id})
      if (error) throw error
      refresh('Business converted to a pilot client.')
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

function ExistingProfile({ id, refresh }: { id: string; refresh: (text:string) => void }) {
  const [load] = useState(() => async (): Promise<Profile | null> => {
    const result = await db.rpc('admin_profile', { target: id })
    if (result.error) throw result.error
    return result.data
  })
  const { value, error } = useResource(load)
  if (error) return <p className="feedback error" role="alert">{error}</p>
  if (value === undefined) return <p className="feedback" role="status">Loading profile…</p>
  if (!value) return <section className="panel empty-state"><h1>Business unavailable</h1><Link className="back" to="/admin">Back to businesses</Link></section>
  return <>
    <ProfileForm id={id} profile={value} refresh={refresh} />
    <ProductionControls id={id} profile={value} refresh={refresh} />
    <AgentManagement db={db} business={id} reviewed={value.profiles[0]?.status==='reviewed'} />
    <RevisionHistory revisions={value.profiles} />
  </>
}

function BusinessEditor() {
  const { id } = useParams()
  return <BusinessProfile key={id} id={id} />
}

function BusinessProfile({id}:{id?:string}) {
  const [version,setVersion] = useState(0)
  const [notice,setNotice] = useState('')
  const location = useLocation()
  function refresh(text:string) { setNotice(text); setVersion(v=>v+1) }
  if (!id || id==='new') return <ProfileForm refresh={refresh} />
  const feedback=notice || location.state?.profileNotice
  return <>
    {feedback && <p className="feedback success" role="status">{feedback}</p>}
    <ExistingProfile key={version} id={id} refresh={refresh} />
  </>
}

function Workspace() {
  const { value: access, error } = useResource(readAccess)
  const businessesRoute=useMatch('/admin/businesses/*')
  const [signoutError, setSignoutError] = useState('')
  const [signingOut,setSigningOut] = useState(false)
  async function signOut() {
    setSigningOut(true)
    setSignoutError('')
    try {
      const result=await db.auth.signOut({scope:'local'})
      if (result.error) throw result.error
    } catch { setSignoutError('Could not sign out. Please try again.') }
    finally { setSigningOut(false) }
  }
  return <div className="workspace">
    <a className="skip" href="#main">Skip to content</a>
    <aside className="sidebar">
      <Link to={access?.admin ? '/admin' : '/portal'} className="brand">
        <span className="brand-icon"><AudioLines size={21} aria-hidden="true" /></span>
        <span>Voice Agency<small>Workspace</small></span>
      </Link>
      <nav className="sidebar-links" aria-label="Workspace">
        {access?.admin && <>
          <NavLink to="/admin" end className={businessesRoute ? "active" : undefined}><Building2 size={18} aria-hidden="true" /> Businesses</NavLink>
          <NavLink to="/admin/demos"><Radio size={18} aria-hidden="true" /> Demos</NavLink>
        </>}
        {access?.member && <NavLink to="/portal"><ShieldCheck size={18} aria-hidden="true" /> Client portal</NavLink>}
      </nav>
    </aside>
    <div className="workspace-content">
      <header className="topbar">
        <span className="status"><i /> Live voice disabled</span>
        <button className="button subtle" disabled={signingOut} onClick={signOut}><LogOut size={16} aria-hidden="true" />{signingOut ? 'Signing out…':'Sign out'}</button>
      </header>
      <main id="main" className="main-content" tabIndex={-1}>
        {signoutError && <p className="feedback error" role="alert">{signoutError}</p>}
        {error ? <p className="feedback error" role="alert">Unable to verify your workspace access. {error}</p> :
          !access ? <p className="feedback" role="status">Checking access…</p> :
          <Routes>
            <Route path="/admin" element={access.admin ? <Outlet /> : <p className="feedback">Agency administrator access required.</p>}>
              <Route index element={<Businesses />} />
              <Route path="businesses/:id" element={<BusinessEditor />} />
              <Route path="demos" element={<AdminDemos db={db} />} />
            </Route>
            <Route path="/portal/:section?" element={access.member ? <ClientPortal db={db} /> : <p className="feedback">Business membership required.</p>} />
            <Route path="*" element={<Navigate to={access.admin ? '/admin' : '/portal'} replace />} />
          </Routes>}
      </main>
    </div>
  </div>
}

export default function AuthenticatedApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    const { data } = db.auth.onAuthStateChange((_event, next) => setSession(next))
    return () => data.subscription.unsubscribe()
  }, [])
  return <BrowserRouter>
    <Routes>
      <Route path="/demo/:slug" element={<main className="standalone"><PersonalizedDemo db={db} /></main>} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path={resetPath} element={<ResetPassword />} />
      <Route path="*" element={session===undefined ? <p className="standalone" role="status">Loading session…</p> :
        session ? <Workspace key={session.user.id} /> : <Routes>
          <Route path="/login" element={<Login db={db} />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>} />
    </Routes>
  </BrowserRouter>
}
