"use client"

import { useId } from "react"

import { ModelPicker } from "@/components/model-picker"
import { Segmented } from "@/components/ui/segmented"
import { Slider } from "@/components/ui/slider"
import { Textarea } from "@/components/ui/textarea"
import type { Provider } from "@/lib/api"
import { formatCost, formatLatency, formatTokens } from "@/lib/format"
import { defaultPreferences } from "@/lib/preferences"
import type { RunMetric, UsageToday } from "@/lib/workspace"

export type InspectorProps = {
  providers: Provider[]
  provider: Provider | undefined
  model: string
  onChooseModel: (providerId: string, model: string) => void
  temperature: number | null
  setTemperature: (value: number | null) => void
  maxTokens: number
  setMaxTokens: (value: number) => void
  systemPrompt: string
  setSystemPrompt: (value: string) => void
  lastRun: RunMetric | null
  usage: UsageToday | null
}

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const share = Math.min(100, (used / limit) * 100)
  return (
    <div>
      <div className="flex justify-between gap-3">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {formatTokens(used)} of {formatTokens(limit)}
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden>
        <div className={`h-full rounded-full ${share >= 90 ? "bg-destructive" : "bg-primary"}`} style={{ width: `${share}%` }} />
      </div>
    </div>
  )
}

export function InspectorPanel({
  providers,
  provider,
  model,
  onChooseModel,
  temperature,
  setTemperature,
  maxTokens,
  setMaxTokens,
  systemPrompt,
  setSystemPrompt,
  lastRun,
  usage,
}: InspectorProps) {
  const systemId = useId()
  const tokenCap = usage?.max_output_tokens || 32768
  const stats = lastRun && [
    ["Response time", formatLatency(lastRun.latency_ms)],
    ["Prompt tokens", formatTokens(lastRun.prompt_tokens)],
    ["Reply tokens", formatTokens(lastRun.completion_tokens)],
    ["Estimated cost", formatCost(lastRun.cost_usd)],
  ]

  return (
    <div className="space-y-6 p-5">
      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Model</h2>
        <ModelPicker providers={providers} provider={provider} model={model} onChange={onChooseModel} />
      </section>

      <section>
        <div className="flex items-center justify-between gap-3 text-sm">
          <label htmlFor={systemId} className="font-semibold">
            System instruction
          </label>
          {systemPrompt !== defaultPreferences.systemPrompt && (
            <button
              type="button"
              onClick={() => setSystemPrompt(defaultPreferences.systemPrompt)}
              className="rounded text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              Reset
            </button>
          )}
        </div>
        <Textarea
          id={systemId}
          value={systemPrompt}
          onChange={(event) => setSystemPrompt(event.target.value)}
          className="mt-2 max-h-80 min-h-32 resize-none"
        />
      </section>

      <section>
        <div className="flex items-center justify-between text-sm">
          <h2 className="font-semibold">Temperature</h2>
          {temperature !== null && <span className="text-muted-foreground tabular-nums">{temperature.toFixed(1)}</span>}
        </div>
        <Segmented
          label="Temperature setting"
          className="mt-2"
          options={["Model default", "Custom"]}
          value={temperature === null ? "Model default" : "Custom"}
          onChange={(choice) => setTemperature(choice === "Custom" ? (temperature ?? 0.7) : null)}
        />
        {temperature !== null && (
          <>
            <Slider
              aria-label="Temperature"
              minValue={0}
              maxValue={2}
              step={0.1}
              value={temperature}
              onChange={(value) => setTemperature(Number(value))}
              className="mt-4"
            />
            <p className="mt-3 text-[13px] text-muted-foreground">
              Lower is more focused, higher is more varied. Many newer models reject this setting.
            </p>
          </>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between text-sm">
          <h2 className="font-semibold">Longest reply</h2>
          <span className="text-muted-foreground tabular-nums">{maxTokens.toLocaleString("en")} tokens</span>
        </div>
        {tokenCap > 1024 && (
          <Slider
            aria-label="Maximum tokens"
            minValue={1024}
            maxValue={tokenCap}
            step={1024}
            value={maxTokens}
            onChange={(value) => setMaxTokens(Number(value))}
            className="mt-4"
          />
        )}
      </section>

      {usage && (usage.daily_runs > 0 || usage.daily_tokens > 0) && (
        <section className="space-y-3 text-sm">
          <h2 className="font-semibold">Used today</h2>
          {usage.daily_runs > 0 && <UsageBar label="Runs" used={usage.runs} limit={usage.daily_runs} />}
          {usage.daily_tokens > 0 && <UsageBar label="Tokens" used={usage.tokens} limit={usage.daily_tokens} />}
          <p className="text-[13px] text-muted-foreground">
            Shared by everyone. Resets at{" "}
            {new Date(usage.resets_at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}.
          </p>
        </section>
      )}

      {stats && (
        <section className="rounded-xl bg-muted p-4">
          <h2 className="text-sm font-semibold">Last run</h2>
          <dl className="mt-3 space-y-2 text-sm">
            {stats.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-medium tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {lastRun.token_source === "estimated" && (
            <p className="mt-3 text-[13px] text-muted-foreground">Token counts are estimated for this run.</p>
          )}
        </section>
      )}
    </div>
  )
}
