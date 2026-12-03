type Run = { id: number; workflow_id: number; created_at: string; duration: number | null }
type Dependencies = {
  secret: string
  findRun(workflow: number, id: number): Promise<unknown>
  record(run: Run): Promise<void>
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

export async function receive(request:Request, deps:Dependencies) {
  if (request.method!=='POST') return new Response(null,{status:405})
  const supplied = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1] ?? ''
  if (!await matchesSecret(deps.secret,supplied)) return new Response(null,{status:401})
  const text = await request.text()
  if (text.length>4096) return new Response(null,{status:413})
  let payload
  try { payload=JSON.parse(text) } catch { return new Response(null,{status:400}) }
  const workflow=positiveId(payload?.workflow_id)
  const id=positiveId(payload?.run_id)
  if (!workflow || !id) return new Response(null,{status:400})
  try {
    const raw = await deps.findRun(workflow,id)
    if (!raw || typeof raw!=='object') return new Response(null,{status:404})
    const run=raw as Record<string,unknown>
    if (run.id!==id || run.workflow_id!==workflow) return new Response(null,{status:409})
    if (run.is_completed!==true) return new Response(null,{status:425})
    if (!['smallwebrtc','webrtc'].includes(String(run.mode)) || typeof run.created_at!=='string'
      || !Number.isFinite(Date.parse(run.created_at))) return new Response(null,{status:422})
    const cost=run.cost_info as {call_duration_seconds?:unknown}|null
    const duration=cost?.call_duration_seconds
    if (duration!=null && (typeof duration!=='number' || !Number.isInteger(duration) || duration<0 || duration>2147483647))
      return new Response(null,{status:422})
    await deps.record({id,workflow_id:workflow,created_at:run.created_at,duration:duration ?? null})
    return new Response(null,{status:204})
  } catch { return new Response(null,{status:503}) }
}
