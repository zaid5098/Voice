import { demoLimits } from './domain'
import type { Business, Demo } from './domain'

export type DemoInput =
  | { type: 'question'; id: string }
  | { type: 'service'; id: string }
  | { type: 'booking' }
  | { type: 'slot'; slot: string }
  | { type: 'confirm' }

export interface VoiceReply {
  message: string
  outcome?: 'simulated_booking'
}

export interface VoiceAdapter {
  readonly mode: 'simulation' | 'live'
  start(): VoiceReply
  respond(input: DemoInput): VoiceReply
  stop(): void
}

export function createSimulation(business: Business, demo: Demo, onTimeout: () => void): VoiceAdapter {
  let timer: ReturnType<typeof setTimeout> | undefined
  let selectedSlot: string | undefined

  function end() {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
    selectedSlot = undefined
  }

  return {
    mode: 'simulation',
    start() {
      if (timer !== undefined) return { message: 'A simulation is already running.' }
      timer = setTimeout(() => {
        end()
        onTimeout()
      }, demoLimits.secondsPerCall * 1000)
      return { message: `Hi, I’m ${demo.agentName}, the simulated AI receptionist for ${business.name}. How can I help?` }
    },
    respond(input) {
      if (timer === undefined) return { message: 'Start the simulation to continue.' }

      switch (input.type) {
        case 'question': {
          const question = business.questions.find(({ id }) => id === input.id)
          return { message: question?.answer ?? 'Staff would need to confirm that.' }
        }
        case 'service': {
          const service = business.services.find(({ id }) => id === input.id)
          return { message: service
            ? `${service.name} takes about ${service.durationMinutes} minutes. The sample price is $${service.priceUsd}.`
            : 'Staff would need to confirm that service.' }
        }
        case 'booking':
          selectedSlot = undefined
          return { message: 'Choose a fictional slot for an interior detailing appointment.' }
        case 'slot':
          if (!demo.sampleSlots.includes(input.slot)) return { message: 'Choose one of the listed fictional slots.' }
          selectedSlot = input.slot
          return { message: `Confirm the sample interior detailing appointment for ${selectedSlot}?` }
        case 'confirm': {
          if (!selectedSlot) return { message: 'Choose a fictional slot first.' }
          const message = `Sample appointment for ${selectedSlot} confirmed in the simulation. No real booking was created.`
          selectedSlot = undefined
          return { message, outcome: 'simulated_booking' }
        }
      }
    },
    stop() {
      end()
    },
  }
}
