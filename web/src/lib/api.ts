/** Single place for the API base URL, CSRF handling and JSON request helpers. */

export const API = import.meta.env.VITE_API_URL || '/api/v1'

// The selected branch is sent with every request; the server resolves it into the
// request scope (invalid or unauthorized branches are rejected with 403).
let activeBranchId: string | null = (() => { try { return localStorage.getItem('servis360-branch') || null } catch { return null } })()
export function setActiveBranch(id: string | null) { activeBranchId = id }

export function csrfToken() {
  const match = document.cookie.match(/(?:^|;\s*)oto-servis-csrf=([^;]+)/)
  return match ? decodeURIComponent(match[1]) : ''
}

export function csrfHeaders(method = 'GET'): Record<string, string> {
  const token = csrfToken()
  return token && !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase()) ? { 'X-CSRF-Token': token } : {}
}

export async function api<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 15000)
  const signal = init.signal ? AbortSignal.any([init.signal, controller.signal]) : controller.signal
  let response: Response
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData
  try {
    response = await fetch(`${API}${path}`, {
      credentials: 'include',
      cache: 'no-store',
      ...init,
      signal,
      headers: {
        ...(init.body && !isFormData ? { 'Content-Type': 'application/json' } : {}),
        ...(activeBranchId ? { 'X-Branch-Id': activeBranchId } : {}),
        ...csrfHeaders(init.method),
        ...init.headers
      }
    })
  } finally { window.clearTimeout(timeout) }
  if (!response.ok) {
    let message = `İstek başarısız (${response.status})`
    let body: any = null
    try {
      body = await response.json()
      message = body.message || body.detail || body.title || message
      if (body.traceId) message += ` (İzleme: ${body.traceId})`
    } catch { /* empty response */ }
    throw Object.assign(new Error(message), { status: response.status, body })
  }
  if (response.status === 204) return undefined as T
  return response.json()
}

export const json = (value: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(value) })

export function downloadJsonFile(fileName: string, value: unknown) {
  const blob = new Blob([JSON.stringify(value, null, 2)], { type: 'application/json;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
