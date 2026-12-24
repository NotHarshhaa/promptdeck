"use client"

import { useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { errorText, requestJson, type Provider, type ProviderModels } from "@/lib/api"

const CUSTOM = "__custom__"
const selectClass = "field-select"

export function ProviderSelect({
  providers,
  value,
  onChange,
}: {
  providers: Provider[]
  value: string
  onChange: (providerId: string) => void
}) {
  return (
    <select aria-label="Provider" value={value} onChange={(event) => onChange(event.target.value)} className={selectClass}>
      {!value && <option value="">No provider configured</option>}
      {providers.map((provider) => (
        <option key={provider.id} value={provider.id} disabled={!provider.configured}>
          {provider.configured ? provider.name : `${provider.name} · needs ${provider.required_env}`}
        </option>
      ))}
    </select>
  )
}

/** Lists the models the provider reports for the server's credential. An empty value selects the default. */
export function ModelPicker({
  provider,
  value,
  onChange,
}: {
  provider: Provider | undefined
  value: string
  onChange: (model: string) => void
}) {
  const [loaded, setLoaded] = useState<ProviderModels | null>(null)
  const [isCustom, setIsCustom] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const providerId = provider?.configured ? provider.id : null
  const current = loaded?.provider === providerId ? loaded : null

  useEffect(() => {
    if (!providerId) return
    let cancelled = false
    requestJson<ProviderModels>(`/api/providers/${providerId}/models`)
      .catch((error): ProviderModels => ({ provider: providerId, models: [], default_model: null, error: errorText(error) }))
      .then((result) => {
        if (!cancelled) setLoaded(result)
      })
    return () => {
      cancelled = true
    }
  }, [providerId])

  useEffect(() => {
    if (!value && !isCustom && current?.default_model) onChange(current.default_model)
  }, [value, isCustom, current, onChange])

  async function refresh() {
    if (!providerId) return
    setIsRefreshing(true)
    try {
      setLoaded(await requestJson<ProviderModels>(`/api/providers/${providerId}/models?refresh=true`))
    } catch (error) {
      setLoaded({ provider: providerId, models: [], default_model: null, error: errorText(error) })
    } finally {
      setIsRefreshing(false)
    }
  }

  const models = current?.models ?? []
  const options = value && !models.includes(value) ? [value, ...models] : models

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex gap-2">
        <select
          aria-label="Model"
          value={isCustom ? CUSTOM : value}
          disabled={!providerId || !current}
          onChange={(event) => {
            const custom = event.target.value === CUSTOM
            setIsCustom(custom)
            onChange(custom ? "" : event.target.value)
          }}
          className={`${selectClass} font-mono text-[13px]`}
        >
          {!value && !isCustom && (
            <option value="">{!providerId ? "Configure a provider" : current ? "Choose a model" : "Loading models…"}</option>
          )}
          {options.map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
          <option value={CUSTOM}>Custom model ID…</option>
        </select>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onPress={() => void refresh()}
          isDisabled={!providerId || isRefreshing}
          aria-label="Reload model list"
        >
          <RefreshCw className={isRefreshing ? "animate-spin" : ""} />
        </Button>
      </div>
      {isCustom && (
        <Input
          value={value}
          onChange={(event) => onChange(event.target.value.trim())}
          placeholder="Exact model ID"
          aria-label="Custom model ID"
          className="font-mono"
        />
      )}
      {current?.error && <p className="text-[13px] text-destructive">{current.error}</p>}
      {current && !current.error && !models.length && (
        <p className="text-[13px] text-muted-foreground">
          {provider?.id === "ollama" ? "No models installed. Pull one with ollama pull, then reload." : "This credential has no chat models."}
        </p>
      )}
    </div>
  )
}
