import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

type Agent = {id:string; environment:string; provider_agent_ref:string; provider_published_revision:string|null;
  model_config:{mode?:string; configuration?:string|null}}
type Result = {agents:Agent[];personality:string;cloudReadonly:boolean}

async function invoke(db: SupabaseClient, body: Record<string,unknown>) {
  const {data,error} = await db.functions.invoke('agent-management',{body})
  if (error) {
    const payload = await error.context?.json?.().catch(() => null)
    throw Object.assign(new Error(payload?.error || error.message), { retryable: payload?.needsReconciliation !== false })
  }
  return data
}

export function AgentManagement({db,business}:{db:SupabaseClient;business:string}) {
  const [catalog,setCatalog] = useState<Result>()
  const [agent,setAgent] = useState('')
  const [environment,setEnvironment] = useState('demo')
  const [personality,setPersonality] = useState('Warm, cheerful and professional')
  const [mode,setMode] = useState('realtime')
  const [configuration,setConfiguration] = useState('')
  const [workflow,setWorkflow] = useState('')
  const [busy,setBusy] = useState(false)
  const [status,setStatus] = useState('')
  const [reload,setReload] = useState(0)
  const [retry,setRetry] = useState<{body:string;key:string}>()
  useEffect(() => {
    let active = true
    invoke(db,{action:'list',business}).then((list:Result) => {
      if (active) { setCatalog(list); setPersonality(list.personality) }
    }).catch(e => { if (active) setStatus(e.message) })
    return () => { active=false }
  },[db,business,reload])
  const agents = catalog?.agents.filter(a => a.environment===environment) ?? []
  function selectAgent(id:string) {
    setAgent(id)
    const selected = agents.find(a => a.id===id)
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
    try {
      const result = await invoke(db,{...command,key})
      setStatus(`Workflow ${result.workflow} · ${result.status}, version ${result.version}.`)
      setAgent(result.agent)
      setReload(n=>n+1)
      setRetry(undefined)
    } catch (e) {
      if (e instanceof Error && 'retryable' in e && !e.retryable) setRetry(undefined)
      setStatus(e instanceof Error ? e.message : 'Request failed.')
    }
    finally { setBusy(false) }
  }
  return <section className="panel section profile-form">
    <h2>{catalog?.cloudReadonly ? 'Dograh workflow management' : 'Mock workflow management'}</h2>
    <p>{catalog?.cloudReadonly ? 'Cloud access is read-only. Link or refresh an existing workflow.' : 'Uses the latest reviewed business profile. Publishing affects the local mock only.'}</p>
    <fieldset disabled={busy || !catalog} className="profile-form">
      <label>Environment<select value={environment} onChange={e=>{setEnvironment(e.target.value); selectAgent('')}}>
        <option value="demo">Demo</option><option value="production">Production configuration</option></select></label>
      <label>Workflow<select value={agent} onChange={e=>selectAgent(e.target.value)}><option value="">Choose a workflow</option>
        {agents.map(a=><option key={a.id} value={a.id}>Workflow {a.provider_agent_ref} · published revision {a.provider_published_revision ?? 'none'}</option>)}</select></label>
      <label>Business personality<select value={personality} onChange={e=>setPersonality(e.target.value)}>
        {['Warm, cheerful and professional','Bubbly and playful','Calm and patient'].map(p=><option key={p}>{p}</option>)}</select></label>
      <label>Voice architecture<select value={mode} onChange={e=>setMode(e.target.value)}>
        <option value="realtime">Native Live API</option><option value="pipeline">Modular STT–LLM–TTS</option></select></label>
      <label>Model configuration UUID (optional)<input value={configuration} onChange={e=>setConfiguration(e.target.value)} /></label>
      <div className="choices">{[['create','Create from template'],['duplicate','Duplicate'],['update','Save draft'],['publish','Publish saved draft'],['refresh','Refresh status']].map(([action,label])=>
        <button className="button secondary" key={action} disabled={(action!=='create' && !agent) || (catalog?.cloudReadonly && action!=='refresh')} onClick={()=>run(action)}>{label}</button>)}</div>
      <label>Unmapped workflow ID<input type="number" min="1" value={workflow} onChange={e=>setWorkflow(e.target.value)} /></label>
      <button className="button secondary" disabled={!workflow} onClick={()=>run('link')}>Link existing workflow</button>
    </fieldset>
    <p role="status">{status || (!catalog ? 'Loading workflow settings…' : '')}</p>
  </section>
}
