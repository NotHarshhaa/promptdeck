import type { NavigationItem } from "@/lib/workspace"

const slugs: Record<NavigationItem, string> = {
  Playground: "playground",
  "Compare models": "compare",
  "Prompt library": "prompts",
  "Test suites": "tests",
  Evaluations: "evaluations",
  "Safety checks": "safety",
  "Cost analytics": "usage",
  "Run history": "history",
  Exports: "exports",
  Providers: "providers",
}

export function hashFor(view: NavigationItem, runId: string | null) {
  return `#${slugs[view]}${view === "Playground" && runId ? `/${encodeURIComponent(runId)}` : ""}`
}

export function parseHash(hash: string): { view: NavigationItem; runId: string | null } {
  const [slug, run] = hash.slice(1).split("/")
  const view = (Object.keys(slugs) as NavigationItem[]).find((item) => slugs[item] === slug) ?? "Playground"
  let runId: string | null = null
  try {
    runId = view === "Playground" && run ? decodeURIComponent(run) : null
  } catch {
    // Not an address this app wrote.
  }
  return { view, runId }
}
