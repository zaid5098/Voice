import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { dograhRead, positive, readApprovals } from '../_shared/dograh-read.ts'
import { receive } from './receiver.ts'

Deno.serve(async request => {
  const secret = Deno.env.get('DOGRAH_POST_CALL_SECRET')
  const account = Deno.env.get('DOGRAH_ACCOUNT_REF') ?? ''
  const apiKey = Deno.env.get('DOGRAH_API_KEY')
  if (Deno.env.get('DOGRAH_POST_CALL_MODE')!=='authorized-readonly' || !secret || secret.length<32
    || !/^[1-9][0-9]*$/.test(account) || !positive(Number(account)) || !apiKey?.trim())
    return new Response(null,{status:503})

  const db = createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth:{persistSession:false,autoRefreshToken:false} })
  const provider = dograhRead(apiKey, Number(account))
  return receive(request,{
    secret,
    async mapping(workflow) {
      const approval = readApprovals(Deno.env.get('DOGRAH_APPROVED_WORKFLOWS') ?? '[]').get(workflow)
      if (!approval || approval.environment!=='production' || !approval.reportFrom) return null
      const {data,error} = await db.from('agents').select('id')
        .eq('business_id',approval.business).eq('profile_id',approval.profile).eq('provider','dograh')
        .eq('provider_account_ref',account).eq('provider_agent_ref',String(workflow))
        .eq('provider_workflow_uuid',approval.workflowUuid).eq('provider_published_revision',String(approval.version))
        .eq('environment','production').eq('status','active').maybeSingle()
      if (error) throw error
      if (!data) return null
      await provider.verifyWorkflow(approval)
      return {...approval,reportFrom:approval.reportFrom}
    },
    findRun:provider.findRun,
    findUsage:provider.findUsage,
    async record(run, approval) {
      const {error}=await db.rpc('ingest_dograh_cloud_run',{
        account,workflow:String(run.workflow_id),workflow_uuid_arg:approval.workflowUuid,
        target:approval.business,profile:approval.profile,published:String(approval.version),
        definition:approval.definition,config:approval.configuration,model_revision:approval.modelRevision,
        run_id:String(run.id),started:run.created_at,report_from:approval.reportFrom,
        duration:run.duration,normalized_outcome:run.outcome,billed_seconds:run.billedSeconds,charge_usd:run.chargeUsd,
        analysis:run.analysis,analysis_authorization:approval.analysis?.authorizationRef ?? null,
      })
      if (error) throw error
    },
  })
})
