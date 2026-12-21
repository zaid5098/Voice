import { useEffect, useState } from 'react'
import { FunctionsFetchError } from '@supabase/supabase-js'
import type { SupabaseClient } from '@supabase/supabase-js'

type Agent = {id:string; environment:string; provider_agent_ref:string; provider_published_revision:string|null;
  status?:string; version?:number|string; linked?:boolean; model_config:{mode?:string; personality?:string; configuration?:string|null}}
type Result = {agents:Agent[];personality:string;mode?:'mock'|'read-only-link'}

async function invoke(db: SupabaseClient, body: Record<string,unknown>) {
  const {data,error} = await db.functions.invoke('agent-management',{body})
  if (error) {
    const payload = await error.context?.json?.().catch(() => null)
    const unavailable = error instanceof FunctionsFetchError || error.context?.status===404 || error.context?.status>=500
    const message = unavailable ? 'The workflow service is disabled or unreachable.' :
      error.context?.status===401 || error.context?.status===403 ? 'Workflow access could not be authorized.' :
        payload?.error || 'The workflow request failed.'
    throw Object.assign(new Error(message), { unavailable, retryable: payload?.needsReconciliation !== false })
  }
  return data
}

export function AgentManagement({db,business,reviewed,archived}:{db:SupabaseClient;business:string;reviewed:boolean;archived:boolean}) {
  const [catalog,setCatalog] = useState<Result>()
  const [agent,setAgent] = useState('')
  const [environment,setEnvironment] = useState('demo')
  const [personality,setPersonality] = useState('Warm, cheerful and professional')
  const [mode,setMode] = useState('realtime')
  const [configuration,setConfiguration] = useState('')
  const [workflow,setWorkflow] = useState('')
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  const [failure,setFailure] = useState('')
  const [catalogError,setCatalogError] = useState('')
  const [reload,setReload] = useState(0)
  const [retry,setRetry] = useState<{body:string;key:string}>()
  useEffect(() => {
    let active = true
    invoke(db,{action:'list',business}).then((list:Result) => {
      if (active) { setCatalog(list); setCatalogError(''); setPersonality(list.personality) }
    }).catch(e => { if (active) { setCatalog(undefined); setCatalogError(e.message) } })
    return () => { active=false }
  },[db,business,reload])
  const agents = catalog?.agents.filter(a => a.environment===environment) ?? []
  const selected = agents.find(a=>a.id===agent)
  const settingsValid=!configuration.trim() || /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(configuration.trim())
  const cloud = catalog?.mode==='read-only-link'
  const loading=!catalog && !catalogError
  function disabled(action:string) {
    if (action==='create') return !settingsValid
    if (!selected || selected.status==='missing') return true
    if (action==='publish') return selected.linked || selected.status!=='draft'
    if (action==='update' && selected.linked) return true
    return ['duplicate','update'].includes(action) && !settingsValid
  }
  const linkValid = /^[1-9][0-9]*$/.test(workflow) && Number.isSafeInteger(Number(workflow))
  function selectAgent(id:string) {
    setAgent(id)
    const selected = agents.find(a => a.id===id)
    setPersonality(selected?.model_config.personality ?? catalog?.personality ?? 'Warm, cheerful and professional')
    setMode(selected?.model_config.mode ?? 'realtime')
    setConfiguration(selected?.model_config.configuration ?? '')
  }
  async function run(action:string) {
    const editing = ['create','update','duplicate'].includes(action)
    const command = {business,environment,action,...(!['create','link'].includes(action) && {agent}),
      ...(editing && {personality,mode,configuration:configuration.trim() || null}),
      ...(action==='link' && {workflow:Number(workflow)})}
    const body = JSON.stringify(command)
    const key = retry?.body===body ? retry.key : crypto.randomUUID()
    setRetry({body,key})
    setBusy(true)
    setStatus('')
    setFailure('')
    try {
      const result = await invoke(db,{...command,key})
      setStatus(`Workflow ${result.workflow} · ${result.status}, version ${result.version}.`)
      setAgent(result.agent)
      setReload(n=>n+1)
      setRetry(undefined)
    } catch (e) {
      if (e instanceof Error && 'retryable' in e && !e.retryable) setRetry(undefined)
      if (e instanceof Error && 'unavailable' in e && e.unavailable) {
        setCatalog(undefined)
        setCatalogError(e.message)
      } else setFailure(e instanceof Error ? e.message : 'Request failed.')
    }
    finally { setBusy(false) }
  }
  return <section className="panel section profile-form" id="business-workflows">
    <h2>Workflow management</h2>
    {catalogError ? <div className="profile-form">
      <p className="feedback" role="status">{catalogError}</p>
      <button className="button secondary" onClick={()=>{setCatalogError('');setReload(n=>n+1)}}>Check availability</button>
    </div> : loading ? <p className="feedback" role="status">Checking workflow availability…</p> :
      cloud ? <p className="feedback">Link or verify a reviewed Dograh workflow. Edit and publish it in Dograh. Live voice is disabled.</p> :
        <p className="feedback">Private QA mock · changes affect the simulated workflow only. No provider requests or audio calls are made.</p>}
    {archived && <p className="muted">Restore this business to enable workflow actions.</p>}
    {!reviewed && <p className="muted">Save a reviewed profile revision to enable workflow actions.</p>}
    {catalog && !selected && <p className="muted">{agents.length ? 'Choose a workflow to enable actions for that workflow.' : 'No workflows are mapped to this environment.'}</p>}
    {!cloud && selected?.linked && <p className="muted">This workflow has a share link. Duplicate it before editing or publishing.</p>}
    {selected?.status==='missing' && <p className="feedback error">The local mock workflow is missing. Review its mapping before making changes.</p>}
    {selected?.status==='published' && !selected.linked && <p className="muted">Already published. Save a new draft to make further changes.</p>}
    {!settingsValid && <p className="feedback error">Enter a model configuration UUID or leave it blank.</p>}
    <fieldset disabled={busy || (!cloud && catalog?.mode!=='mock') || !reviewed || archived} className="profile-form" aria-label="Workflow actions">
      <label>Environment<select value={environment} onChange={e=>{setEnvironment(e.target.value); selectAgent('')}}>
        <option value="demo">Demo</option><option value="production">Production configuration</option></select></label>
      <label>Workflow<select aria-label="Workflow" value={agent} onChange={e=>selectAgent(e.target.value)}><option value="">Choose a workflow</option>
        {agents.map(a=><option key={a.id} value={a.id}>Workflow {a.provider_agent_ref} · {a.status ?? 'unknown'}{a.version ? ' v'+a.version : ''}</option>)}</select></label>
      {!cloud && <><label>Business personality<select value={personality} onChange={e=>setPersonality(e.target.value)}>
        {['Warm, cheerful and professional','Bubbly and playful','Calm and patient'].map(p=><option key={p}>{p}</option>)}</select></label>
      <label>Voice architecture<select value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="realtime">Native Live API</option><option value="pipeline">Modular STT–LLM–TTS</option></select></label>
      <label>Model configuration UUID (optional)<input value={configuration} onChange={e=>setConfiguration(e.target.value)} /></label>
      <div className="choices">{[['create','Create from template'],['duplicate','Duplicate'],['update','Save draft'],['publish','Publish saved draft']].map(([action,label])=>
        <button className="button secondary" key={action} disabled={disabled(action)} onClick={()=>run(action)}>{label}</button>)}
        <button className="button secondary" disabled={disabled('refresh')} onClick={()=>run('refresh')}>Refresh status</button>
      </div></>}
      {cloud && <button className="button secondary" disabled={!selected} onClick={()=>run('refresh')}>Verify mapped revision</button>}
      <label>Unmapped workflow ID<input type="number" min="1" value={workflow} onChange={e=>setWorkflow(e.target.value)} /></label>
      <button className="button secondary" disabled={!linkValid} onClick={()=>run('link')}>Link existing workflow</button>
    </fieldset>
    {busy && <p className="feedback" role="status">Updating workflow…</p>}
    {failure && <p className="feedback error" role="alert">{failure}</p>}
    {status && <p className="feedback success" role="status">{status}</p>}
  </section>
}
