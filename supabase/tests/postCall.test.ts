import { expect,it,vi } from 'vitest'
import { receive } from '../functions/dograh-post-call/receiver'
import type { ApprovedWorkflow } from '../functions/_shared/dograh-read'

const secret='fictional-bearer-credential-for-testing'
const mapping: ApprovedWorkflow & {reportFrom: string} = {
  reportFrom:'2026-12-03T00:00:00Z', environment:'production', workflow:4,
  business:'00000000-0000-4000-8000-000000000001',profile:'00000000-0000-4000-8000-000000000002',
  workflowUuid:'00000000-0000-4000-8000-000000000003',configuration:'00000000-0000-4000-8000-000000000004',
  definition:17,version:2,mode:'realtime',modelRevision:1,connectionRevisions:{},outcomes:{answered_faq:'faq'},
}
const event={run_id:'8',workflow_id:'4',duration:999,business_id:'untrusted',call_disposition:'booked'}
const run={id:8,workflow_id:4,definition_id:17,is_completed:true,mode:'webrtc',created_at:'2026-12-03T00:00:00Z',
  recording_url:'https://example.test/private',cost_info:{call_duration_seconds:42.1},
  gathered_context:{call_disposition:'answered_faq',summary:'fictional customer details',lead:'fictional'},
}
const usage={id:8,workflow_id:4,created_at:run.created_at,call_duration_seconds:43,charge_usd:0.01,
  public_access_token:'fictional'}
function send(token:string,payload:unknown=event) {
  return new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify(payload)})
}
function dependencies() {
  return {secret,mapping:vi.fn().mockResolvedValue(mapping),findRun:vi.fn().mockResolvedValue(run),
    findUsage:vi.fn().mockResolvedValue(usage),record:vi.fn()}
}

it('rejects invalid webhook credentials and oversized bodies before provider access',async()=>{
  const deps=dependencies()
  expect((await receive(send('invalid'),deps)).status).toBe(401)
  expect((await receive(send(secret,{...event,extra:'x'.repeat(4200)}),deps)).status).toBe(413)
  expect(deps.mapping).not.toHaveBeenCalled()
})

it('records only verified browser metadata, allowlisted outcomes and matching provider charges',async()=>{
  const deps=dependencies()
  expect((await receive(send(secret),deps)).status).toBe(204)
  expect(deps.findRun).toHaveBeenCalledWith(4,8)
  expect(deps.record).toHaveBeenCalledExactlyOnceWith({
    id:8,workflow_id:4,created_at:run.created_at,duration:42,outcome:'faq',billedSeconds:43,chargeUsd:0.01,analysis:null,
  },mapping)
  deps.findRun.mockResolvedValue({...run,gathered_context:{call_disposition:'booked'}})
  deps.findUsage.mockResolvedValue(null)
  expect((await receive(send(secret),deps)).status).toBe(204)
  expect(deps.record).toHaveBeenLastCalledWith(expect.objectContaining({outcome:null,chargeUsd:null}),mapping)
})

it('rejects stale, unfinished and out-of-scope runs and mismatched usage',async()=>{
  const deps=dependencies()
  for (const [overrides,status] of [[{workflow_id:9},409],[{definition_id:18},409],[{is_completed:false},425],
    [{mode:'textchat'},422],[{created_at:'2026-12-02T23:59:59Z'},422]] as const) {
    deps.findRun.mockResolvedValue({...run,...overrides})
    expect((await receive(send(secret),deps)).status).toBe(status)
  }
  deps.findRun.mockResolvedValue(run)
  deps.findUsage.mockResolvedValueOnce({...usage,workflow_id:9})
  expect((await receive(send(secret),deps)).status).toBe(409)
  deps.mapping.mockResolvedValue(null)
  expect((await receive(send(secret),deps)).status).toBe(404)
  expect(deps.record).not.toHaveBeenCalled()
})

it('records a verified call when usage lookup fails and reconciles its charge on retry',async()=>{
  const deps=dependencies()
  deps.findUsage.mockRejectedValueOnce(new Error('fictional usage outage'))
  expect((await receive(send(secret),deps)).status).toBe(503)
  expect(deps.record).toHaveBeenNthCalledWith(1,expect.objectContaining({
    id:8,workflow_id:4,duration:42,billedSeconds:null,chargeUsd:null,
  }),mapping)
  expect((await receive(send(secret),deps)).status).toBe(204)
  expect(deps.record).toHaveBeenNthCalledWith(2,expect.objectContaining({
    id:8,workflow_id:4,duration:42,billedSeconds:43,chargeUsd:0.01,
  }),mapping)
})

it('imports only explicitly authorized summary and intent fields and omits artifact links', async () => {
  const deps=dependencies()
  const analysis={authorizationRef:'00000000-0000-4000-8000-000000000009',intents:['pricing']}
  deps.mapping.mockResolvedValue({...mapping,analysis})
  deps.findRun.mockResolvedValueOnce({...run,gathered_context:{
    agency_summary:'Asked about detailing prices.',agency_intent:'pricing',contact_phone:'fictional',
  }}).mockResolvedValueOnce({...run,gathered_context:{
    agency_summary:'https://example.test/private',agency_intent:'pricing',
  }})
  expect((await receive(send(secret),deps)).status).toBe(204)
  expect(deps.record).toHaveBeenLastCalledWith(expect.objectContaining({
    analysis:{summary:'Asked about detailing prices.',intent:'pricing'},
  }),expect.anything())
  expect((await receive(send(secret),deps)).status).toBe(204)
  expect(deps.record).toHaveBeenLastCalledWith(expect.objectContaining({analysis:null}),expect.anything())
})
