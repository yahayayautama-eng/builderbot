import { describe, expect, it } from 'vitest'

import { transitionIntake, type IntakeState } from './intake-state'

const initial: IntakeState = { step: 'DEPARTMENT', slotAttempts: {} }

describe('ticket intake state machine', () => {
    it('advances each slot and confirms without an AI provider', () => {
        const department = transitionIntake(initial, { type: 'department', value: 'dept-1' })
        const category = transitionIntake(department, { type: 'category', value: 'cat-1' })
        const description = transitionIntake(category, { type: 'description', value: 'The printer is jammed on the third floor' })
        expect(transitionIntake(description, { type: 'confirmation', confirmed: true }).step).toBe('DONE')
    })

    it('routes two failed attempts to handoff and supports correction', () => {
        const failed = transitionIntake(transitionIntake(initial, { type: 'department' }), { type: 'department' })
        expect(failed.step).toBe('HANDOFF')
        const correction = transitionIntake({ ...initial, departmentId: 'dept-1', categoryId: 'cat-1', description: 'A printer is jammed', step: 'CONFIRM', slotAttempts: {} }, { type: 'confirmation', confirmed: false, correctionTarget: 'CATEGORY' })
        expect(correction.step).toBe('CATEGORY')
    })
})
