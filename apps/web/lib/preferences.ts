export type Preferences = {
  providerId: string | null
  model: string
  temperature: number | null
  maxTokens: number
  systemPrompt: string
  isPanelOpen: boolean
  isSidebarCollapsed: boolean
}

const KEY = "promptdeck-preferences"

export const defaultPreferences: Preferences = {
  providerId: null,
  model: "",
  temperature: null,
  maxTokens: 4096,
  systemPrompt: "You are a helpful assistant. Be direct and concrete.",
  isPanelOpen: true,
  isSidebarCollapsed: false,
}

export function readPreferences(): Preferences {
  try {
    const saved = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as Partial<Record<keyof Preferences, unknown>>
    const { providerId, model, temperature, maxTokens, systemPrompt, isPanelOpen, isSidebarCollapsed } = saved
    return {
      providerId: typeof providerId === "string" ? providerId : null,
      model: typeof providerId === "string" && typeof model === "string" ? model : "",
      temperature: typeof temperature === "number" ? temperature : null,
      maxTokens: typeof maxTokens === "number" ? maxTokens : defaultPreferences.maxTokens,
      systemPrompt: typeof systemPrompt === "string" ? systemPrompt : defaultPreferences.systemPrompt,
      isPanelOpen: isPanelOpen !== false,
      isSidebarCollapsed: isSidebarCollapsed === true,
    }
  } catch {
    return defaultPreferences
  }
}

export function writePreferences(preferences: Preferences) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(preferences))
  } catch {
    // Storage is blocked or full; settings last until the page reloads.
  }
}
