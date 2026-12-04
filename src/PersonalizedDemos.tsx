import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import { mockHeadlessVoice } from './headlessVoice'
import type { HeadlessVoiceAdapter, VoiceState } from './headlessVoice'

type Snapshot = {
  name: string; agent: string; timezone: string
  services: { name: string; price_usd?: number }[]
  hours: Record<string,string>
  faq: { question: string; answer: string }[]
}
type Catalog = {
  agents: { id:string; name:string; workflow:string; mock:boolean; widgetAttached:boolean }[]
  links: { id:string; name:string; expiresAt:string; revoked:boolean }[]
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
  const [source,setSource] = useState('')
  const [busy,setBusy] = useState(false)
  const [notice,setNotice] = useState('')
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
    try {
      const { data,error } = await db.rpc(method,args)
      if (error) throw new Error(error.message)
      if (method==='create_demo_link') setLink(window.location.origin + '/demo/' + data)
      if (method==='attach_demo_widget') { setSource(''); setNotice('Widget configuration stored.') }
      if (method==='revoke_demo_link') setNotice('Link revoked.')
      reload(v=>v+1)
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Request failed.') }
    finally { setBusy(false) }
  }
  async function control(action:string, mockLink?:string) {
    const request = mockLink ? (attempt?.link===mockLink ? attempt : {link:mockLink,id:crypto.randomUUID()}) : undefined
    if (request) setAttempt(request)
    setBusy(true)
    setNotice('')
    try {
      const {data,error} = await db.rpc('admin_demo_usage',{
        action, link:mockLink ?? null, request_id:request?.id ?? (action==='end' ? usage?.active?.id : null),
      })
      if (error?.code==='42501') { setUsage(undefined); setUsageState('restricted'); return }
      if (error) throw new Error(error.message)
      if (request) setAttempt(undefined)
      if (data.error) { setNotice(data.error); reload(v=>v+1) }
      else setUsage(data)
    } catch (e) { setNotice(e instanceof Error ? e.message : 'Demo control unavailable.') }
    finally { setBusy(false) }
  }
  const selected = catalog?.agents.find(a=>a.id===agent)
  return <>
    <section className="panel section profile-form">
      <h1>Personalized demos</h1>
      <p>Share a reviewed business profile. Live calls are disabled.</p>
      {catalogError && <div className="profile-form">
        <p role="alert" className="feedback error">{catalogError}</p>
        <button className="button secondary" onClick={()=>reload(v=>v+1)}>Retry loading demos</button>
      </div>}
      {!catalog && !catalogError && <p role="status" className="feedback">Loading demo agents…</p>}
      {catalog?.agents.length===0 && <p className="muted">Published demo workflows will appear here when they are available.</p>}
      <label>Published demo agent
        <select value={agent} onChange={e=>{setAgent(e.target.value);setSource('')}}>
          <option value="">Choose an agent</option>
          {catalog?.agents.map(a=><option key={a.id} value={a.id}>{a.name} · workflow {a.workflow}{a.mock ? ' (mock)' : ''}</option>)}
        </select>
      </label>
      <button className="button primary" disabled={busy || !selected} onClick={()=>run('create_demo_link',{target:agent})}>Create seven-day link</button>
      {link && <div className="profile-form">
        <label>New shareable URL<input readOnly value={link} onFocus={e=>e.currentTarget.select()} /></label>
        <p>Copy this URL before leaving the page.</p>
        <div className="choices">
          <button className="button secondary" onClick={async()=>{
            try { await navigator.clipboard.writeText(link); setNotice('Link copied.') }
            catch { setNotice('Select and copy the URL above.') }
          }}>Copy URL</button>
          <a className="button secondary" href={link} target="_blank" rel="noreferrer">Open demo</a>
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
      {notice && <p role="status">{notice}</p>}
      <h2>Share links</h2>
      {catalog?.links.length===0 && <p>No demo links yet.</p>}
      <ul className="rows">{catalog?.links.map(l=><li key={l.id}>
        <span>{l.name} · {l.revoked ? 'Revoked' : new Date(l.expiresAt)<=new Date() ? 'Expired' : 'Expires '+new Date(l.expiresAt).toLocaleDateString()}</span>
        {import.meta.env.DEV && usage?.mockLinks.includes(l.id) && <button className="button secondary"
          disabled={busy || l.revoked || usage.stopped} onClick={()=>control('start',l.id)}>Reserve mock session</button>}
        <button className="button secondary" disabled={busy || l.revoked} onClick={()=>run('revoke_demo_link',{target:l.id})}>Revoke</button>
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
  if (failed) return <p role="alert">Could not load this demo. Try reloading the page.</p>
  if (snapshot===undefined) return <p role="status">Loading demo…</p>
  if (!snapshot) return <p>Demo unavailable. The link may have expired or been revoked.</p>
  return <section className="panel section profile-form">
    <h1>{snapshot.name}</h1>
    <p>Independent AI receptionist demo with {snapshot.agent}. Bookings shown in demos are simulated.</p>
    <p role="status">Live voice is disabled.</p>
    {snapshot.services.length>0 && <><h2>Services</h2><ul className="rows">{snapshot.services.map((s,i)=>
      <li key={i}>{s.name}{s.price_usd != null && <span>${s.price_usd}</span>}</li>)}</ul></>}
    {Object.keys(snapshot.hours).length>0 && <><h2>Hours · {snapshot.timezone}</h2><dl className="faq">
      {Object.entries(snapshot.hours).map(([day,hours])=><div key={day}><dt>{day}</dt><dd>{hours}</dd></div>)}</dl></>}
    {snapshot.faq.length>0 && <><h2>Questions</h2><dl className="faq">{snapshot.faq.map((q,i)=>
      <div key={i}><dt>{q.question}</dt><dd>{q.answer}</dd></div>)}</dl></>}
  </section>
}

export function PersonalizedDemo({db}: {db:SupabaseClient}) {
  const {slug=''} = useParams()
  return <SnapshotDemo key={slug} db={db} slug={slug} />
}
