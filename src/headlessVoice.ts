import { liveActivationEnabled } from './domain'

export type VoiceState = 'loading' | 'ready' | 'connecting' | 'connected' | 'listening' | 'speaking' | 'disconnected' | 'error'
type Report = (state: VoiceState, detail?: string) => void

export interface HeadlessWidget {
  start(): void | Promise<void>
  end(): void | Promise<void>
  onStatusChange(cb: (status: 'idle' | 'connecting' | 'connected' | 'failed') => void): void
  onCallConnected(cb: () => void): void
  onCallDisconnected(cb: () => void): void
  onCallEnd(cb: () => void): void
  onError(cb: (error: Error) => void): void
}

export interface HeadlessVoiceAdapter {
  start(): Promise<void>
  stop(): void
  dispose(): void
}

const boundWidgets = new WeakSet<HeadlessWidget>()

export function bindHeadlessVoice(widget: HeadlessWidget, report: Report): HeadlessVoiceAdapter {
  // The Dograh singleton has no documented reset or listener unsubscribe API.
  if (boundWidgets.has(widget)) throw new Error('Reload the page before starting another widget session.')
  boundWidgets.add(widget)
  let stopRequested = false
  let phase: 'ready' | 'active' | 'ended' = 'ready'
  function finish(state: 'disconnected' | 'error', detail?: string) {
    if (phase !== 'active') return
    phase = 'ended'
    report(state, detail)
  }
  function fail(error: unknown) {
    finish('error', error instanceof Error && error.name === 'NotAllowedError'
      ? 'Microphone permission denied.' : 'Unable to connect to the receptionist.')
  }
  function end() {
    try { void Promise.resolve(widget.end()).catch(() => undefined) } catch { /* teardown is best effort */ }
  }
  widget.onCallConnected(() => { if (phase === 'active') report('connected') })
  widget.onCallDisconnected(() => finish('disconnected'))
  widget.onCallEnd(() => finish('disconnected'))
  widget.onError(fail)
  widget.onStatusChange(status => {
    if (phase === 'active' && status === 'connecting') report('connecting')
    if (status === 'failed') queueMicrotask(() => fail(undefined))
  })
  report('ready')
  return {
    async start() {
      if (phase !== 'ready') return
      phase = 'active'
      report('connecting')
      try {
        await widget.start()
        if (stopRequested) end()
      } catch (error) { fail(error); end() }
    },
    stop() {
      if (phase !== 'active') return
      stopRequested = true
      finish('disconnected')
      end()
    },
    dispose() {
      const wasActive = phase === 'active'
      phase = 'ended'
      if (wasActive) { stopRequested = true; end() }
    },
  }
}

let widgetRequested = false
export async function loadDograhHeadless(source: string, workflowId: string, report: Report): Promise<HeadlessVoiceAdapter> {
  if (!liveActivationEnabled) throw new Error('Live voice is disabled.')
  const url = new URL(source)
  if (!/^https:\/\/app\.dograh\.com\/embed\/dograh-widget\.js\?token=emb_[\w-]+&environment=production&apiEndpoint=https:\/\/api\.dograh\.com\/?$/.test(source))
    throw new Error('Invalid Dograh widget configuration.')
  type DograhWindow = Window & { DograhWidget?: HeadlessWidget & {
    getState(): { isInitialized: boolean; config: { embedMode?: string; widgetType?: string; workflowId?: number; autoStart?: boolean } }
  } }
  const getWidget = () => (window as DograhWindow).DograhWidget
  if (widgetRequested || getWidget()) throw new Error('Reload the page to change agents.')
  widgetRequested = true
  report('loading')
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    const timer = setTimeout(() => { script.remove(); reject(new Error('Dograh widget timed out.')) }, 10000)
    script.src = url.href
    script.onload = () => { clearTimeout(timer); resolve() }
    script.onerror = () => { clearTimeout(timer); script.remove(); reject(new Error('Dograh widget unavailable.')) }
    document.head.append(script)
  })
  for (let remaining = 100; remaining > 0; remaining--) {
    const widget = getWidget()
    const state = widget?.getState()
    if (widget && state?.isInitialized) {
      if (state.config.embedMode !== 'headless' || state.config.widgetType !== 'voice' ||
        state.config.autoStart || String(state.config.workflowId) !== workflowId)
        throw new Error('Dograh widget configuration does not match this demo agent.')
      return bindHeadlessVoice(widget, report)
    }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('Dograh widget initialization timed out.')
}

export function mockHeadlessVoice(report: Report): HeadlessVoiceAdapter {
  let connected: () => void
  let ended: () => void
  const timers: ReturnType<typeof setTimeout>[] = []
  const widget: HeadlessWidget = {
    start() {
      timers.push(setTimeout(() => { connected(); report('listening') }, 350))
      timers.push(setTimeout(() => report('speaking'), 1450))
      timers.push(setTimeout(() => report('listening'), 3000))
      timers.push(setTimeout(() => { widget.end(); ended() }, 5200))
    },
    end() { timers.forEach(clearTimeout) },
    onCallConnected(cb) { connected = cb },
    onCallEnd(cb) { ended = cb },
    onCallDisconnected() {},
    onError() {},
    onStatusChange() {},
  }
  return bindHeadlessVoice(widget,report)
}
