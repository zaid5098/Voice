import { ianaZones, usTimezones } from './ianaZones'

export const weekdays = [
  ['mon', 'Monday'], ['tue', 'Tuesday'], ['wed', 'Wednesday'], ['thu', 'Thursday'],
  ['fri', 'Friday'], ['sat', 'Saturday'], ['sun', 'Sunday'],
] as const

export type ProfileService = { name: string; duration_minutes?: number; price_usd?: number }
export type ProfileFaq = { question: string; answer: string }

export function profileDetails(data: FormData) {
  const get = (field: string) => String(data.get(field) ?? '').trim()
  if (!get('name')) throw new Error('Enter the business name.')
  if (!get('zone')) throw new Error('Choose a timezone from the results.')
  const services = data.getAll('service-id').map((id): ProfileService => {
    const name = get('service-name-' + id)
    const duration = get('service-duration-' + id)
    const price = get('service-price-' + id)
    if (!name || (duration && !/^[1-9][0-9]{0,4}$/.test(duration)) ||
      (price && (!Number.isFinite(Number(price)) || Number(price) < 0))) {
      throw new Error('Enter a service name, a whole-number duration from 1 to 99,999 minutes, and a nonnegative price where applicable.')
    }
    return {name, ...(duration && {duration_minutes:Number(duration)}), ...(price && {price_usd:Number(price)})}
  })
  const hours = Object.fromEntries(weekdays.flatMap(([day]) => {
    const value = get('hours-' + day)
    return value ? [[day,value]] : []
  }))
  if (new TextEncoder().encode(JSON.stringify(hours)).length>3900) throw new Error('Business hours are too long. Shorten your descriptions.')
  const faq = data.getAll('faq-id').map(id => {
    const question = get('faq-question-' + id)
    const answer = get('faq-answer-' + id)
    if (!question || !answer) throw new Error('Enter a question and answer for each FAQ.')
    return {question,answer}
  })
  return {services,hours,faq}
}

const usZones = ['America/New_York','America/Chicago','America/Denver','America/Phoenix',
  'America/Los_Angeles','America/Anchorage','Pacific/Honolulu','America/Detroit',
  'America/Indiana/Indianapolis','America/Boise','America/Juneau']
const zones = [...new Set([...usZones,...usTimezones,'Etc/UTC',...ianaZones])]
const searchText = (value:string) => value.toLowerCase().replace(/[_/]+/g,' ')
const regionalLabels: Record<string,string> = {
  'America/New_York':'Eastern', 'America/Chicago':'Central', 'America/Denver':'Mountain',
  'America/Phoenix':'Arizona', 'America/Los_Angeles':'Pacific', 'America/Anchorage':'Alaska',
  'Pacific/Honolulu':'Hawaii',
}
export function timezoneLabel(zone:string) {
  return regionalLabels[zone] ? regionalLabels[zone] + ' · ' + zone.replaceAll('_',' ') : zone.replaceAll('_',' ')
}

export function findTimezones(query:string, selected:string) {
  const terms = searchText(query).trim().split(/\s+/)
  return [...new Set([...zones, ...(selected ? [selected] : [])])].filter(zone => terms.every(term => searchText(timezoneLabel(zone)).includes(term)))
}
