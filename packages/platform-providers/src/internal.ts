export type JsonRecord = Record<string, unknown>

export function asRecord(value: unknown): JsonRecord | undefined {
    return typeof value === 'object' && value !== null ? (value as JsonRecord) : undefined
}

export function asArray(value: unknown): readonly unknown[] {
    return Array.isArray(value) ? value : []
}

export function stringValue(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value : undefined
}

export function timestampValue(value: unknown): number {
    if (typeof value === 'number') return value > 10_000_000_000 ? value : value * 1000
    if (typeof value === 'string' && value.trim()) {
        const numeric = Number(value)
        if (Number.isFinite(numeric)) return numeric > 10_000_000_000 ? numeric : numeric * 1000
        const parsed = Date.parse(value)
        if (Number.isFinite(parsed)) return parsed
    }
    return Date.now()
}

/** Orders `{ '1': 'a', '2': 'b' }` positionally; WhatsApp body parameters are positional. */
export function orderedVariables(variables: Record<string, string> | undefined): readonly string[] {
    if (!variables) return []
    return Object.keys(variables)
        .sort((left, right) => Number(left) - Number(right))
        .map((key) => variables[key])
}
