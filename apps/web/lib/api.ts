export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000"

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
  const response = await fetch(`${API_URL}${path}`, options)
  if (!response.ok) throw await responseError(response, "Request failed.")
  // Deletes return 204 with no body to parse.
  if (response.status === 204) return undefined as T
  return response.json() as Promise<T>
}
