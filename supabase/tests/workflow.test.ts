import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { dograhCloud, draft, manage, personalities } from '../functions/agent-management/workflow'
import type { Context, Workflow } from '../functions/agent-management/workflow'
import { masterPrompt as master } from '../functions/agent-management/template'

const context: Context = {
  facts:{name:'Clearview Auto Detailing',timezone:'America/Chicago',services:[{name:'Interior detailing'}],business_hours:{},faq:[]},
  environment:'demo',personality:personalities[0],mode:'realtime',configuration:null,
}
const body = draft(context)
const workflow: Workflow = {...body,id:7,version_status:'draft',version_number:2,workflow_uuid:'3c4b69c7-9007-4574-bceb-7bb9c9614a63'}

function mocked(...results: (object|number)[]) {
  const send = vi.fn<typeof fetch>(async () => {
    const result = results.shift()
    if (!result) throw new Error('Unexpected request')
    return typeof result === 'number' ? new Response(null,{status:result}) : Response.json(result)
  })
  return {provider:dograhCloud('mock-test-key',send),send}
}

describe('Dograh management', () => {
  it('imports the documented master prompt and applies bounded business preferences', () => {
    expect(readFileSync('VOICE_AGENT_PROMPTS.md','utf8')).toContain('\n' + master + '\n')
    const alternate = draft({...context,personality:personalities[2],mode:'pipeline'})
    const prompt = alternate.workflow_definition.nodes[0].data.prompt
    expect(prompt).toContain(personalities[2])
    expect(prompt).toContain('never flirt')
    expect(prompt).toContain('Clearview Auto Detailing')
    expect(prompt).toContain('Do not create real side effects in demo mode.')
    expect(alternate.workflow_configurations.model_configuration_override.mode).toBe('pipeline')
    expect(body.workflow_configurations.max_call_duration).toBe(120)
  })

  it('creates from the graph, saves the configured draft, then verifies it', async () => {
    const {provider,send} = mocked({id:7},{id:7},workflow)
    expect(await manage(provider,'create',body)).toEqual(workflow)
    expect(send.mock.calls.map(([url,init])=>[url,init?.method])).toEqual([
      ['https://api.dograh.com/api/v1/workflow/create/definition','POST'],
      ['https://api.dograh.com/api/v1/workflow/7','PUT'],
      ['https://api.dograh.com/api/v1/workflow/fetch/7','GET'],
    ])
    expect(send.mock.calls[0][1]?.headers).toMatchObject({'X-API-Key':'mock-test-key'})
    expect(JSON.parse(String(send.mock.calls[1][1]?.body))).toEqual(body)
  })

  it('duplicates into a new draft and updates only the copy',async () => {
    const {provider,send} = mocked(workflow,{id:8},{id:8},{...workflow,id:8,workflow_uuid:crypto.randomUUID()})
    expect((await manage(provider,'duplicate',body,7,workflow.workflow_uuid)).id).toBe(8)
    expect(send.mock.calls[1][0]).toMatch(/7\/duplicate$/)
    expect(send.mock.calls[2][0]).toMatch(/workflow\/8$/)
  })

  it('publishes only a matching reviewed draft and confirms the returned revision', async () => {
    const {provider,send} = mocked(workflow,{id:902},{...workflow,version_status:'published'})
    expect((await manage(provider,'publish',body,7,workflow.workflow_uuid)).version_status).toBe('published')
    expect(send.mock.calls[1][0]).toMatch(/7\/publish$/)
    const unsafe = mocked({...workflow,workflow_configurations:{max_call_duration:300}})
    await expect(manage(unsafe.provider,'publish',body,7)).rejects.toThrow(/limits/)
    expect(unsafe.send).toHaveBeenCalledTimes(1)
  })

  it('links and refreshes by reading identity, rejects mismatches and never retries ambiguous mutations', async () => {
    for (const action of ['link','refresh'] as const) {
      const {provider,send} = mocked(workflow)
      expect(await manage(provider,action,body,7)).toEqual(workflow)
      expect(send).toHaveBeenCalledTimes(1)
    }
    await expect(manage(mocked(workflow).provider,'update',body,7,crypto.randomUUID())).rejects.toThrow(/mismatch/)
    const failed = mocked(503)
    await expect(manage(failed.provider,'create',body)).rejects.toThrow(/HTTP 503/)
    expect(failed.send).toHaveBeenCalledTimes(1)
    await expect(manage(mocked(workflow,422).provider,'publish',body,7)).rejects.toThrow(/HTTP 422/)
  })
})
