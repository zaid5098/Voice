import { useEffect, useState } from 'react'
import { Archive, ArrowRight, Building2, ClipboardCheck, Plus, Users } from 'lucide-react'
import { Link, useLocation } from 'react-router'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ClientStatus, ProspectStatus } from './domain'

type Business = {id:string;name:string;timezone:string;prospect_status:ProspectStatus;client_status:ClientStatus;profile_status:string|null}
const prospectStates = ['draft','reviewed','demo_ready','shared','interested','converted','archived']
const clientStates = ['none','pilot','active','paused','closed']
export const statusLabel = (value:string) => value.replaceAll('_',' ')

export function AdminBusinesses({db,overview}:{db:SupabaseClient;overview:boolean}) {
  const [records,setRecords] = useState<Business[]>()
  const [failure,setFailure] = useState(false)
  const [attempt,setAttempt] = useState(0)
  const [search,setSearch] = useState('')
  const [stage,setStage] = useState('current')
  const [client,setClient] = useState('')
  const location=useLocation()
  useEffect(()=>{
    let current=true
    void db.rpc('admin_business_directory').then(({data,error})=>{
      if (current) {setRecords(data ?? undefined);setFailure(Boolean(error))}
    })
    return ()=>{current=false}
  },[db,attempt])
  const current = records?.filter(b=>b.prospect_status!=='archived') ?? []
  const rows = overview ? current.slice(0,5) : records?.filter(b=>{
    const statusMatches=stage==='all' || (stage==='current' ? b.prospect_status!=='archived' : b.prospect_status===stage)
    return statusMatches && (!client || b.client_status===client)
      && (b.name+' '+b.timezone).toLowerCase().includes(search.trim().toLowerCase())
  }) ?? []
  const metrics = [
    {label:'Current businesses',value:current.length,icon:Building2},
    {label:'Reviewed profiles',value:current.filter(b=>b.profile_status==='reviewed').length,icon:ClipboardCheck},
    {label:'Pilot or active clients',value:current.filter(b=>['pilot','active'].includes(b.client_status)).length,icon:Users},
    {label:'Archived businesses',value:(records?.length ?? 0)-current.length,icon:Archive},
  ]
  return <>
    {location.state?.businessNotice && <p className="feedback success" role="status">{location.state.businessNotice}</p>}
    <header className="page-heading heading-actions">
      <div><h1>{overview ? 'Agency overview':'Businesses'}</h1>
        <p>{overview ? 'See where businesses stand, review profiles and manage client access.' : 'Find and manage prospects, client businesses, and archived profiles.'}</p></div>
      <Link className="button primary" to="/admin/businesses/new"><Plus size={17} aria-hidden="true" /> Create business profile</Link>
    </header>
    {overview && records && <dl className="metric-grid">
      {metrics.map(({label,value,icon:Icon})=><div className="panel metric" key={label}>
        <dt><Icon size={17} aria-hidden="true" />{label}</dt><dd>{value}</dd>
      </div>)}
    </dl>}
    <section className="panel registry" aria-labelledby="business-directory">
      <div className="section-heading"><h2 id="business-directory">{overview ? 'Current businesses' : 'Business directory'}</h2>
        {overview ? <Link className="back" to="/admin/businesses">View directory <ArrowRight size={15} aria-hidden="true" /></Link> :
          records && <span className="muted" role="status">{rows.length} {rows.length===1 ? 'result':'results'}</span>}
      </div>
      {!overview && <div className="directory-filters">
        <label>Search businesses<input type="search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Business name or timezone" /></label>
        <label>Prospect status<select value={stage} onChange={e=>setStage(e.target.value)}>
          <option value="current">Current businesses</option><option value="all">All businesses</option>
          {prospectStates.map(state=><option key={state} value={state}>{statusLabel(state)}</option>)}
        </select></label>
        <label>Client status<select aria-label="Client status" value={client} onChange={e=>setClient(e.target.value)}>
          <option value="">Any client status</option>
          {clientStates.map(state=><option key={state} value={state}>{state==='none' ? 'No client account':state}</option>)}
        </select></label>
      </div>}
      {failure ? <div className="section profile-form"><p className="feedback error" role="alert">Could not load the business directory. Verify that workspace migration 008 has been applied.</p>
        <button className="button secondary" onClick={()=>{setFailure(false);setAttempt(v=>v+1)}}>Retry directory</button></div> :
        !records ? <p className="feedback margin-inset" role="status">Loading businesses…</p> :
          rows.length ? <ul className="business-list">{rows.map(row=><li key={row.id}>
            <Link className="record" to={'/admin/businesses/'+row.id}>
              <span className="record-icon"><Building2 size={18} aria-hidden="true" /></span>
              <span className="record-name"><strong>{row.name}</strong><small>{row.timezone}</small></span>
              <span className="business-states">
                <span className="record-status">Prospect · {statusLabel(row.prospect_status)}</span>
                {row.profile_status && <span className="record-status">Profile · {row.profile_status}</span>}
                {row.client_status!=='none' && <span className="record-status">Client · {row.client_status}</span>}
              </span>
              <ArrowRight className="directory-arrow" size={17} aria-hidden="true" />
            </Link>
          </li>)}</ul> : <div className="empty-state"><h2>{records.length===0 ? 'No business profiles yet' : 'No matching businesses'}</h2>
            <p>{records.length===0 ? 'Create a business profile to record services, hours, and answers.' : 'Open the directory or change the search and filters.'}</p>
          </div>}
    </section>
  </>
}
