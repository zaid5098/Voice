import { uuid, workflowId } from '../agent-management/workflow.ts'

export type Environment = 'demo' | 'production'
type Json = Record<string, unknown>

export type ApprovedWorkflow = {
  business: string
  profile: string
  environment: Environment
  workflow: number
  workflowUuid: string
  version: number
  definition: number
  configuration: string
  modelRevision: number
  mode: 'realtime' | 'pipeline'
  connectionRevisions: Record<string, number>
  reportFrom?: string
  outcomes?: Record<string, 'faq' | 'no_action' | 'failed'>
  analysis?: { authorizationRef: string; intents: string[] }
}

export function object(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid Dograh data.')
  return value as Json
}

export function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value) && value === value.toLowerCase()
}

export function readApprovals(serialized: string): Map<number, ApprovedWorkflow> {
  const parsed: unknown = JSON.parse(serialized)
  if (!Array.isArray(parsed)) throw new Error('Invalid workflow approvals.')
  const approvals = new Map<number, ApprovedWorkflow>()
  const workflowUuids = new Set<string>()
  for (const entry of parsed) {
    const row = object(entry)
    if (!isUuid(row.business) || !isUuid(row.profile) || !isUuid(row.workflowUuid) || !isUuid(row.configuration)
      || !positive(row.workflow) || !positive(row.version) || !positive(row.definition) || !positive(row.modelRevision)
      || (row.environment !== 'demo' && row.environment !== 'production')
      || (row.mode !== 'realtime' && row.mode !== 'pipeline')
      || approvals.has(row.workflow) || workflowUuids.has(row.workflowUuid)
      || (row.reportFrom != null && (row.environment !== 'production' || typeof row.reportFrom !== 'string'
        || !Number.isFinite(Date.parse(row.reportFrom))))
      || Object.entries(object(row.connectionRevisions)).some(([id, revision]) => !isUuid(id) || !positive(revision))
      || (row.outcomes != null && Object.entries(object(row.outcomes)).some(([code, outcome]) =>
        !/^[a-z0-9_-]{1,64}$/.test(code) || !['faq', 'no_action', 'failed'].includes(String(outcome)))))
      throw new Error('Invalid or duplicate workflow approval.')
    if (row.analysis != null) {
      const analysis = object(row.analysis)
      if (row.environment !== 'production' || typeof row.reportFrom !== 'string'
        || !isUuid(analysis.authorizationRef) || !Array.isArray(analysis.intents)
        || analysis.intents.some(intent => typeof intent !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(intent)))
        throw new Error('Invalid production analysis approval.')
    }
    workflowUuids.add(row.workflowUuid)
    approvals.set(row.workflow, entry as ApprovedWorkflow)
  }
  return approvals
}

export function dograhRead(apiKey: string, organization: number, send: typeof fetch = fetch) {
  if (!apiKey.trim() || !positive(organization)) throw new Error('Invalid Dograh backend configuration.')
  async function get(path: string): Promise<unknown> {
    const response = await send('https://api.dograh.com/api/v1/' + path, {
      method: 'GET', headers: { 'X-API-Key': apiKey }, redirect: 'error', signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) throw new Error(`Dograh read failed (HTTP ${response.status}).`)
    return response.json()
  }

  async function verifyOrganization() {
    const workspace = object(await get('organizations/current'))
    if (workspace.id !== organization) throw new Error('Dograh credential belongs to another workspace.')
  }

  return {
    async verifyWorkflow(approval: ApprovedWorkflow) {
      await verifyOrganization()
      const id = workflowId(approval.workflow)
      const [identity, versions, named, connections] = await Promise.all([
        get('workflow/fetch/' + id).then(object),
        get(`workflow/${id}/versions?status=published&limit=2`),
        get('model-connections/model-configurations/' + approval.configuration).then(object),
        get('model-connections/provider-connections'),
      ])
      if (identity.id !== id || identity.workflow_uuid !== approval.workflowUuid || identity.status !== 'active')
        throw new Error('Dograh workflow identity differs from the approved mapping.')
      if (!Array.isArray(versions) || versions.length !== 1) throw new Error('A single published definition is required.')
      const version = object(versions[0])
      if (version.status !== 'published' || version.id !== approval.definition || version.version_number !== approval.version)
        throw new Error('Dograh published revision differs from the approved mapping.')
      const config = object(version.workflow_configurations)
      if (approval.environment === 'demo' && (!positive(config.max_call_duration) || config.max_call_duration > 120))
        throw new Error('The published demo requires a duration limit of at most 120 seconds.')
      const override = object(config.model_configuration_override)
      if (override.model_configuration_uuid !== approval.configuration
        || (override.mode != null && override.mode !== approval.mode)
        || Object.keys(override).some(key => !['model_configuration_uuid', 'mode'].includes(key) && override[key] != null))
        throw new Error('The published workflow must use its approved named model configuration without service overrides.')
      const model = object(named.configuration)
      if (named.uuid !== approval.configuration || named.is_active !== true || named.revision !== approval.modelRevision
        || model.version !== 3 || model.mode !== approval.mode || model.llm_fallback != null || !Array.isArray(connections))
        throw new Error('The approved named model configuration has changed or is incompatible.')
      const required = approval.mode === 'realtime' ? ['llm', 'realtime'] : ['llm', 'stt', 'tts']
      for (const role of [...required, 'embeddings']) {
        if (role === 'embeddings' && model[role] == null) continue
        const { provider_connection_uuid: ref } = object(model[role])
        const connection = connections.find(item => object(item).uuid === ref)
        if (!isUuid(ref) || !Object.hasOwn(approval.connectionRevisions, ref) || !connection
          || connection.is_active !== true || connection.revision !== approval.connectionRevisions[ref]
          || typeof connection.provider !== 'string' || /dograh|managed/i.test(connection.provider)
          || !Array.isArray(connection.configured_credentials) || !connection.configured_credentials.length
          || (role === 'realtime' && /openai|azure/i.test(connection.provider)))
          throw new Error('A reviewed, active BYOK connection is required for each enabled service.')
      }
      return { id, workflow_uuid: approval.workflowUuid, version_number: approval.version, version_status: 'published' }
    },

    async findRun(workflow: number, id: number) {
      for (let page = 1; page <= 3; page++) {
        const result = object(await get(`workflow/${workflowId(workflow)}/runs?page=${page}&limit=100`))
        if (!Array.isArray(result.runs) || typeof result.total_pages !== 'number')
          throw new Error('Invalid Dograh runs response.')
        const found = result.runs.find(item => object(item).id === id)
        if (found) return found
        if (page >= result.total_pages) break
      }
      return null
    },

    async findUsage(workflow: number, id: number) {
      const filters = JSON.stringify([
        { attribute: 'runId', type: 'number', value: { value: workflowId(id) } },
        { attribute: 'workflowId', type: 'number', value: { value: workflowId(workflow) } },
      ])
      const result = object(await get('organizations/usage/runs?limit=2&filters=' + encodeURIComponent(filters)))
      if (!Array.isArray(result.runs) || result.runs.length > 1) throw new Error('Invalid Dograh run usage response.')
      return result.runs[0] ?? null
    },
  }
}
