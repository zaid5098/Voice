import { expect, it, vi } from 'vitest'
import { bindHeadlessVoice, mockHeadlessVoice } from './headlessVoice'
import type { HeadlessWidget } from './headlessVoice'

it('handles permission denial, disconnect, duplicate starts and singleton reuse', async () => {
  let onError!: (error: Error) => void
  let disconnected!: () => void
  const widget: HeadlessWidget = {
    start: vi.fn(), end: vi.fn(), onCallConnected: vi.fn(), onCallEnd: vi.fn(), onStatusChange: vi.fn(),
    onError: cb=>{ onError=cb }, onCallDisconnected: cb=>{ disconnected=cb },
  }
  const report = vi.fn()
  const adapter = bindHeadlessVoice(widget,report)
  await adapter.start()
  await adapter.start()
  expect(widget.start).toHaveBeenCalledTimes(1)
  onError(new DOMException('Denied','NotAllowedError'))
  disconnected()
  expect(report).toHaveBeenLastCalledWith('error','Microphone permission denied.')
  expect(()=>bindHeadlessVoice(widget,report)).toThrow('Reload')
})

it('reports listening and speaking in QA, then disconnects or cancels safely', async () => {
  vi.useFakeTimers()
  try {
    const report = vi.fn()
    await mockHeadlessVoice(report).start()
    vi.advanceTimersByTime(5200)
    expect(report.mock.calls.map(([state])=>state)).toEqual(
      ['ready','connecting','connected','listening','speaking','listening','disconnected'])
    const second = mockHeadlessVoice(report)
    await second.start()
    second.dispose()
    vi.advanceTimersByTime(10000)
    expect(report).toHaveBeenLastCalledWith('connecting')
  } finally { vi.useRealTimers() }
})

it('cleans up a late widget start after switching agents and ignores callbacks from the old widget', async () => {
  let resolveStart!: () => void
  let connected!: () => void
  const widget: HeadlessWidget = {
    start: vi.fn(() => new Promise<void>(resolve => { resolveStart = resolve })), end: vi.fn(),
    onCallConnected: cb => { connected = cb }, onCallEnd: vi.fn(), onStatusChange: vi.fn(),
    onError: vi.fn(), onCallDisconnected: vi.fn(),
  }
  const report = vi.fn()
  const adapter = bindHeadlessVoice(widget, report)
  const starting = adapter.start()
  adapter.dispose()
  expect(widget.end).toHaveBeenCalledTimes(1)
  connected()
  resolveStart()
  await starting
  expect(widget.end).toHaveBeenCalledTimes(2)
  expect(report.mock.calls.map(([state]) => state)).toEqual(['ready', 'connecting'])
})

it('recognizes the widget’s permission error and a status-only connection failure', async () => {
  for (const denied of [true, false]) {
    let onError!: (error: Error) => void
    let failed!: (status: 'failed') => void
    const widget: HeadlessWidget = {
      start() {
        failed('failed')
        if (denied) onError(new Error('Microphone permission denied. Please allow microphone access to start the call.'))
      },
      end: vi.fn(), onCallConnected: vi.fn(), onCallEnd: vi.fn(),
      onStatusChange: callback => { failed = callback },
      onError: callback => { onError = callback }, onCallDisconnected: vi.fn(),
    }
    const report = vi.fn()
    await bindHeadlessVoice(widget, report).start()
    expect(report).toHaveBeenLastCalledWith('error', denied
      ? 'Microphone permission denied.' : 'Unable to connect to the receptionist.')
    expect(widget.end).toHaveBeenCalled()
  }
})
