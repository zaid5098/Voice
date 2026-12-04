import { useEffect, useRef, useState } from 'react'
import { AudioLines, CalendarClock, Copy, ExternalLink, Link2, ShieldCheck } from 'lucide-react'
import { weekdays } from './profileData'
import { useParams } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { mockHeadlessVoice } from './headlessVoice'
import type { HeadlessVoiceAdapter, VoiceState } from './headlessVoice'

type Snapshot = {
  name: string; agent: string; timezone: string
  services: { name: string; price_usd?: number; duration_minutes?:number }[]
  mock?:boolean
  expiresAt?:string
  hours: Record<string,string>
  faq: { question: string; answer: string }[]
}
type Catalog = {
  agents: { id:string; name:string; workflow:string; mock:boolean; widgetAttached:boolean }[]
  links: { id:string; name:string; expiresAt:string; revoked:boolean; status?:'available'|'expired'|'revoked'|'suspended';mock?:boolean }[]
}

function MockVoicePreview() {
  const [state,setState] = useState<VoiceState>('ready')
  const adapter = useRef<HeadlessVoiceAdapter | null>(null)
  useEffect(() => () => adapter.current?.dispose(), [])
  const active = ['connecting','connected','listening','speaking'].includes(state)
  return <section className="panel section">
    <h2>Mock widget test</h2>
    <p>Simulated voice states. No microphone or network call.</p>
    <p role="status" className="capitalize">{state}</p>
    <button className="button secondary" disabled={active} onClick={() => {
      adapter.current?.dispose()
      adapter.current = mockHeadlessVoice(setState)
      void adapter.current.start()
    }}>Start simulation</button>
    <button className="button secondary" disabled={!active} onClick={() => adapter.current?.stop()}>End simulation</button>
  </section>
}

type Usage = {
  stopped: boolean; limitPaise: number; spentPaise: number; reservedPaise: number; sessions: number
  mockLinks: string[]
  active: { id: string; state: 'active' | 'uncertain'; deadline: string } | null
}

export function AdminDemos({db}: {db:SupabaseClient}) {
  const [usage,setUsage] = useState<Usage>()
  const [usageState,setUsageState] = useState<'loading'|'ready'|'restricted'|'failed'>('loading')
  const [catalogError,setCatalogError] = useState('')
  const [attempt,setAttempt] = useState<{link:string;id:string}>()
  const [catalog,setCatalog] = useState<Catalog>()
  const [agent,setAgent] = useState('')
  const [link,setLink] = useState('')
  const [preview,setPreview] = useState<Snapshot>()
  const [linkFilter,setLinkFilter] = useState('all')
  const [source,setSource] = useState('')
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
  const [actionError,setActionError] = useState('')
  const [version,reload] = useState(0)
  useEffect(() => {
    let current = true
    void db.rpc('admin_demo_catalog').then(({data,error}) => {
      if (!current) return
      if (error) { setCatalog(undefined); setCatalogError('Could not load the demo catalog.') }
      else { setCatalog(data); setCatalogError('') }
    })
    void db.rpc('admin_demo_usage').then(({data,error}) => {
      if (!current) return
      if (error) {
        setUsage(undefined)
        setUsageState(error.code==='42501' ? 'restricted' : 'failed')
      } else { setUsage(data); setUsageState('ready') }
    })
    return () => { current = false }
  },[db,version])
  async function run(method:string,args:Record<string,string>) {
    setBusy(true)
    setNotice('')
    setActionError('')
    try {
      const { data,error } = await db.rpc(method,args)
      if (error) throw new Error(error.message)
      if (method==='create_demo_link') {
        setLink(window.location.origin + '/demo/' + data)
        setNotice('Demo link created. Copy it before leaving this page.')
      }
      if (method==='admin_demo_preview') {setPreview(data);return}
      if (method==='attach_demo_widget') { setSource(''); setNotice('Widget configuration stored.') }
      if (method==='revoke_demo_link') setNotice('Link revoked.')
      reload(v=>v+1)
    } catch (e) { setActionError(e instanceof Error ? e.message : 'Request failed.') }
    finally { setBusy(false) }
  }
  async function control(action:string, mockLink?:string) {
    const request = mockLink ? (attempt?.link===mockLink ? attempt : {link:mockLink,id:crypto.randomUUID()}) : undefined
    if (request) setAttempt(request)
    setBusy(true)
    setNotice('')
    setActionError('')
    try {
      const {data,error} = await db.rpc('admin_demo_usage',{
        action, link:mockLink ?? null, request_id:request?.id ?? (action==='end' ? usage?.active?.id : null),
      })
      if (error?.code==='42501') { setUsage(undefined); setUsageState('restricted'); return }
      if (error) throw new Error(error.message)
      if (request) setAttempt(undefined)
      if (data.error) { setActionError(data.error); reload(v=>v+1) }
      else setUsage(data)
    } catch (e) { setActionError(e instanceof Error ? e.message : 'Demo control unavailable.') }
    finally { setBusy(false) }
  }
  const selected = catalog?.agents.find(a=>a.id===agent)
  const statusOf=(entry:Catalog['links'][number])=>entry.revoked ? 'revoked' :
    new Date(entry.expiresAt)<=new Date() ? 'expired' : entry.status ?? 'available'
  const visibleLinks=catalog?.links.filter(entry=>linkFilter==='all' || statusOf(entry)===linkFilter)
  return <>
    <header className="page-heading"><h1>Personalized demos</h1>
      <p>Preview a reviewed profile and create a seven-day share link. Live voice is disabled.</p></header>
    <section className="panel section profile-form">
      <h2>New demo link</h2>
      {catalogError && <div className="profile-form">
        <p role="alert" className="feedback error">{catalogError}</p>
        <button className="button secondary" onClick={()=>reload(v=>v+1)}>Retry loading demos</button>
      </div>}
      {!catalog && !catalogError && <p role="status" className="feedback">Loading demo agents…</p>}
      {catalog?.agents.length===0 && <p className="muted">Published demo workflows will appear here when they are available.</p>}
      <label>Published demo agent
        <select value={agent} onChange={e=>{setAgent(e.target.value);setSource('');setPreview(undefined)}}>
          <option value="">Choose an agent</option>
          {catalog?.agents.map(a=><option key={a.id} value={a.id}>{a.name} · workflow {a.workflow}{a.mock ? ' (mock)' : ''}</option>)}
        </select>
      </label>
      <div className="action-row">
        <button className="button secondary" disabled={busy || !selected}
          onClick={()=>run('admin_demo_preview',{target:agent})}>Preview profile</button>
        <button className="button primary" disabled={busy || !selected || (selected.mock && !import.meta.env.DEV)}
          onClick={()=>run('create_demo_link',{target:agent})}><Link2 size={16} aria-hidden="true" /> Create seven-day link</button>
      </div>
      {selected?.mock && !import.meta.env.DEV && <p className="muted">Mock links can be created in isolated development QA.</p>}
      {preview && <div className="demo-preview"><button className="button subtle" onClick={()=>setPreview(undefined)}>Close preview</button>
        <DemoProfile snapshot={preview} preview /></div>}
      {link && <div className="profile-form">
        <label>New shareable URL<input readOnly value={link} onFocus={e=>e.currentTarget.select()} /></label>
        <p>Copy this URL before leaving the page.</p>
        <div className="choices">
          <button className="button secondary" onClick={async()=>{
            try { await navigator.clipboard.writeText(link); setNotice('Link copied.') }
            catch { setNotice('Select and copy the URL above.') }
          }}><Copy size={16} aria-hidden="true" /> Copy URL</button>
          <a className="button secondary" href={link} target="_blank" rel="noreferrer">Open demo <ExternalLink size={15} aria-hidden="true" /></a>
        </div>
      </div>}
      {selected && !selected.mock && <>
        <label>Dograh headless widget script URL
          <input type="password" autoComplete="off" value={source} onChange={e=>setSource(e.target.value)} />
        </label>
        <button className="button secondary" disabled={busy || !source.trim()} onClick={()=>run('attach_demo_widget',{target:agent,source:source.trim()})}>
          {selected.widgetAttached ? 'Replace configuration' : 'Attach configuration'}
        </button>
      </>}
      {notice && <p className="feedback success" role="status">{notice}</p>}
      {actionError && <p className="feedback error" role="alert">{actionError}</p>}
    </section>
    <section className="panel section profile-form">
      <h2>Share links</h2>
      <label>Link status<select value={linkFilter} onChange={e=>setLinkFilter(e.target.value)}>
        <option value="all">All statuses</option><option value="available">Available</option><option value="suspended">Suspended</option>
        <option value="expired">Expired</option><option value="revoked">Revoked</option>
      </select></label>
      {visibleLinks?.length===0 && <p className="muted">{catalog?.links.length ? 'No links match this status.' : 'No demo links yet.'}</p>}
      <ul className="rows">{visibleLinks?.map(l=><li key={l.id}>
        <div><strong>{l.name}</strong><div className="muted">Expires {new Date(l.expiresAt).toLocaleString()}{l.mock ? ' · QA mock':''}</div></div>
        <div className="action-row">
          <span className="record-status">{statusOf(l)}</span>
          {import.meta.env.DEV && usage?.mockLinks.includes(l.id) && <button className="button secondary"
            disabled={busy || statusOf(l)!=='available' || usage.stopped} onClick={()=>control('start',l.id)}>Reserve mock session</button>}
          <button className="button secondary" disabled={busy || l.revoked || statusOf(l)==='expired'}
            onClick={()=>{if(window.confirm('Revoke this link permanently?')) void run('revoke_demo_link',{target:l.id})}}>Revoke</button>
        </div>
      </li>)}</ul>
    </section>
    <section className="panel section profile-form">
      <h2>Demo spending and release checks</h2>
      <p>Live calls are disabled. Eligibility, all-in pricing, Cloud widget behavior and upstream spending controls still require verification.</p>
      {usageState==='loading' && <p className="feedback" role="status">Checking usage controls…</p>}
      {usageState==='restricted' && <p className="feedback" role="status">QA usage controls are restricted in this workspace. You can still manage demo links.</p>}
      {usageState==='failed' && <div className="profile-form">
        <p className="feedback error" role="alert">Could not load the demo usage controls.</p>
        <button className="button secondary" onClick={()=>reload(v=>v+1)}>Retry usage check</button>
      </div>}
      {usage && <>
        <p>Mock ledger · ₹{(usage.spentPaise/100).toFixed(2)} settled · ₹{(usage.reservedPaise/100).toFixed(2)} reserved · ₹{usage.limitPaise/100} ceiling · {usage.sessions} sessions</p>
        <p role="status">{usage.stopped ? 'Emergency stop active.' : 'Mock starts allowed.'}
          {usage.active?.state==='uncertain' ? ' Usage awaiting reconciliation.' :
            usage.active ? ' Mock slot reserved until '+new Date(usage.active.deadline).toLocaleTimeString()+'.' : ''}</p>
        <div className="choices">
          <button className="button secondary" disabled={busy || usage.stopped} onClick={()=>control('stop_all')}>Emergency stop</button>
          <button className="button secondary" disabled={busy} onClick={()=>control('status')}>Refresh usage</button>
          {import.meta.env.DEV && <>
            <button className="button secondary" disabled={busy || !usage.stopped} onClick={()=>control('resume_mock')}>Resume mocks</button>
            <button className="button secondary" disabled={busy || usage.active?.state!=='active'} onClick={()=>control('end')}>End mock session</button>
          </>}
        </div>
      </>}
    </section>
    {import.meta.env.DEV && <MockVoicePreview />}
  </>
}

function SnapshotDemo({db,slug}: {db:SupabaseClient;slug:string}) {
  const [snapshot,setSnapshot] = useState<Snapshot|null>()
  const [failed,setFailed] = useState(false)
  useEffect(() => {
    let current = true
    void db.rpc('resolve_demo_link',{slug}).then(({data,error}) => {
      if (current) { setFailed(Boolean(error)); setSnapshot(data ?? null) }
    })
    return () => { current = false }
  },[db,slug])
  if (failed) return <section className="panel empty-state"><h1>Could not load this demo</h1>
    <p role="alert">Try reloading the page.</p></section>
  if (snapshot===undefined) return <p className="feedback" role="status">Loading demo…</p>
  if (!snapshot) return <section className="panel empty-state"><h1>Demo unavailable</h1>
    <p>This link may have expired, been revoked, or been suspended.</p></section>
  return <DemoProfile snapshot={snapshot} />
}

function DemoProfile({snapshot,preview=false}:{snapshot:Snapshot;preview?:boolean}) {
  const name=preview ? <h3>{snapshot.name}</h3> : <h1>{snapshot.name}</h1>
  return <div className="profile-form demo-profile">
    <header className="panel section demo-heading">
      <span className="brand-icon"><AudioLines aria-hidden="true" size={21} /></span>
      <div><p className="muted">{preview ? 'Administrator preview' : snapshot.mock ? 'Fictional QA demo profile' : 'Receptionist demo profile'}</p>{name}</div>
      <p>Explore the business information prepared for {snapshot.agent}, the receptionist.</p>
    </header>
    <div className="feedback"><ShieldCheck size={17} aria-hidden="true" /> Live voice is disabled. This page displays the approved business information.</div>
    {snapshot.services.length>0 && <section className="panel section"><h2>Services</h2><ul className="rows">{snapshot.services.map((service,i)=>
      <li key={i}><strong>{service.name}</strong><span>{[
        service.duration_minutes!=null && service.duration_minutes+' min',
        service.price_usd!=null && new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(service.price_usd),
      ].filter(Boolean).join(' · ')}</span></li>)}</ul></section>}
    {Object.keys(snapshot.hours).length>0 && <section className="panel section"><h2>Business hours</h2><p className="muted">{snapshot.timezone}</p><dl className="faq">
      {weekdays.map(([day,label])=>snapshot.hours[day] && <div key={day}><dt>{label}</dt><dd>{snapshot.hours[day]}</dd></div>)}</dl></section>}
    {snapshot.faq.length>0 && <section className="panel section"><h2>Frequently asked questions</h2>
      {snapshot.faq.map((q,i)=><details className="history-entry demo-question" key={i}><summary>{q.question}</summary><p>{q.answer}</p></details>)}</section>}
    {snapshot.expiresAt && <p className="muted demo-expiry"><CalendarClock size={16} aria-hidden="true" /> Link expires {new Date(snapshot.expiresAt).toLocaleString()}</p>}
  </div>
}

export function PersonalizedDemo({db}: {db:SupabaseClient}) {
  const {slug=''} = useParams()
  return <SnapshotDemo key={slug} db={db} slug={slug} />
}
