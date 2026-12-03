import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoLimits, liveActivationEnabled } from './domain'
import { businesses, demos } from './fixtures'
import { createSimulation } from './voice'

function setup() {
  const demo = demos.list()[0]
  const business = businesses.find(demo.businessId)
  if (!business) throw new Error('Fixture has no matching business')
  const onTimeout = vi.fn()
  return { demo, business, onTimeout, simulation: createSimulation(business, demo, onTimeout) }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('development simulation', () => {
  it('responds from fixture facts and rejects unknown input', () => {
    vi.useFakeTimers()
    const { simulation, business } = setup()
    expect(simulation.respond({ type: 'question', id: 'mobile' }).message).toMatch(/start/i)
    expect(simulation.start().message).toContain(business.name)
    expect(simulation.respond({ type: 'question', id: 'mobile' }).message).toBe(business.questions[0].answer)
    expect(simulation.respond({ type: 'question', id: 'unknown' }).message).toMatch(/staff/i)
    expect(simulation.respond({ type: 'service', id: 'interior' }).message).toContain('$120')
    simulation.stop()
  })

  it('requires a valid fictional slot and limits booking confirmation to one response', () => {
    vi.useFakeTimers()
    const { simulation, demo } = setup()
    simulation.start()
    expect(simulation.respond({ type: 'confirm' }).outcome).toBeUndefined()
    expect(simulation.respond({ type: 'slot', slot: 'Now' }).message).toMatch(/listed fictional slots/i)
    simulation.respond({ type: 'slot', slot: demo.sampleSlots[0] })
    const reply = simulation.respond({ type: 'confirm' })
    expect(reply.outcome).toBe('simulated_booking')
    expect(reply.message).toContain('No real booking was created')
    expect(simulation.respond({ type: 'confirm' }).outcome).toBeUndefined()
    simulation.stop()
  })

  it('times out at 120 seconds even after another start attempt', () => {
    vi.useFakeTimers()
    const { simulation, onTimeout } = setup()
    simulation.start()
    vi.advanceTimersByTime(119_999)
    expect(onTimeout).not.toHaveBeenCalled()
    expect(simulation.start().message).toMatch(/already running/i)
    vi.advanceTimersByTime(1)
    expect(onTimeout).toHaveBeenCalledTimes(1)
    expect(simulation.respond({ type: 'question', id: 'hours' }).message).toMatch(/start/i)
  })

  it('clears pending state and timeouts when stopped', () => {
    vi.useFakeTimers()
    const { simulation, demo, onTimeout } = setup()
    simulation.start()
    simulation.respond({ type: 'slot', slot: demo.sampleSlots[0] })
    simulation.stop()
    vi.advanceTimersByTime(120_000)
    expect(onTimeout).not.toHaveBeenCalled()
    simulation.start()
    expect(simulation.respond({ type: 'confirm' }).outcome).toBeUndefined()
    simulation.stop()
  })
})

it('keeps live activation off and records the approved future limits', () => {
  expect(liveActivationEnabled).toBe(false)
  expect(demoLimits).toEqual({ secondsPerCall: 120, sessionsPerLink: 2, expiryDays: 7, concurrentCalls: 1 })
  expect(demos.find('unknown')).toBeUndefined()
  expect(businesses.find('unknown')).toBeUndefined()
})
