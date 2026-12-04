import { useEffect, useState } from 'react'
import { NavLink, useParams } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'

const sections = [
  ['','Overview'], ['calls','Call history'], ['leads','Leads'], ['appointments','Appointments'], ['reports','Reports'],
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

function ReportResults({result,timezone}:{result:Results;timezone:string}) {
  const time = new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short',timeZone:timezone})
  if (result.kind==='metrics') {
    const m=result.metrics
    if (!m.calls) return <p>No verified production calls in this period.</p>
    return <>
      <dl className="faq">
        <div><dt>Verified calls</dt><dd>{m.calls}</dd></div>
        <div><dt>Recorded call duration</dt><dd>{m.seconds===null?'Unavailable':(m.seconds/60).toFixed(1)+' minutes'} · {m.measuredCalls} measured calls</dd></div>
        <div><dt>Authorized leads</dt><dd>{m.leads}</dd></div>
        <div><dt>Confirmed or completed appointments from these calls</dt><dd>{m.appointments}</dd></div>
      </dl>
      <h2>Call outcomes</h2>
      <ul className="rows">{Object.entries(m.outcomes).map(([outcome,count])=><li key={outcome}>{outcome.replaceAll('_',' ')} <span>{count}</span></li>)}</ul>
    </>
  }
  if (!result.rows.length) return <p>No verified records in this period.</p>
  if (result.kind==='calls') return <div className="profile-form">{result.rows.slice(0,pageSize).map(call=>{
    const latest = call.call_analyses.reduce<{summary:string;revision:number}|undefined>(
      (best,current)=>!best || current.revision>best.revision ? current : best,undefined)
    return <article className="panel section" key={call.id}>
      <h2>{time.format(new Date(call.started_at))}</h2>
      <p>{call.channel} · {call.status} · {call.outcome.replaceAll('_',' ')} · {call.duration_seconds===null?'Duration unavailable':call.duration_seconds+' sec'}</p>
      <p>{latest?.summary ?? 'No reviewed summary available.'}</p>
    </article>
  })}</div>
  if (result.kind==='leads') return <ul className="rows">{result.rows.slice(0,pageSize).map(lead=><li key={lead.id}>
    <div>{lead.contact_name ?? 'Unnamed lead'}<br />{[lead.contact_email,lead.contact_phone].filter(Boolean).join(' · ')}</div>
    <span>{lead.qualification.replaceAll('_',' ')} · {lead.follow_up_status}<br />{time.format(new Date(lead.created_at))}</span>
  </li>)}</ul>
  return <ul className="rows">{result.rows.slice(0,pageSize).map(a=><li key={a.id}><strong>{a.service}</strong>
    <span>{time.format(new Date(a.starts_at))} · {a.status}</span></li>)}</ul>
}

function Report({db,tenant,section}:{db:SupabaseClient;tenant:Tenant;section:string}) {
  const [from,setFrom]=useState('')
  const [to,setTo]=useState('')
  const [page,setPage]=useState(0)
  const [result,setResult]=useState<Results>()
  const [error,setError]=useState('')
  const invalid=Boolean(from && to && from>to)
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
  return <section className="panel section profile-form">
    <h2>{title} · {tenant.name}</h2>
    <div className="choices">
      <label>From (UTC)<input type="date" value={from} onChange={e=>{setFrom(e.target.value);reset()}} /></label>
      <label>Through (UTC)<input type="date" value={to} onChange={e=>{setTo(e.target.value);reset()}} /></label>
    </div>
    <p className="muted">Displayed times use {tenant.timezone}.</p>
    {invalid ? <p role="alert">Select an end date on or after the start date.</p> : error ? <p className="feedback error" role="alert">{error}</p> :
      result ? <ReportResults result={result} timezone={tenant.timezone} /> : <p className="feedback" role="status">Loading activity…</p>}
    {result && result.kind!=='metrics' && <div className="choices">
      <button className="button secondary" disabled={page===0} onClick={()=>reset(page-1)}>Previous</button>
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
    <h1>Client portal</h1>
    {error ? <p className="feedback error" role="alert">Could not load businesses.</p> : !businesses ? <p className="feedback" role="status">Loading businesses…</p> :
      !tenant ? <p>No active business membership.</p> : <>
        <nav className="choices" aria-label="Client reports">{sections.map(([key,label])=>
          <NavLink className="button secondary" end key={key} to={key?'/portal/'+key:'/portal'}>{label}</NavLink>)}</nav>
        {businesses.length>1 && <label>Business <select value={tenant.id} onChange={e=>setSelected(e.target.value)}>
          {businesses.map(b=><option value={b.id} key={b.id}>{b.name}</option>)}</select></label>}
        {sections.some(([key])=>key===section) ? <Report key={tenant.id+section} db={db} tenant={tenant} section={section} /> : <p>Report unavailable.</p>}
      </>}
  </>
}
