import { describe, expect, it } from 'vitest'

import { classifyHelpdeskIssue } from './helpdesk-intake'

describe('Helpdesk WhatsApp intake classification', () => {
    it('maps common pilot requests to safe ICT categories', () => {
        expect(classifyHelpdeskIssue("My laptop can't connect to office Wi-Fi")).toMatchObject({ categoryName: 'Wi-Fi', priority: 'NORMAL' })
        expect(classifyHelpdeskIssue('I think this email is phishing')).toMatchObject({ categoryName: 'Phishing / Suspicious Email', priority: 'HIGH' })
        expect(classifyHelpdeskIssue('Can you recommend a restaurant?')).toBeUndefined()
    })
})
