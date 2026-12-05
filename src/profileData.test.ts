import { expect, it } from 'vitest'
import { findTimezones, profileDetails } from './profileData'

it('keeps the profile RPC shape and preserves zero prices and existing hours text', () => {
  const data = new FormData()
  data.set('name','Test business')
  data.set('zone','America/Chicago')
  data.append('service-id','7')
  data.append('service-id','10')
  data.set('service-name-7',' Detail ')
  data.set('service-duration-7','45')
  data.set('service-price-7','0')
  data.set('service-name-10','Quote')
  data.set('hours-mon','9–12, 1–5 by appointment')
  data.set('hours-sun','Closed')
  data.append('faq-id','2')
  data.set('faq-question-2',' Walk-ins? ')
  data.set('faq-answer-2','Please call ahead.')
  expect(profileDetails(data)).toEqual({
    services:[{name:'Detail',duration_minutes:45,price_usd:0},{name:'Quote'}],
    hours:{mon:'9–12, 1–5 by appointment',sun:'Closed'},
    faq:[{question:'Walk-ins?',answer:'Please call ahead.'}],
  })
  data.set('service-duration-7','0.5')
  expect(()=>profileDetails(data)).toThrow('whole-number duration')
})

it('prioritizes US zones and searches city names and regional labels', () => {
  expect(findTimezones('','Asia/Kolkata').slice(0,2)).toEqual(['America/New_York','America/Chicago'])
  expect(findTimezones('los angeles','UTC')).toContain('America/Los_Angeles')
  expect(findTimezones('Eastern New York','UTC')).toEqual(['America/New_York'])
  expect(findTimezones('Kolkata','')).toContain('Asia/Kolkata')
  expect(findTimezones('Calcutta','Asia/Calcutta')).toContain('Asia/Calcutta')
  expect(findTimezones('Calcutta','')).not.toContain('Asia/Calcutta')
})
