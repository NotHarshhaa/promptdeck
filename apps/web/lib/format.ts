export function formatTokens(tokens: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(tokens)
}

export function formatCost(cost: number | null) {
  return cost === null ? "—" : `$${cost.toFixed(cost < 0.01 ? 4 : 2)}`
}

export function formatLatency(milliseconds: number) {
  return milliseconds ? `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 1 : 0)}s` : "—"
}

export function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value))
}
