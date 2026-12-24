export type NavigationItem =
  | "Playground"
  | "Compare models"
  | "Prompt library"
  | "Test suites"
  | "Evaluations"
  | "Safety checks"
  | "Cost analytics"
  | "Run history"
  | "Exports"
  | "Providers"

export type RunMetric = {
  id: string
  conversation_id: string
  provider: string
  model: string
  status: "complete" | "error" | "stopped"
  latency_ms: number
  prompt_tokens: number
  completion_tokens: number
  cost_usd: number | null
  token_source: "estimated" | "provider"
  created_at: string
}

export type Message = {
  id: string
  role: "user" | "assistant" | "system"
  content: string
  model?: string | null
  created_at?: string
  status?: "streaming" | "complete" | "error" | "stopped"
  metrics?: RunMetric | null
  rating?: -1 | 1 | null
}

export type Conversation = {
  id: string
  title: string
  created_at: string
  updated_at: string
  pinned: boolean
  models: string[]
  total_tokens: number
  messages: Message[]
}

export type UsageToday = {
  runs: number
  daily_runs: number
  tokens: number
  daily_tokens: number
  max_output_tokens: number
  resets_at: string
}
