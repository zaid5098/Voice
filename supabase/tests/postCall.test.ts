import { expect,it,vi } from 'vitest'
import { receive } from '../functions/dograh-post-call/receiver'

const secret='fictional-bearer-credential-for-testing'
const event={run_id:'8',workflow_id:'4',duration:999,business_id:'untrusted'}
const run={id:8,workflow_id:4,is_completed:true,mode:'webrtc',created_at:'2026-12-03T00:00:00Z',
  recording_url:'https://example.test/private',cost_info:{call_duration_seconds:42}}
function send(token:string,payload:unknown=event) {
  return new Request('https://example.test',{method:'POST',headers:{authorization:'Bearer '+token},body:JSON.stringify(payload)})
}
it('rejects invalid webhook credentials before provider access',async()=>{
  const deps={secret,findRun:vi.fn(),record:vi.fn()}
  expect((await receive(send('invalid'),deps)).status).toBe(401)
  expect(deps.findRun).not.toHaveBeenCalled()
})
it('records only verified browser metadata and rejects mismatched or unfinished runs',async()=>{
  const deps={secret,findRun:vi.fn().mockResolvedValue(run),record:vi.fn()}
  expect((await receive(send(secret),deps)).status).toBe(204)
  expect(deps.findRun).toHaveBeenCalledWith(4,8)
  expect(deps.record).toHaveBeenCalledExactlyOnceWith({id:8,workflow_id:4,created_at:run.created_at,duration:42})
  for (const [overrides,status] of [[{workflow_id:9},409],[{is_completed:false},425],[{mode:'textchat'},422]] as const) {
    deps.findRun.mockResolvedValue({...run,...overrides})
    expect((await receive(send(secret),deps)).status).toBe(status)
  }
  expect(deps.record).toHaveBeenCalledTimes(1)
})
