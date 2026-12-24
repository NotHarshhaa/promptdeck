export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "")

const TOKEN_KEY = "promptdeck-session"

/** Fired when the API refuses a request, so the page can show the sign-in screen. */
export const ACCESS_CHANGED = "promptdeck:access-changed"

export type Access = "open" | "signed_in" | "sign_in" | "locked"

// Used when the browser blocks storage; the session then lasts until the tab reloads.
let memoryToken: string | null = null

function readToken() {
  try {
    return window.localStorage.getItem(TOKEN_KEY) ?? memoryToken
  } catch {
    return memoryToken
  }
}

function writeToken(token: string | null) {
  memoryToken = token
  try {
    if (token) window.localStorage.setItem(TOKEN_KEY, token)
    else window.localStorage.removeItem(TOKEN_KEY)
  } catch {
    // Kept in memory instead.
  }
}

/** Call the API with the current session. Use this for every request to it. */
export async function apiFetch(path: string, options: RequestInit = {}) {
  const token = readToken()
  const headers = new Headers(options.headers)
  if (token) headers.set("Authorization", `Bearer ${token}`)
  const response = await fetch(`${API_URL}${path}`, { ...options, headers })
  if (response.status === 401 || response.status === 503) {
    if (response.status === 401 && token === readToken()) writeToken(null)
    window.dispatchEvent(new Event(ACCESS_CHANGED))
  }
  return response
}

export type ExportFormat = "markdown" | "json" | "csv" | "html"

export async function exportRun(conversationId: string, format: ExportFormat) {
  const response = await apiFetch(`/api/exports/conversations/${conversationId}?format=${format}`)
  if (!response.ok) throw await responseError(response, "This run could not be exported.")
  const name = response.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1]
  return { blob: await response.blob(), name: name ?? `promptdeck-export.${format === "markdown" ? "md" : format}` }
}

export function saveFile({ blob, name }: { blob: Blob; name: string }) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

export async function downloadRun(conversationId: string, format: ExportFormat) {
  saveFile(await exportRun(conversationId, format))
}

export function getSession() {
  return requestJson<{ access: Access; detail: string | null }>("/api/session")
}

export async function signIn(password: string) {
  // Not apiFetch: a wrong password is not an ended session.
  const response = await fetch(`${API_URL}/api/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ password }),
  })
  if (!response.ok) throw await responseError(response, "Could not sign in.")
  writeToken(((await response.json()) as { token: string }).token)
}

export function signOut() {
  writeToken(null)
}

export type Provider = {
  id: string
  name: string
  color: string
  default_model: string | null
  configured: boolean
  required_env: string
}

export type ProviderModels = {
  provider: string
  models: string[]
  default_model: string | null
  error: string | null
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "The API could not complete this request."
}

export async function responseError(response: Response, fallback: string) {
  const body = (await response.json().catch(() => null)) as { detail?: unknown } | null
  return new Error(typeof body?.detail === "string" ? body.detail : fallback)
}

export async function requestJson<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await apiFetch(path, options)
  if (!response.ok) throw await responseError(response, "Request failed.")
  // Deletes return 204 with no body to parse.
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
