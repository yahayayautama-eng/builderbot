export type IntakeStep = 'DEPARTMENT' | 'CATEGORY' | 'DESCRIPTION' | 'CONFIRM' | 'DONE' | 'HANDOFF'

export type IntakeState = {
    step: IntakeStep
    departmentId?: string
    categoryId?: string
    description?: string
    slotAttempts: Record<string, number>
}

export type IntakeEvent =
    | { type: 'department'; value?: string }
    | { type: 'category'; value?: string }
    | { type: 'description'; value?: string }
    | { type: 'confirmation'; confirmed: boolean; correctionTarget?: 'DEPARTMENT' | 'CATEGORY' | 'DESCRIPTION' }
    | { type: 'handoff' }

export function transitionIntake(state: IntakeState, event: IntakeEvent): IntakeState {
    if (state.step === 'DONE' || state.step === 'HANDOFF') return state
    if (event.type === 'handoff') return { ...state, step: 'HANDOFF' }
    if (state.step === 'DEPARTMENT' && event.type === 'department') return event.value ? { ...state, departmentId: event.value, step: 'CATEGORY' } : recordFailure(state, 'DEPARTMENT')
    if (state.step === 'CATEGORY' && event.type === 'category') return event.value ? { ...state, categoryId: event.value, step: 'DESCRIPTION' } : recordFailure(state, 'CATEGORY')
    if (state.step === 'DESCRIPTION' && event.type === 'description') return event.value && event.value.trim().length >= 10 ? { ...state, description: event.value.trim(), step: 'CONFIRM' } : recordFailure(state, 'DESCRIPTION')
    if (state.step === 'CONFIRM' && event.type === 'confirmation') {
        if (event.confirmed) return { ...state, step: 'DONE' }
        return event.correctionTarget ? { ...state, step: event.correctionTarget } : { ...state, step: 'HANDOFF' }
    }
    return state
}

function recordFailure(state: IntakeState, step: string): IntakeState {
    const attempts = (state.slotAttempts[step] ?? 0) + 1
    return { ...state, slotAttempts: { ...state.slotAttempts, [step]: attempts }, step: attempts >= 2 ? 'HANDOFF' : state.step }
}
