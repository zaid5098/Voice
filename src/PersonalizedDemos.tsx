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
  linkCapacity?: Record<string, {remaining: number; reservePaise: number}>
  active: { id: string; state: 'active' | 'uncertain'; deadline: string } | null
}

type Feedback = { text:string; error?:boolean }

function DemoFeedback({value}:{value?:Feedback}) {
  return <div className="demo-feedback">
    <p role="status">{value && !value.error ? value.text : ''}</p>
    <p role="alert" className="demo-action-error">{value?.error ? value.text : ''}</p>
  </div>
}

export function AdminDemos({db}: {db:SupabaseClient}) {
  const [usage,setUsage] = useState<Usage>()
  const [usageState,setUsageState] = useState<'loading'|'ready'|'restricted'|'failed'>('loading')
  const [catalogError,setCatalogError] = useState('')
  const [reservations,setReservations] = useState<Record<string,string | undefined>>({})
  const creationRequests = useRef(new Map<string,string>())
  const [catalog,setCatalog] = useState<Catalog>()
  const [agent,setAgent] = useState('')
  const [link,setLink] = useState('')
  const [preview,setPreview] = useState<Snapshot>()
  const [linkFilter,setLinkFilter] = useState('all')
  const [source,setSource] = useState('')
  const [operation,setOperation] = useState('')
  const actionLock = useRef(false)
  const [feedback,setFeedback] = useState<Record<string,Feedback>>({})
  const [created,setCreated] = useState(false)
  const [confirmRevoke,setConfirmRevoke] = useState('')
  const keepLink = useRef<HTMLButtonElement>(null)
  const revokeTrigger = useRef<HTMLButtonElement | null>(null)
  useEffect(() => {
    if (confirmRevoke) keepLink.current?.focus()
  },[confirmRevoke])
  const busy = Boolean(operation)

  function report(area:string,text:string,error=false) {
    setFeedback(previous=>({...previous,[area]:{text,error}}))
  }
  async function perform(area:string, label:string, task:()=>Promise<void>) {
    if (actionLock.current) return
    actionLock.current = true
    setOperation(area)
    report(area,label)
    try { await task() }
    catch (error) { report(area,error instanceof Error ? error.message : 'Request failed.',true) }
    finally { actionLock.current = false; setOperation('') }
  }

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
  async function rpc(method:string,args:Record<string,string|null>) {
    const {data,error} = await db.rpc(method,args)
    if (error) throw new Error(error.message)
    return data
  }

  function createLink() {
    if (created) return
    void perform('create','Creating demo link…',async()=>{
      // Persist the retry identifier for this tab. Only the URL shown in memory contains the share token.
      const storageKey = 'voice.demo-create.' + agent
      let request = creationRequests.current.get(agent)
      try { request ??= sessionStorage.getItem(storageKey) ?? undefined } catch { /* memory fallback */ }
      request ??= crypto.randomUUID()
      creationRequests.current.set(agent,request)
      try { sessionStorage.setItem(storageKey,request) } catch { /* memory fallback */ }
      let token
      try { token = await rpc('create_demo_link',{target:agent,request_id:request}) }
      catch (error) {
        const message = error instanceof Error ? error.message : 'Could not create the link.'
        throw new Error(message + ' Retry with Create seven-day link.',{cause:error})
      }
      creationRequests.current.delete(agent)
      try { sessionStorage.removeItem(storageKey) } catch { /* memory fallback */ }
      setCreated(true)
      if (typeof token === 'string') {
        setLink(window.location.origin + '/demo/' + token)
        report('create','Demo link created. Copy it before leaving this page.')
      } else {
        report('create','This request already created a link. Its URL was shown only in the original response.')
      }
      reload(v=>v+1)
    })
  }

  function control(action:string, mockLink?:string) {
    void perform(mockLink ?? 'usage',mockLink ? 'Reserving mock session…' : 'Updating mock controls…',async()=>{
      const request = mockLink ? reservations[mockLink] ?? crypto.randomUUID() : undefined
      if (mockLink) setReservations(previous=>({...previous,[mockLink]:request}))
      const {data,error} = await db.rpc('admin_demo_usage',{
        action, link:mockLink ?? null, request_id:request ?? (action==='end' ? usage?.active?.id ?? null : null),
      })
      if (error?.code==='42501') {
        setUsage(undefined); setUsageState('restricted')
        report(mockLink ?? 'usage','QA usage controls are restricted in this workspace.',true)
        return
      }
      if (error) throw new Error(error.message)
      if (mockLink) setReservations(previous=>({...previous,[mockLink]:undefined}))
      if (data.error) {
        report(mockLink ?? 'usage',data.error,true)
        reload(v=>v+1)
      } else {
        setUsage(data)
        report(mockLink ?? 'usage',mockLink ? 'Mock reservation: ' + data.requestState + '.' : {
          stop_all:'Emergency stop applied.', resume_mock:'Mock reservations resumed.',
          end:'Mock session ended.', status:'Usage refreshed.',
        }[action] ?? '')
      }
    })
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
        <select value={agent} disabled={busy} onChange={e=>{
          setAgent(e.target.value);setSource('');setPreview(undefined);setLink('');setCreated(false)
          report('create','');report('widget','')
        }}>
          <option value="">Choose an agent</option>
          {catalog?.agents.map(a=><option key={a.id} value={a.id}>{a.name} · workflow {a.workflow}{a.mock ? ' (mock)' : ''}</option>)}
        </select>
      </label>
      <div className="action-row demo-actions">
        <button className="button secondary" disabled={busy || !selected}
          onClick={()=>void perform('create','Loading preview…',async()=>{
            setPreview(await rpc('admin_demo_preview',{target:agent}))
            report('create','')
          })}>Preview profile</button>
        <button className="button primary" disabled={busy || created || !selected || (selected.mock && !import.meta.env.DEV)}
          onClick={createLink}><Link2 size={16} aria-hidden="true" /> Create seven-day link</button>
      </div>
      <DemoFeedback value={feedback.create} />
      {selected?.mock && !import.meta.env.DEV && <p className="muted">Mock links can be created in isolated development QA.</p>}
      {preview && <div className="demo-preview"><button className="button subtle" onClick={()=>setPreview(undefined)}>Close preview</button>
        <DemoProfile snapshot={preview} preview /></div>}
      {link && <div className="profile-form demo-url">
        <label>New shareable URL<input readOnly value={link} onFocus={e=>e.currentTarget.select()} /></label>
        <p>Copy this URL before leaving the page.</p>
        <div className="choices">
          <button className="button secondary" onClick={async()=>{
            try { await navigator.clipboard.writeText(link); report('copy','Link copied.') }
            catch { report('copy','Select and copy the URL above.',true) }
          }}><Copy size={16} aria-hidden="true" /> Copy URL</button>
          <a className="button secondary" href={link} target="_blank" rel="noreferrer">Open demo <ExternalLink size={15} aria-hidden="true" /></a>
        </div>
        <DemoFeedback value={feedback.copy} />
      </div>}
      {created && <button className="button secondary" disabled={busy} onClick={()=>{
        setCreated(false);setLink('');report('create','');report('copy','')
      }}>Prepare another link</button>}
      {selected && !selected.mock && <>
        <label>Dograh headless widget script URL
          <input type="password" autoComplete="off" value={source} onChange={e=>setSource(e.target.value)} />
        </label>
        <button className="button secondary" disabled={busy || !source.trim()} onClick={()=>void perform('widget','Saving widget configuration…',async()=>{
          await rpc('attach_demo_widget',{target:agent,source:source.trim()})
          setSource('');report('widget','Widget configuration stored.');reload(v=>v+1)
        })}>
          {selected.widgetAttached ? 'Replace configuration' : 'Attach configuration'}
        </button>
        <DemoFeedback value={feedback.widget} />
      </>}
    </section>
    <section className="panel section profile-form">
      <h2>Share links</h2>
      <label>Link status<select value={linkFilter} onChange={e=>{setLinkFilter(e.target.value);setConfirmRevoke('')}}>
        <option value="all">All statuses</option><option value="available">Available</option><option value="suspended">Suspended</option>
        <option value="expired">Expired</option><option value="revoked">Revoked</option>
      </select></label>
      {visibleLinks?.length===0 && <p className="muted">{catalog?.links.length ? 'No links match this status.' : 'No demo links yet.'}</p>}
      <ul className="rows demo-link-list">{visibleLinks?.map(l=>{
        const capacity = usage?.linkCapacity?.[l.id]
        const canReserve = import.meta.env.DEV && usage?.mockLinks.includes(l.id)
        const overBudget = Boolean(usage && capacity &&
          capacity.reservePaise > usage.limitPaise-usage.spentPaise-usage.reservedPaise)
        const pendingRetry = Boolean(reservations[l.id])
        const exhausted = capacity?.remaining===0
        const revoking = confirmRevoke===l.id
        const status = statusOf(l)
        return <li key={l.id}>
          <div><strong>{l.name}</strong><div className="muted">Expires {new Date(l.expiresAt).toLocaleString()}{l.mock ? ' · QA mock':''}</div></div>
          <p className="record-status">{status}</p>
          {canReserve && <div className="demo-link-action">
            {capacity && <p className="muted">{exhausted ? 'Mock session allowance exhausted.' :
              capacity.remaining + (capacity.remaining===1 ? ' mock session left.' : ' mock sessions left.')}
              {overBudget && ' Insufficient mock budget for this reservation. Refresh usage after a session settles.'}</p>}
            <button type="button" className="button secondary"
              disabled={busy || revoking || status!=='available' || usage?.stopped || (!pendingRetry && (exhausted || overBudget))}
              onClick={()=>control('start',l.id)}>{pendingRetry && operation!==l.id ? 'Retry mock reservation' : 'Reserve mock session'}</button>
            <DemoFeedback value={feedback[l.id]} />
          </div>}
          <div className="demo-link-action demo-revoke">
            <button type="button" className="button secondary" disabled={busy || l.revoked || status==='expired'}
              aria-expanded={revoking} onClick={event=>{
                revokeTrigger.current = event.currentTarget
                setConfirmRevoke(l.id)
              }}>Revoke</button>
            {revoking && <div className="profile-form" role="group" aria-label={'Revoke link for '+l.name}>
              <p>Permanently disable this share link for {l.name}?</p>
              <div className="action-row demo-actions">
                <button ref={keepLink} type="button" className="button secondary" disabled={busy}
                  onClick={()=>{setConfirmRevoke('');revokeTrigger.current?.focus()}}>Keep link</button>
                <button type="button" className="button secondary demo-destructive" disabled={busy}
                  onClick={()=>void perform('revoke:'+l.id,'Revoking link…',async()=>{
                    await rpc('revoke_demo_link',{target:l.id})
                    setConfirmRevoke('');report('revoke:'+l.id,'Link revoked.');reload(v=>v+1)
                  })}>Confirm revocation</button>
              </div>
            </div>}
            <DemoFeedback value={feedback['revoke:'+l.id]} />
          </div>
        </li>
      })}</ul>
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
        <div className="choices demo-actions">
          <button className="button secondary" disabled={busy || usage.stopped} onClick={()=>control('stop_all')}>Emergency stop</button>
          <button className="button secondary" disabled={busy} onClick={()=>control('status')}>Refresh usage</button>
          {import.meta.env.DEV && <>
            <button className="button secondary" disabled={busy || !usage.stopped} onClick={()=>control('resume_mock')}>Resume mocks</button>
            <button className="button secondary" disabled={busy || usage.active?.state!=='active'} onClick={()=>control('end')}>End mock session</button>
          </>}
        </div>
      </>}
      <DemoFeedback value={feedback.usage} />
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
