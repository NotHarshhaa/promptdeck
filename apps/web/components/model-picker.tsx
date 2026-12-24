"use client"

import { useEffect, useState } from "react"
import { ChevronsUpDown, RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { type SearchItem, SearchDialog } from "@/components/ui/search-dialog"
import type { Provider, ProviderModels } from "@/lib/api"
import { fetchModels } from "@/lib/models"

const MAX_SHOWN = 200
const NONE: string[] = []

/** Chooses a provider and one of its models together. An empty model is replaced with the provider's default. */
export function ModelPicker({
  providers,
  provider,
  model,
  onChange,
  taken = NONE,
  variant = "field",
  isDisabled = false,
}: {
  providers: Provider[]
  provider: Provider | undefined
  model: string
  onChange: (providerId: string, model: string) => void
  /** Models not to choose as the default. null means wait, because another picker is still choosing. */
  taken?: string[] | null
  variant?: "field" | "inline"
  isDisabled?: boolean
}) {
  const [loaded, setLoaded] = useState<Record<string, ProviderModels>>({})
  const [isOpen, setIsOpen] = useState(false)
  const [isReloading, setIsReloading] = useState(false)
  const [query, setQuery] = useState("")
  const providerId = provider?.configured ? provider.id : undefined
  const current = providerId ? loaded[providerId] : undefined
  const configured = providers.filter((item) => item.configured).sort((a, b) => Number(b.id === providerId) - Number(a.id === providerId))

  useEffect(() => {
    if (!providerId) return
    let cancelled = false
    void fetchModels(providerId).then((result) => !cancelled && setLoaded((all) => ({ ...all, [providerId]: result })))
    return () => {
      cancelled = true
    }
  }, [providerId])

  useEffect(() => {
    if (model || !providerId || !current?.default_model || !taken) return
    const free = [current.default_model, ...current.models].find((name) => !taken.includes(name))
    onChange(providerId, free ?? current.default_model)
  }, [model, providerId, current, taken, onChange])

  async function loadAll(refresh: boolean) {
    setIsReloading(true)
    const results = await Promise.all(configured.map((item) => fetchModels(item.id, refresh)))
    setLoaded(Object.fromEntries(results.map((result) => [result.provider, result])))
    setIsReloading(false)
  }

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const items: SearchItem[] = configured
    .flatMap((item) => {
      const models = loaded[item.id]?.models ?? []
      const all = item.id === providerId && model && !models.includes(model) ? [model, ...models] : models
      return all.map((name) => ({
        id: `model-${item.id}-${name}`,
        group: item.name,
        label: name,
        isCurrent: item.id === providerId && name === model,
        run: () => onChange(item.id, name),
      }))
    })
    .filter((item) => words.every((word) => `${item.group} ${item.label}`.toLowerCase().includes(word)))
    .slice(0, MAX_SHOWN)
  const typed = query.trim()
  if (typed && !/\s/.test(typed) && !items.some((item) => item.label === typed)) {
    items.push(
      ...configured.map((item) => ({
        id: `custom-${item.id}`,
        group: "Use this exact model ID",
        label: typed,
        detail: item.name,
        run: () => onChange(item.id, typed),
      })),
    )
  }

  const errors = configured.filter((item) => loaded[item.id]?.error)
  const text = !providerId ? "No provider connected" : model || (current ? "Choose a model" : "Loading models…")

  return (
    <div className="min-w-0">
      <button
        type="button"
        disabled={!providerId || isDisabled}
        onClick={() => {
          setQuery("")
          setIsOpen(true)
          void loadAll(false)
        }}
        aria-label={`Model: ${text}`}
        aria-haspopup="dialog"
        className={`flex max-w-full items-center gap-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-60 ${
          variant === "field"
            ? "w-full rounded-lg border border-input bg-card px-3 py-2 enabled:hover:border-ring"
            : "h-8 rounded-lg px-2.5 text-muted-foreground enabled:hover:bg-muted enabled:hover:text-foreground"
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate font-mono text-[13px]">{text}</span>
          {variant === "field" && provider && <span className="block truncate text-[13px] text-muted-foreground">{provider.name}</span>}
        </span>
        <ChevronsUpDown className="size-3.5 shrink-0 opacity-70" />
      </button>
      {variant === "field" && current?.error && <p className="mt-2 text-[13px] text-destructive">{current.error}</p>}
      {variant === "field" && current && !current.error && !current.models.length && (
        <p className="mt-2 text-[13px] text-muted-foreground">
          {providerId === "ollama" ? "No models installed. Pull one with ollama pull, then reload the list." : "This key has no chat models."}
        </p>
      )}
      {isOpen && (
        <SearchDialog
          label="Choose a model"
          placeholder="Search models, or type an exact ID"
          items={items}
          query={query}
          onQueryChange={setQuery}
          empty={isReloading ? "Loading models…" : "No models found. Type an exact model ID to use it anyway."}
          onClose={() => setIsOpen(false)}
          footer={
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 text-muted-foreground">
                {errors.length
                  ? errors.map((item) => <p key={item.id} className="text-destructive">{item.name}: {loaded[item.id].error}</p>)
                  : isReloading ? "Loading models…" : "Models your connected keys can use"}
              </div>
              <Button type="button" variant="ghost" size="sm" isDisabled={isReloading} onPress={() => void loadAll(true)}>
                <RefreshCw className={isReloading ? "animate-spin" : ""} /> Reload
              </Button>
            </div>
          }
        />
      )}
    </div>
  )
}
