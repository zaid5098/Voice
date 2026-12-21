import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { dograhCloud, draft, manage, personalities, uuid, workflowId } from './workflow.ts'
import type { Draft, Workflow } from './workflow.ts'
import { dograhRead, readApprovals } from '../_shared/dograh-read.ts'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}})
const headers = {
  'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info',
  'Access-Control-Allow-Methods':'POST,OPTIONS','Cache-Control':'no-store',
}
const reply = (body: unknown, status=200) => Response.json(body,{status,headers})

// Persist the simulated provider separately from the trusted local agent mapping.
function mockTransport(business: string, environment: string, onMutation: () => void): typeof fetch {
  async function read(id: number): Promise<Workflow> {
    const {data,error} = await db.from('mock_workflows').select('*').eq('id',id)
      .eq('business_id',business).eq('environment',environment).maybeSingle()
    if (error) throw new Error('Mock workflow lookup failed.')
    if (!data) throw new Error('Workflow unavailable for this business and environment.')
    return {...data.definition,id:data.id,workflow_uuid:data.workflow_uuid,version_number:data.version_number,version_status:data.version_status}
  }
  async function create(definition: Partial<Draft>) {
    onMutation()
    const {data,error} = await db.from('mock_workflows').insert({business_id:business,environment,definition}).select('id').single()
    if (error) throw new Error('Mock create failed.')
    return Response.json(data)
  }
  return async (url, init) => {
    const path = new URL(String(url)).pathname.slice('/api/v1/workflow/'.length)
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    if (path==='create/definition' && init?.method==='POST') return create(body)
    const [first,last] = path.split('/')
    if (first==='fetch' && init?.method==='GET') return Response.json(await read(workflowId(Number(last))))
    const id = workflowId(Number(first))
    const prior = await read(id)
    if (last==='duplicate' && init?.method==='POST') return create({
      name:prior.name, workflow_definition:prior.workflow_definition, workflow_configurations:prior.workflow_configurations,
    })
    const publish = last==='publish' && init?.method==='POST'
    if (!publish && (init?.method!=='PUT' || last)) return new Response(null,{status:405})
    const fields = publish ? {version_status:'published'} : {
      definition:body,version_status:'draft',version_number:prior.version_number + Number(prior.version_status==='published'),
    }
    onMutation()
    const {error} = await db.from('mock_workflows').update(fields).eq('id',id).eq('business_id',business)
      .eq('environment',environment).select('id').single()
    if (error) throw new Error('Mock workflow write failed.')
    return Response.json({id})
  }
}

const qaPort = Deno.env.get('VOICE_QA_EDGE_PORT')
Deno.serve(qaPort ? {hostname:'127.0.0.1',port:Number(qaPort)} : {},async req => {
  if (req.method==='OPTIONS') return new Response(null,{headers})
  if (req.method!=='POST') return reply({error:'POST required.'},405)
  const token = req.headers.get('Authorization')?.match(/^Bearer (\S+)$/i)?.[1]
  if (!token) return reply({error:'Sign in required.'},401)
  const {data:{user},error:authError} = await db.auth.getUser(token)
  if (authError || !user) return reply({error:'Session invalid.'},401)
  const {data:admin,error:roleError} = await db.from('agency_roles').select('role').eq('user_id',user.id).maybeSingle()
  if (roleError) return reply({error:'Authorization check unavailable.'},503)
  if (admin?.role!=='admin') return reply({error:'Agency administrator required.'},403)
  let input
  try { input = await req.json() } catch { return reply({error:'Invalid JSON.'},400) }
  if (!input || typeof input !== 'object' || !uuid.test(input.business)) return reply({error:'Invalid business.'},400)
  const {business,action,environment,key,agent,personality,mode,configuration,workflow} = input
  const transportMode = Deno.env.get('DOGRAH_MANAGEMENT_MODE') || 'disabled'
  const cloud = transportMode === 'read-only-link'
  const account = cloud ? Deno.env.get('DOGRAH_ACCOUNT_REF') ?? '' : 'local'
  const apiKey = cloud ? Deno.env.get('DOGRAH_API_KEY') ?? '' : ''
  if ((!cloud && transportMode!=='mock') || (cloud && (!/^[1-9][0-9]*$/.test(account)
      || !Number.isSafeInteger(Number(account)) || !apiKey.trim())))
    return reply({error:'Workflow service is disabled or its backend configuration is incomplete.'},503)
  const providerName = cloud ? 'dograh' : 'dograh_mock'
  if (action==='list') {
    const [agents,b] = await Promise.all([
      db.from('agents').select('id,environment,provider_agent_ref,provider_workflow_uuid,provider_published_revision,model_config,demo_links(count)')
        .eq('business_id',business).eq('provider',providerName).eq('provider_account_ref',account).order('created_at'),
      db.from('businesses').select('voice_personality').eq('id',business).single(),
    ])
    if (agents.error || b.error) return reply({error:'Business workflows unavailable.'},404)
    if (cloud) return reply({mode:'read-only-link',personality:b.data.voice_personality,
      agents:agents.data.map(({demo_links, ...mapping})=>({
        ...mapping,status:'mapped',version:mapping.provider_published_revision,
        linked:Boolean(demo_links[0]?.count),
      }))})
    const workflows=agents.data.length ? await db.from('mock_workflows').select('id,workflow_uuid,version_status,version_number')
      .eq('business_id',business).in('id',agents.data.map(agent=>agent.provider_agent_ref)) : null
    if (workflows?.error) return reply({error:'Mock workflow status unavailable.'},503)
    return reply({mode:'mock',personality:b.data.voice_personality,agents:agents.data.map(agent=>{
      const current=workflows?.data.find(item=>item.workflow_uuid===agent.provider_workflow_uuid
        && String(item.id)===agent.provider_agent_ref)
      const {demo_links,...mapping}=agent
      return {...mapping,version:current?.version_number,status:current?.version_status ?? 'missing',linked:Boolean(demo_links[0]?.count)}
    })})
  }
  if (!['create','duplicate','link','update','refresh','publish'].includes(action) || !uuid.test(key)
    || !['demo','production'].includes(environment)
    || (!['create','link'].includes(action) && !uuid.test(agent))
    || (action==='link' && (!Number.isSafeInteger(workflow) || workflow<1))
    || (mode!==undefined && !['realtime','pipeline'].includes(mode))
    || (personality!==undefined && !personalities.includes(personality))
    || (configuration!=null && !uuid.test(configuration))) return reply({error:'Invalid workflow operation or settings.'},400)

  if (cloud && !['link','refresh'].includes(action)) return reply({error:'Manage the workflow in Dograh.'},403)
  const command = {business,action,environment,key,agent,personality,mode,configuration,workflow,provider:providerName,account}
  const {data:ctx,error} = await db.rpc('begin_workflow_operation',{actor_id:user.id,command})
  if (error) return reply({error:error.code==='P0002'?'Reviewed profile or matching agent unavailable.':error.message},409)
  if (ctx.state==='done') return reply(ctx.result)
  if (ctx.state!=='reserved') return reply({error:ctx.result?.error ?? 'Operation pending. Reconcile before retrying.'},409)

  let mutated = false
  try {
    if (cloud) {
      const approvals = readApprovals(Deno.env.get('DOGRAH_APPROVED_WORKFLOWS') ?? '[]')
      const approval = approvals.get(action==='link' ? workflow : Number(ctx.workflow))
      if (!approval || approval.business!==business || approval.environment!==environment || approval.profile!==ctx.profile
        || (action==='refresh' && (ctx.uuid!==approval.workflowUuid || ctx.settings?.definition!==approval.definition
          || ctx.settings?.modelRevision!==approval.modelRevision || ctx.settings?.configuration!==approval.configuration)))
        throw new Error('No current workflow approval for this business, profile and environment.')
      const confirmed = await dograhRead(apiKey,Number(account)).verifyWorkflow(approval)
      const {data,error} = await db.rpc('finish_dograh_link',{
        op:key,profile_id_arg:ctx.profile,confirmed,
        settings:{mode:approval.mode,configuration:approval.configuration,personality:ctx.personality,
          definition:approval.definition,modelRevision:approval.modelRevision},
      })
      if (error) throw new Error('Mapping could not be confirmed. Check the workflow approval and existing mappings.')
      return reply(data)
    }
    const editing = ['create','update','duplicate'].includes(action)
    const settings = {
      personality:editing ? personality ?? ctx.personality : ctx.settings?.personality ?? ctx.personality,
      mode:(editing && mode) || ctx.settings?.mode || 'realtime',
      configuration:editing && configuration !== undefined ? configuration : ctx.settings?.configuration ?? null,
    }
    const body = draft({...settings,environment,facts:ctx.facts,runtime:'simulation'})
    const provider = dograhCloud('local-mock',mockTransport(business,environment,()=>{ mutated=true }))
    const result = await manage(provider,action,body,
      action==='link' ? workflow : Number(ctx.workflow),ctx.uuid)
    const prompt = body.workflow_definition.nodes[0].data.prompt
    const {data,error} = await db.rpc('finish_workflow_operation',{
      op:key,profile_id_arg:ctx.profile,confirmed:{id:result.id,workflow_uuid:result.workflow_uuid,
        version_status:result.version_status,version_number:result.version_number},
      prompt:action==='link'?'':prompt,settings,
    })
    if (error) throw new Error('Mapping could not be confirmed. Inspect the operation before retrying.')
    return reply(data)
  } catch (e) {
    const error = e instanceof Error ? e.message : 'Workflow operation failed.'
    await db.from('workflow_operations').update({state:mutated?'uncertain':'failed',result:{error}}).eq('id',key).eq('state','pending')
    return reply({error,needsReconciliation:mutated},409)
  }
})
