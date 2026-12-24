"use client"

import { useEffect, useState } from "react"
import { Check, CircleCheck, CircleX, Copy, ExternalLink, RefreshCw } from "lucide-react"

import { EmptyState, Screen, ScreenHeader } from "@/components/screen"
import { Button } from "@/components/ui/button"
import type { Provider, ProviderModels } from "@/lib/api"
import { fetchModels } from "@/lib/models"

const setup: Record<string, { step: string; url: string; note: string; example?: string }> = {
  openai: { step: "Create a key at OpenAI", url: "https://platform.openai.com/api-keys", note: "Paid" },
  anthropic: { step: "Create a key at Anthropic", url: "https://platform.claude.com", note: "Paid" },
  google: { step: "Create a key in Google AI Studio", url: "https://aistudio.google.com/apikey", note: "Has a free tier" },
  groq: { step: "Create a key at Groq", url: "https://console.groq.com/keys", note: "Has a free tier" },
  ollama: { step: "Install Ollama and pull a model", url: "https://ollama.com/download", note: "Free, runs on your computer", example: "http://localhost:11434" },
}

function Mark({ provider }: { provider: Provider }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-lg text-lg font-semibold text-[#1f1024]" style={{ backgroundColor: provider.color }} aria-hidden>
      {provider.name[0]}
    </span>
  )
}

function Connected({ provider, onUse }: { provider: Provider; onUse: () => void }) {
  const [result, setResult] = useState<ProviderModels | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchModels(provider.id).then((models) => !cancelled && setResult(models))
    return () => {
      cancelled = true
    }
  }, [provider.id])

  async function test() {
    setResult(null)
    setResult(await fetchModels(provider.id, true))
  }

  return (
    <li className="flex flex-col rounded-xl border bg-card p-5">
      <div className="flex items-center gap-3">
        <Mark provider={provider} />
        <h3 className="font-semibold">{provider.name}</h3>
      </div>
      <div role="status" className="mt-4 flex-1 text-sm">
        {!result ? (
          <p className="text-muted-foreground">Checking the key…</p>
        ) : result.error ? (
          <p className="flex gap-2 break-words text-destructive"><CircleX className="mt-0.5 size-4 shrink-0" /> <span className="min-w-0">{result.error}</span></p>
        ) : (
          <>
            <p className="flex gap-2 font-medium text-success"><CircleCheck className="mt-0.5 size-4 shrink-0" /> Working, {result.models.length} {result.models.length === 1 ? "model" : "models"}</p>
            {result.default_model && <p className="mt-1 truncate pl-6 font-mono text-[13px] text-muted-foreground">{result.default_model}</p>}
          </>
        )}
      </div>
      <div className="mt-5 flex gap-2">
        <Button size="sm" onPress={onUse}>Use in playground</Button>
        <Button size="sm" variant="ghost" onPress={() => void test()} isDisabled={!result}>
          <RefreshCw className={result ? "" : "animate-spin"} /> Test
        </Button>
      </div>
    </li>
  )
}

export function ProvidersView({
  providers,
  isRefreshing,
  onRefresh,
  onUse,
}: {
  providers: Provider[]
  isRefreshing: boolean
  onRefresh: () => void
  onUse: (id: string) => void
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const connected = providers.filter((provider) => provider.configured)
  const available = providers.filter((provider) => !provider.configured)

  async function copyLine(provider: Provider) {
    try {
      await navigator.clipboard.writeText(`${provider.required_env}=${setup[provider.id]?.example ?? ""}`)
      setCopiedId(provider.id)
      window.setTimeout(() => setCopiedId(null), 1500)
    } catch {
      // Clipboard access was refused; the name is visible on the page.
    }
  }

  return (
    <Screen>
      <ScreenHeader
        title="Providers"
        description="Keys stay on your API server and never reach the browser."
        actions={
          <Button onPress={onRefresh} variant="outline" isDisabled={isRefreshing}>
            <RefreshCw className={isRefreshing ? "animate-spin" : ""} /> Check for changes
          </Button>
        }
      />

      {!providers.length &&
        (isRefreshing ? (
          <p role="status" className="mt-8 text-muted-foreground">Loading providers…</p>
        ) : (
          <EmptyState title="The API isn't responding">Start it, then check again.</EmptyState>
        ))}

      {connected.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-semibold">Connected</h2>
          <ul className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {connected.map((provider) => <Connected key={provider.id} provider={provider} onUse={() => onUse(provider.id)} />)}
          </ul>
        </section>
      )}

      {available.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">{connected.length ? "Add another" : "Connect a provider"}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Add the line to <code className="font-mono">.env</code>, or to your host&apos;s environment settings if the API is deployed. Then restart the API and check for changes.
          </p>
          <ul className="mt-4 divide-y border-y">
            {available.map((provider) => {
              const guide = setup[provider.id]
              return (
                <li key={provider.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
                  <Mark provider={provider} />
                  <div className="min-w-48 flex-1">
                    <h3 className="font-semibold">{provider.name}</h3>
                    {guide && <p className="text-[13px] text-muted-foreground">{guide.note}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    {guide && (
                      <a href={guide.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline">
                        {guide.step} <ExternalLink className="size-3.5" />
                      </a>
                    )}
                    <Button onPress={() => void copyLine(provider)} variant="outline" className="font-mono text-[13px]" aria-label={`Copy ${provider.required_env} line`}>
                      {copiedId === provider.id ? <Check className="text-success" /> : <Copy />} {provider.required_env}=
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </Screen>
  )
}
