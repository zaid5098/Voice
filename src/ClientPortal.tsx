import { useEffect, useState } from 'react'
import { Activity, CalendarClock, ChartNoAxesCombined, Clock, Contact, LayoutList, Phone } from 'lucide-react'
import { NavLink, useParams } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'

const sections = [
  ['','Overview',Activity], ['calls','Call history',Phone], ['leads','Leads',Contact], ['appointments','Appointments',CalendarClock], ['reports','Reports',ChartNoAxesCombined],
] as const
const pageSize = 20
type Tenant = {id:string;name:string;timezone:string}
type Call = {
  id:string; started_at:string; duration_seconds:number|null; channel:string; status:string; outcome:string
  call_analyses: {summary:string; revision:number}[]
}
type Lead = {id:string;contact_name:string|null;contact_phone:string|null;contact_email:string|null;qualification:string;follow_up_status:string;created_at:string}
type Appointment = {id:string;service:string;status:string;starts_at:string}
type Metrics = {calls:number;measuredCalls:number;seconds:number|null;leads:number;appointments:number;outcomes:Record<string,number>}
type Results = {kind:'calls';rows:Call[]} | {kind:'leads';rows:Lead[]} | {kind:'appointments';rows:Appointment[]} | {kind:'metrics';metrics:Metrics}

async function load(db:SupabaseClient, tenant:string, section:string, from:string, to:string, page:number):Promise<Results> {
  const range = [page*pageSize, (page+1)*pageSize] as const
  if (section==='calls') {
    const {data,error} = await db.from('sessions').select('id,started_at,duration_seconds,channel,status,outcome,call_analyses(summary,revision)')
      .eq('business_id',tenant).gte('started_at',from).lt('started_at',to).order('started_at',{ascending:false}).order('id').range(...range)
    if (error) throw error
    return {kind:'calls',rows:data}
  }
  if (section==='leads') {
    const {data,error} = await db.from('leads').select('id,contact_name,contact_phone,contact_email,qualification,follow_up_status,created_at')
      .eq('business_id',tenant).gte('created_at',from).lt('created_at',to).order('created_at',{ascending:false}).order('id').range(...range)
    if (error) throw error
    return {kind:'leads',rows:data}
  }
  if (section==='appointments') {
    const {data,error} = await db.from('appointment_details').select('id,service,status,starts_at')
      .eq('business_id',tenant).gte('starts_at',from).lt('starts_at',to).order('starts_at').order('id').range(...range)
    if (error) throw error
    return {kind:'appointments',rows:data}
  }
  const {data,error} = await db.rpc('client_report',{target:tenant,from_time:from,to_time:to})
  if (error) throw error
  return {kind:'metrics',metrics:data}
}

function localTime(timezone:string) {
  try { return new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:timezone}) }
  catch { return new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'}) }
}

function ReportResults({result,time}:{result:Results;time:Intl.DateTimeFormat}) {
  if (result.kind==='metrics') {
    const m=result.metrics
    if (!m.calls) return <div className="empty-state"><LayoutList size={24} aria-hidden="true" /><h2>No verified production calls in this period</h2>
      <p>Reports appear after verified activity is received. Choose another date range to check earlier calls.</p></div>
    const metrics = [
      {label:'Verified calls',value:m.calls,icon:Phone},
      {label:'Recorded minutes',value:m.seconds===null ? 'Unavailable' : (m.seconds/60).toFixed(1),icon:Clock,
        note:m.measuredCalls+' calls with a recorded duration'},
      {label:'Authorized leads from calls',value:m.leads,icon:Contact},
      {label:'Confirmed or completed appointments',value:m.appointments,icon:CalendarClock},
    ]
    const outcomes=Object.entries(m.outcomes).sort((a,b)=>b[1]-a[1] || a[0].localeCompare(b[0]))
    return <>
      <dl className="metric-grid portal-metrics">{metrics.map(({label,value,icon:Icon,note})=><div className="panel metric" key={label}>
        <dt><Icon size={16} aria-hidden="true" />{label}</dt><dd>{value}</dd>{note && <dd className="metric-note">{note}</dd>}
      </div>)}</dl>
      <section className="outcomes">
        <h2>Call outcomes</h2>
        <ul className="outcome-chart">{outcomes.map(([outcome,count])=><li key={outcome}>
          <div><span>{outcome.replaceAll('_',' ')}</span><strong>{count}</strong></div>
          <div className="chart-track" aria-hidden="true"><span style={{width:(100*count/m.calls)+'%'}} /></div>
        </li>)}</ul>
      </section>
      <section className="outcomes">
        <h2>Call duration coverage</h2>
        <div className="outcome-chart">
          <p className="muted">{m.measuredCalls} of {m.calls} verified calls have a recorded duration.</p>
          <div className="chart-track" aria-hidden="true"><span style={{width:(100*m.measuredCalls/m.calls)+'%'}} /></div>
        </div>
      </section>
    </>
  }
  if (!result.rows.length) {
    const messages={
      calls:['No verified calls found','Only calls verified by the provider appear here.'],
      leads:['No authorized leads found','Leads appear after authorization and a verified production call.'],
      appointments:['No appointments found','This view shows confirmed, completed or cancelled appointment records linked to verified calls.'],
    }
    const [title,help]=messages[result.kind]
    return <div className="empty-state"><LayoutList size={24} aria-hidden="true" /><h2>{title}</h2><p>{help} Try adjusting the date range.</p></div>
  }
  if (result.kind==='calls') return <div className="profile-form">{result.rows.slice(0,pageSize).map(call=>{
    const latest = call.call_analyses.reduce<{summary:string;revision:number}|undefined>(
      (best,current)=>!best || current.revision>best.revision ? current : best,undefined)
    return <article className="panel section" key={call.id}>
      <h2>{time.format(new Date(call.started_at))}</h2>
      <div className="profile-status"><span className="record-status">{call.channel}</span><span className="record-status">{call.status}</span>
        <span className="record-status">{call.outcome.replaceAll('_',' ')}</span>
        <span className="record-status">{call.duration_seconds===null?'Duration unavailable':call.duration_seconds+' sec'}</span></div>
      <p>{latest?.summary ?? 'No reviewed summary available.'}</p>
    </article>
  })}</div>
  if (result.kind==='leads') return <ul className="portal-records">{result.rows.slice(0,pageSize).map(lead=><li key={lead.id}>
    <div><strong>{lead.contact_name ?? 'Unnamed lead'}</strong><p className="muted">{[lead.contact_email,lead.contact_phone].filter(Boolean).join(' · ') || 'Contact details unavailable'}</p></div>
    <span className="record-status">{lead.qualification.replaceAll('_',' ')} · {lead.follow_up_status.replaceAll('_',' ')}</span>
    <span className="muted">{time.format(new Date(lead.created_at))}</span>
  </li>)}</ul>
  return <ul className="portal-records">{result.rows.slice(0,pageSize).map(a=><li key={a.id}><strong>{a.service}</strong>
    <span className="record-status">{a.status}</span><span className="muted">{time.format(new Date(a.starts_at))}</span></li>)}</ul>
}

function Report({db,tenant,section}:{db:SupabaseClient;tenant:Tenant;section:string}) {
  const [from,setFrom]=useState('')
  const [to,setTo]=useState('')
  const [page,setPage]=useState(0)
  const [result,setResult]=useState<Results>()
  const [error,setError]=useState('')
  const invalid=Boolean((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) ||
    (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) || (from && to && from>to))
  useEffect(()=>{
    if (invalid) return
    let current=true
    const end=to ? new Date(Date.parse(to)+86400000).toISOString() : '9999-12-31T00:00:00Z'
    void load(db,tenant.id,section,from || '1970-01-01T00:00:00Z',end,page).then(data=>{
      if(current) setResult(data)
    }).catch(()=>{if(current) setError('Could not load verified activity.')})
    return ()=>{current=false}
  },[db,tenant.id,section,from,to,page,invalid])
  function reset(nextPage=0) { setPage(nextPage);setResult(undefined);setError('') }
  const title=sections.find(([key])=>key===section)?.[1]
  const time=localTime(tenant.timezone)
  const shownZone=time.resolvedOptions().timeZone
  return <section className="panel section profile-form">
    <h2>{title} · {tenant.name}</h2>
    <div className="report-filters">
      <label>From (UTC)<input type="date" value={from} onChange={e=>{setFrom(e.target.value);reset()}} /></label>
      <label>Through (UTC)<input type="date" value={to} onChange={e=>{setTo(e.target.value);reset()}} /></label>
      <button className="button secondary" disabled={!from && !to} onClick={()=>{setFrom('');setTo('');reset()}}>Clear dates</button>
    </div>
    <p className="muted">Times shown in {shownZone}. Date filters use UTC and include the through date.
      {section==='reports' || !section ? ' Lead and appointment totals follow the dates of their associated calls.' : ''}</p>
    {invalid ? <p role="alert">Enter valid dates with the end date on or after the start date.</p> : error ? <p className="feedback error" role="alert">{error}</p> :
      result ? <ReportResults result={result} time={time} /> : <p className="feedback" role="status">Loading activity…</p>}
    {result && result.kind!=='metrics' && (page>0 || result.rows.length>pageSize) && <div className="action-row" aria-label="Pagination">
      <button className="button secondary" disabled={page===0} onClick={()=>reset(page-1)}>Previous</button>
      <span className="muted page-number">Page {page+1}</span>
      <button className="button secondary" disabled={result.rows.length<=pageSize} onClick={()=>reset(page+1)}>Next</button>
    </div>}
  </section>
}

export function ClientPortal({db}:{db:SupabaseClient}) {
  const {section=''}=useParams()
  const [businesses,setBusinesses]=useState<Tenant[]>()
  const [selected,setSelected]=useState('')
  const [error,setError]=useState(false)
  useEffect(()=>{
    let current=true
    void db.from('businesses').select('id,name,timezone').order('name').then(({data,error})=>{
      if (current) {setError(Boolean(error));setBusinesses(data ?? [])}
    })
    return ()=>{current=false}
  },[db])
  const tenant=businesses?.find(b=>b.id===selected) ?? businesses?.[0]
  return <>
    <header className="page-heading"><h1>Client portal</h1><p>View verified receptionist activity for your business.</p></header>
    {error ? <p className="feedback error" role="alert">Could not load businesses.</p> : !businesses ? <p className="feedback" role="status">Loading businesses…</p> :
      !tenant ? <section className="panel empty-state"><h2>No active business membership</h2><p>Contact your agency administrator if you need access.</p></section> : <>
        <nav className="report-nav" aria-label="Client reports">{sections.map(([key,label,Icon])=>
          <NavLink className="button secondary" end key={key} to={key?'/portal/'+key:'/portal'}><Icon size={16} aria-hidden="true" />{label}</NavLink>)}</nav>
        {businesses.length>1 && <label>Business <select value={tenant.id} onChange={e=>setSelected(e.target.value)}>
          {businesses.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></label>}
        {sections.some(([key])=>key===section) ? <Report key={tenant.id+section} db={db} tenant={tenant} section={section} /> : <p>Report unavailable.</p>}
      </>}
  </>
}
