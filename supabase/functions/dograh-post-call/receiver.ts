import type { ApprovedWorkflow } from '../_shared/dograh-read.ts'

type Reporting = ApprovedWorkflow & { reportFrom: string }
type Run = {
  id: number
  workflow_id: number
  created_at: string
  duration: number | null
  outcome: 'faq' | 'no_action' | 'failed' | null
  billedSeconds: number | null
  chargeUsd: number | null
  analysis: { summary: string; intent: string | null } | null
}
type Dependencies = {
  secret: string
  mapping(workflow: number): Promise<Reporting | null>
  findRun(workflow: number, id: number): Promise<unknown>
  findUsage(workflow: number, id: number): Promise<unknown>
  record(run: Run, mapping: Reporting): Promise<void>
}
function positiveId(input: unknown) {
  if (typeof input==='string' && /^[1-9][0-9]*$/.test(input)) input=Number(input)
  return typeof input==='number' && Number.isSafeInteger(input) && input>0 ? input : null
}

async function matchesSecret(secret:string, supplied:string) {
  if (!supplied || supplied.length>512) return false
  const bytes = new TextEncoder()
  const key = await crypto.subtle.importKey('raw',bytes.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
  const challenge = bytes.encode('dograh-post-call')
  const submittedKey = await crypto.subtle.importKey('raw',bytes.encode(supplied),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  const submitted = new Uint8Array(await crypto.subtle.sign('HMAC',submittedKey,challenge))
  return crypto.subtle.verify('HMAC',key,submitted,challenge)
}

async function readPayload(request: Request) {
  const bytes = new Uint8Array(4096)
  const reader = request.body?.getReader()
  if (!reader) return null
  let length = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)))
      if (length + value.length > bytes.length) {
        void reader.cancel().catch(() => undefined)
        throw new RangeError('Webhook body too large')
      }
      bytes.set(value, length)
      length += value.length
    }
  } finally { reader.releaseLock() }
}

function verifiedDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 2147483647
}

export async function receive(request: Request, deps: Dependencies) {
  if (request.method!=='POST') return new Response(null,{status:405})
  const supplied = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1] ?? ''
  if (!await matchesSecret(deps.secret,supplied)) return new Response(null,{status:401})
  let payload
  try { payload = await readPayload(request) }
  catch (error) { return new Response(null,{status:error instanceof RangeError ? 413 : 400}) }
  const workflow=positiveId(payload?.workflow_id)
  const id=positiveId(payload?.run_id)
  if (!workflow || !id) return new Response(null,{status:400})

  try {
    const mapping = await deps.mapping(workflow)
    if (!mapping) return new Response(null,{status:404})
    const raw = await deps.findRun(workflow,id)
    if (!raw || typeof raw!=='object') return new Response(null,{status:425})
    const run=raw as Record<string,unknown>
    if (run.id!==id || run.workflow_id!==workflow || run.definition_id!==mapping.definition)
      return new Response(null,{status:409})
    if (run.is_completed!==true) return new Response(null,{status:425})
    if (!['smallwebrtc','webrtc'].includes(String(run.mode)) || typeof run.created_at!=='string'
      || !Number.isFinite(Date.parse(run.created_at)) || Date.parse(run.created_at)<Date.parse(mapping.reportFrom))
      return new Response(null,{status:422})
    const cost=run.cost_info as {call_duration_seconds?:unknown}|null
    const duration=cost?.call_duration_seconds
    if (duration!=null && (typeof duration!=='number' || !Number.isFinite(duration) || duration<0 || duration>2147483647)) return new Response(null,{status:422})
    const context=run.gathered_context as Record<string,unknown>|null
    const disposition=context?.call_disposition
    const outcome = typeof disposition==='string' && mapping.outcomes && Object.hasOwn(mapping.outcomes,disposition)
      ? mapping.outcomes[disposition] : null

    let usage: Record<string,unknown>|null = null
    let usageUnavailable = false
    try { usage = await deps.findUsage(workflow,id) as Record<string,unknown>|null }
    catch { usageUnavailable = true }
    const billedSeconds = usage?.call_duration_seconds
    const charge = usage?.charge_usd
    if (usage && (usage.id!==id || usage.workflow_id!==workflow || typeof usage.created_at!=='string'
      || Date.parse(usage.created_at)!==Date.parse(run.created_at))) return new Response(null,{status:409})
    if ((usage && !verifiedDuration(billedSeconds)) || (charge!=null &&
      (typeof charge!=='number' || !Number.isFinite(charge) || charge<0 || charge>=1e12)))
      return new Response(null,{status:422})
    const summary = typeof context?.agency_summary==='string' ? context.agency_summary.trim() : ''
    const intent = context?.agency_intent
    const analysis = mapping.analysis && summary && summary.length<=1000 && !/https?:\/\/|\bemb_|@/i.test(summary)
      ? {summary,intent:typeof intent==='string' && mapping.analysis.intents.includes(intent) ? intent : null}
      : null
    await deps.record({
      id,workflow_id:workflow,created_at:run.created_at,duration:duration == null ? null : Math.round(duration),outcome,
      billedSeconds:verifiedDuration(billedSeconds) ? billedSeconds : null,chargeUsd:charge ?? null,analysis,
    },mapping)
    // The verified call has been recorded. Retry can backfill the optional charge.
    return new Response(null,{status:usageUnavailable ? 503 : 204})
  } catch { return new Response(null,{status:503}) }
}
