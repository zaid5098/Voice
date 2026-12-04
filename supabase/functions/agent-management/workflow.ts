import { masterPrompt } from './template.ts'

export const personalities = ['Warm, cheerful and professional', 'Bubbly and playful', 'Calm and patient'] as const
export type Personality = typeof personalities[number]
export type Pipeline = 'realtime' | 'pipeline'
export type Operation = 'create' | 'duplicate' | 'update' | 'publish' | 'refresh' | 'link'
export interface Facts {
  name: string
  timezone: string
  services: unknown[]
  business_hours: Record<string,string>
  faq: unknown[]
}
export interface Context {
  facts: Facts
  environment: 'demo' | 'production'
  personality: Personality
  mode: Pipeline
  configuration: string | null
  runtime?: 'live' | 'simulation'
}

export function draft(c: Context) {
  const values: Record<string,unknown> = {
    agent_name: 'Alex', business_name: c.facts.name, mode: c.environment,
    voice_runtime: c.runtime ?? 'live', timezone: c.facts.timezone, services: c.facts.services,
    business_hours: c.facts.business_hours, faq: c.facts.faq, personality: c.personality,
    allowed_capabilities: c.environment === 'demo' ? ['faq','simulated_booking','simulated_lead'] : ['faq'],
  }
  const prompt = masterPrompt.replace(/\{\{(\w+)\}\}/g, (_, key: string) => JSON.stringify(values[key]))
  return {
    name: `${c.facts.name} (${c.environment})`,
    workflow_definition: {
      nodes: [
        { id: 'start', type: 'startCall', position: { x: 0, y: 0 }, data: { name: 'Receptionist', prompt, allow_interrupt: true } },
        { id: 'end', type: 'endCall', position: { x: 400, y: 0 }, data: { name: 'End', prompt: 'Thank the caller and end promptly.' } },
      ],
      edges: [{ id: 'finish', source: 'start', target: 'end', data: { label: 'Done', condition: 'The caller has finished or asks to stop.' } }],
    },
    workflow_configurations: {
      max_call_duration: 120,
      model_configuration_override: { mode: c.mode, ...(c.configuration && {model_configuration_uuid:c.configuration}) },
    },
  }
}
export type Draft = ReturnType<typeof draft>
export interface Workflow extends Draft {
  id: number
  workflow_uuid: string
  version_number: number
  version_status: 'draft' | 'published'
}
export interface Provider {
  create(body: Draft): Promise<number>
  duplicate(id: number): Promise<number>
  update(id: number, body: Draft): Promise<void>
  publish(id: number): Promise<void>
  fetch(id: number): Promise<Workflow>
}

export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function workflowId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) throw new Error('Invalid workflow ID.')
  return value
}

// This transport is only constructed with server-owned credentials. The Edge
// entry point uses a private QA mock while provider access is gated.
export function dograhCloud(key: string, send: typeof fetch = fetch): Provider {
  if (!key.trim()) throw new Error('Missing backend Dograh credential.')
  async function request(path: string, method = 'GET', body?: unknown) {
    const res = await send('https://api.dograh.com/api/v1/workflow/' + path, {
      method, headers: { 'X-API-Key': key, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15000), redirect: 'error',
    })
    if (!res.ok) throw new Error(`Dograh returned HTTP ${res.status}. Check account permissions, workflow ID and draft validation.`)
    return res.json()
  }
  return {
    create: async ({name,workflow_definition}) => workflowId((await request('create/definition','POST',{name,workflow_definition})).id),
    duplicate: async id => workflowId((await request(workflowId(id)+'/duplicate','POST')).id),
    update: async (id,body) => { await request(String(workflowId(id)),'PUT',body) },
    publish: async id => { await request(workflowId(id)+'/publish','POST',{}) },
    fetch: async id => {
      const result = await request('fetch/'+workflowId(id))
      if (result.id !== id || !uuid.test(result.workflow_uuid) || !Number.isInteger(result.version_number)
        || !['draft','published'].includes(result.version_status)) throw new Error('Incomplete Dograh workflow identity or version.')
      return result
    },
  }
}

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v)
}

function checkDraft(workflow: Workflow, body: Draft) {
  if (canonical(workflow.workflow_definition) !== canonical(body.workflow_definition)
    || workflow.workflow_configurations?.max_call_duration !== 120
    || canonical(workflow.workflow_configurations?.model_configuration_override) !== canonical(body.workflow_configurations.model_configuration_override))
    throw new Error('Workflow differs from the reviewed template or limits. Update the draft before publishing.')
}

export async function manage(provider: Provider, action: Operation, body: Draft, mappedId?: number, mappedUuid?: string) {
  let id: number
  let expectedUuid: string | undefined
  if (action === 'create') id = await provider.create(body)
  else {
    id = workflowId(mappedId)
    const current = await provider.fetch(id)
    if (mappedUuid && current.workflow_uuid !== mappedUuid) throw new Error('Workflow UUID mismatch.')
    if (action === 'link' || action === 'refresh') return current
    expectedUuid = current.workflow_uuid
    if (action === 'publish') {
      checkDraft(current, body)
      if (current.version_status !== 'draft') throw new Error('A draft is required to publish.')
      await provider.publish(id)
    }
    if (action === 'duplicate') {
      const copy = await provider.duplicate(id)
      if (copy === id) throw new Error('Duplicate returned the original workflow ID.')
      id = copy
      expectedUuid = undefined
    }
  }
  if (action !== 'publish') await provider.update(id, body)
  const confirmed = await provider.fetch(id)
  if (expectedUuid && confirmed.workflow_uuid !== expectedUuid) throw new Error('Workflow UUID changed during the operation.')
  checkDraft(confirmed,body)
  if (confirmed.version_status !== (action === 'publish' ? 'published' : 'draft')) throw new Error('Workflow state unconfirmed.')
  return confirmed
}
