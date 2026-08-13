export const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:4000'

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
    const response = await fetch(`${API_BASE_URL}${path}`, {
        ...init,
        credentials: 'include',
        headers: { 'content-type': 'application/json', ...init.headers },
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error ?? 'Request failed')
    return body as T
}

export function currentOrganizationId(): string | null {
    return typeof window === 'undefined' ? null : window.localStorage.getItem('nuvrenta.organizationId')
}

export function setCurrentOrganizationId(organizationId: string): void {
    window.localStorage.setItem('nuvrenta.organizationId', organizationId)
}
