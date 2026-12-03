import type { Business, BusinessRepository, Demo, DemoRepository } from './domain'

const clearview: Business = {
  id: 'clearview-auto-detailing',
  name: 'Clearview Auto Detailing',
  industry: 'Auto detailing',
  timezone: 'America/Chicago',
  prospectStatus: 'reviewed',
  clientStatus: 'none',
  hours: [
    { days: 'Monday–Friday', time: '9 AM–5 PM' },
    { days: 'Saturday', time: '10 AM–3 PM' },
    { days: 'Sunday', time: 'Closed' },
  ],
  services: [
    { id: 'interior', name: 'Interior detailing', durationMinutes: 90, priceUsd: 120 },
    { id: 'exterior', name: 'Exterior detailing', durationMinutes: 60, priceUsd: 90 },
    { id: 'full', name: 'Full detailing', durationMinutes: 150, priceUsd: 200 },
  ],
  questions: [
    { id: 'mobile', question: 'Do you offer mobile detailing?', answer: 'Clearview offers on-site detailing only.' },
    { id: 'suv', question: 'Do you detail SUVs?', answer: 'Yes. Staff would need to confirm final pricing for larger vehicles.' },
    { id: 'hours', question: 'When are you open?', answer: 'Monday through Friday, 9 AM–5 PM, and Saturday, 10 AM–3 PM Central time. Closed Sunday.' },
  ],
}

const clearviewDemo: Demo = {
  slug: 'clearview-auto-detailing',
  businessId: clearview.id,
  agentName: 'Alex',
  sampleSlots: ['Tuesday at 10 AM', 'Thursday at 2 PM'],
}

export const businesses: BusinessRepository = {
  list: () => [clearview],
  find: (id) => id === clearview.id ? clearview : undefined,
}

export const demos: DemoRepository = {
  list: () => [clearviewDemo],
  find: (slug) => slug === clearviewDemo.slug ? clearviewDemo : undefined,
}
