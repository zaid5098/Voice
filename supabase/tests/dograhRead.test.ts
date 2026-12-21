import { describe, expect, it, vi } from 'vitest'
import { dograhRead, readApprovals } from '../functions/_shared/dograh-read'
import type { ApprovedWorkflow } from '../functions/_shared/dograh-read'

const connection = '00000000-0000-4000-8000-000000000001'
const speech = '00000000-0000-4000-8000-000000000002'
const approval: ApprovedWorkflow = {
  business:'00000000-0000-4000-8000-000000000003',
  profile:'00000000-0000-4000-8000-000000000004', environment:'demo', workflow:4,
  workflowUuid:'00000000-0000-4000-8000-000000000005', version:2, definition:17,
  configuration:'00000000-0000-4000-8000-000000000006', modelRevision:3, mode:'realtime',
  connectionRevisions:{[connection]:1,[speech]:2},
}
const prefix = '/api/v1/'
const path = {
  account: 'organizations/current', workflow: 'workflow/fetch/4', versions: 'workflow/4/versions?status=published&limit=2',
  config: 'model-connections/model-configurations/' + approval.configuration,
  connections: 'model-connections/provider-connections',
}
const workflow = {
  id:4, status:'active', workflow_uuid:approval.workflowUuid, current_definition_id:19,
  version_number:3, version_status:'draft', workflow_configurations:{max_call_duration:999},
}
const version = {
  id:17, status:'published', version_number:2,
  workflow_configurations:{max_call_duration:120, model_configuration_override:{model_configuration_uuid:approval.configuration}},
}
const config = { uuid:approval.configuration, is_active:true, revision:3, configuration:{ version:3,mode:'realtime',
  llm:{provider_connection_uuid:connection}, realtime:{provider_connection_uuid:speech} } }
const connections = [
  {uuid:connection,revision:1,is_active:true,provider:'google',configured_credentials:['api_key']},
  {uuid:speech,revision:2,is_active:true,provider:'google_realtime',configured_credentials:['api_key']},
]

function transport(overrides: Record<string,unknown> = {}) {
  const fixture = { [path.account]:{id:7}, [path.workflow]:workflow, [path.versions]:[version],
    [path.config]:config, [path.connections]:connections, ...overrides }
  return vi.fn<typeof fetch>(async (input, init) => {
    const url = new URL(String(input))
    expect(url.origin).toBe('https://api.dograh.com')
    expect(init?.method).toBe('GET')
    expect(init?.redirect).toBe('error')
    expect(new Headers(init?.headers).get('X-API-Key')).toBe('fictional-credential')
    const route = url.pathname.slice(prefix.length) + url.search
    expect(Object.hasOwn(fixture,route)).toBe(true)
    return Response.json(fixture[route])
  })
}

describe('documented Dograh Cloud reads', () => {
  it('checks the account, uses the published version and returns only mapping metadata', async () => {
    const send = transport()
    expect(await dograhRead('fictional-credential',7,send).verifyWorkflow(approval)).toEqual({
      id:4,workflow_uuid:approval.workflowUuid,version_number:2,version_status:'published',
    })
    expect(send).toHaveBeenCalledTimes(5)
  })

  it('rejects the wrong organization before fetching any workflow data', async () => {
    const send = transport({[path.account]:{id:9}})
    await expect(dograhRead('fictional-credential',7,send).verifyWorkflow(approval)).rejects.toThrow('workspace')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it.each([
    { [path.workflow]:{...workflow, workflow_uuid:approval.configuration} },
    { [path.workflow]:{...workflow, status:'archived'} },
    { [path.versions]:[] },
    { [path.versions]:[{...version,version_number:3}] },
    { [path.versions]:[{...version,id:19}] },
    { [path.versions]:[{...version,workflow_configurations:{...version.workflow_configurations,max_call_duration:121}}] },
    { [path.config]:{...config,revision:4} },
    { [path.connections]:[connections[0],{...connections[1],configured_credentials:[]}] },
    { [path.connections]:[connections[0],{...connections[1],provider:'openai_realtime'}] },
  ])('rejects stale, unpublished or incompatible mappings (%#)', async override => {
    await expect(dograhRead('fictional-credential',7,transport(override)).verifyWorkflow(approval)).rejects.toThrow()
  })

  it('rejects multiple assignments of the same workflow ID or stable UUID', () => {
    for (const copy of [{...approval,environment:'production'},{...approval,workflow:5}])
      expect(()=>readApprovals(JSON.stringify([approval,copy]))).toThrow('duplicate')
  })

  it('uses exact usage filters and the paginated run list without reading artifact detail', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({runs:[],total_pages:2}))
      .mockResolvedValueOnce(Response.json({runs:[{id:8}],total_pages:2}))
      .mockResolvedValueOnce(Response.json({runs:[{id:8,workflow_id:4,charge_usd:0.01}]}))
    const reader = dograhRead('fictional-credential',7,send)
    expect(await reader.findRun(4,8)).toEqual({id:8})
    expect(await reader.findUsage(4,8)).toMatchObject({id:8,workflow_id:4,charge_usd:0.01})
    expect(send.mock.calls.slice(0,2).map(([url]) => new URL(String(url)).pathname)).toEqual([
      '/api/v1/workflow/4/runs','/api/v1/workflow/4/runs',
    ])
    expect(JSON.parse(new URL(String(send.mock.calls[2][0])).searchParams.get('filters')!)).toEqual([
      {attribute:'runId',type:'number',value:{value:8}}, {attribute:'workflowId',type:'number',value:{value:4}},
    ])
  })
})
