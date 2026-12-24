import type { FeatureView } from "@/components/feature-workspace"

export type NavigationItem = "Playground" | "Run history" | "Providers" | FeatureView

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
  metrics?: RunMetric
}

export type Conversation = {
  id: string
  title: string
  created_at: string
  updated_at: string
  messages: Message[]
}

export type MetricsSummary = {
  total_runs: number
  completed_runs: number
  total_tokens: number
  average_latency_ms: number
  total_cost_usd: number | null
}

export type PromptVariable = { id: string; name: string; value: string }
