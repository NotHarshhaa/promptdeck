import { errorText, type ProviderModels, requestJson } from "@/lib/api"

const cache = new Map<string, Promise<ProviderModels>>()

/** The models a provider reports for the server's key. Kept until the page reloads, unless asking failed. */
export function fetchModels(providerId: string, refresh = false) {
  const cached = cache.get(providerId)
  if (cached && !refresh) return cached
  const request = requestJson<ProviderModels>(`/api/providers/${providerId}/models${refresh ? "?refresh=true" : ""}`).catch(
    (error): ProviderModels => ({ provider: providerId, models: [], default_model: null, error: errorText(error) }),
  )
  cache.set(providerId, request)
  void request.then((result) => {
    if (result.error && cache.get(providerId) === request) cache.delete(providerId)
  })
  return request
}
