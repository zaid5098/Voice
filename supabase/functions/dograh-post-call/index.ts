import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { receive } from './receiver.ts'

Deno.serve(async request => {
  const secret = Deno.env.get('DOGRAH_POST_CALL_SECRET')
  const account = Deno.env.get('DOGRAH_ACCOUNT_REF')
  const apiKey = Deno.env.get('DOGRAH_API_KEY')
  if (Deno.env.get('DOGRAH_POST_CALL_MODE')!=='authorized-readonly' || !secret || secret.length<32 || !account || !apiKey)
    return new Response(null,{status:503})
  const db = createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth:{persistSession:false,autoRefreshToken:false} })
  return receive(request,{
    secret,
    async findRun(workflow,id) {
      const {data,error} = await db.from('agents').select('id').eq('provider','dograh')
        .eq('provider_account_ref',account).eq('provider_agent_ref',String(workflow)).eq('environment','production')
        .eq('status','active').maybeSingle()
      if (error) throw error
      if (!data) return null
      // Use the documented read-only runs listing. The run detail route can create artifact access tokens.
      for (let page=1;page<=3;page++) {
        const response=await fetch(`https://api.dograh.com/api/v1/workflow/${workflow}/runs?page=${page}&limit=100`,{
          headers:{'X-API-Key':apiKey},redirect:'error',signal:AbortSignal.timeout(6500),
        })
        if (!response.ok) throw new Error('Provider verification unavailable')
        const result=await response.json()
        const run=result.runs.find((item:{id:number})=>item.id===id)
        if (run) return run
        if (page>=result.total_pages) break
      }
      return null
    },
    async record(run) {
      const {error}=await db.rpc('ingest_dograh_run',{account,workflow:String(run.workflow_id),
        run_id:String(run.id),started:run.created_at,duration:run.duration})
      if (error) throw error
    },
  })
})
