export type ProspectStatus =
  | 'draft' | 'reviewed' | 'demo_ready' | 'shared' | 'interested' | 'converted' | 'archived'
export type ClientStatus = 'none' | 'pilot' | 'active' | 'paused' | 'closed'

export interface Service {
  id: string
  name: string
  durationMinutes: number
  priceUsd: number
}

export interface Question {
  id: string
  question: string
  answer: string
}

export interface Business {
  id: string
  name: string
  industry: string
  timezone: string
  prospectStatus: ProspectStatus
  clientStatus: ClientStatus
  hours: readonly { days: string; time: string }[]
  services: readonly Service[]
  questions: readonly Question[]
}

export interface Demo {
  slug: string
  businessId: string
  agentName: string
  sampleSlots: readonly string[]
}

export interface BusinessRepository {
  list(): readonly Business[]
  find(id: string): Business | undefined
}

export interface DemoRepository {
  list(): readonly Demo[]
  find(slug: string): Demo | undefined
}

export const demoLimits = {
  secondsPerCall: 120,
  sessionsPerLink: 2,
  expiryDays: 7,
  concurrentCalls: 1,
} as const

export const liveActivationEnabled = false
