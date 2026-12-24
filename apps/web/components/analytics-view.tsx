"use client"

import { type KeyboardEvent, useCallback, useEffect, useState } from "react"
import { RefreshCw } from "lucide-react"

import { Button } from "@/components/ui/button"
import { errorText, requestJson } from "@/lib/api"
import { formatCost, formatLatency, formatTokens } from "@/lib/format"

type Daily = { day: string; runs: number; failed_runs: number; tokens: number; total_cost_usd: number | null }
type ModelUsage = { provider: string; model: string; runs: number; tokens: number; total_cost_usd: number | null; average_latency_ms: number }
type Analytics = {
  total_runs: number
  failed_runs: number
  total_tokens: number
  total_cost_usd: number | null
  average_latency_ms: number
  by_model: ModelUsage[]
  daily: Daily[]
}

const ranges = [7, 30, 90]
const measures = {
  Tokens: { value: (day: Daily) => day.tokens, format: formatTokens },
  Runs: { value: (day: Daily) => day.runs, format: (value: number) => value.toLocaleString("en") },
  Cost: { value: (day: Daily) => day.total_cost_usd ?? 0, format: (value: number) => formatCost(value) },
}
type Measure = keyof typeof measures

function dayLabel(day: string, long = false) {
  return new Date(`${day}T00:00:00`).toLocaleDateString(undefined, {
    weekday: long ? "short" : undefined,
    day: "numeric",
    month: "short",
  })
}

function Segments<T extends string | number>({ label, options, value, onChange, render }: { label: string; options: T[]; value: T; onChange: (value: T) => void; render?: (value: T) => string }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-lg bg-secondary p-0.5">
      {options.map((option) => (
        <button
          key={option}
          onClick={() => onChange(option)}
          aria-pressed={option === value}
          className={`h-8 rounded-md px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            option === value ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {render ? render(option) : option}
        </button>
      ))}
    </div>
  )
}

/** One measure per day. Arrow keys move the readout, and the table below holds every value. */
function DailyChart({ days, measure }: { days: Daily[]; measure: Measure }) {
  const [active, setActive] = useState<number | null>(null)
  const { value, format } = measures[measure]
  const peak = Math.max(...days.map(value))
  const shown = active === null ? null : days[active]

  function handleKey(event: KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0
    if (!step) return
    event.preventDefault()
    setActive((current) => Math.min(days.length - 1, Math.max(0, (current ?? days.length - 1) + (current === null ? 0 : step))))
  }

  return (
    <div>
      <p className="h-6 text-sm" aria-live="polite">
        {shown ? (
          <>
            <span className="font-semibold tabular-nums">{format(value(shown))}</span>{" "}
            <span className="text-muted-foreground">
              on {dayLabel(shown.day, true)}
              {shown.failed_runs > 0 && `, ${shown.failed_runs} failed`}
            </span>
          </>
        ) : (
          <span className="text-muted-foreground">Busiest day: {format(peak)}</span>
        )}
      </p>
      <div
        role="group"
        tabIndex={0}
        aria-label={`${measure} per day, bar chart. Use the arrow keys to read each day.`}
        onKeyDown={handleKey}
        onMouseLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        className="mt-3 flex h-48 items-stretch rounded-md border-b outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-card"
      >
        {days.map((day, index) => {
          const amount = value(day)
          return (
            <div key={day.day} onMouseEnter={() => setActive(index)} onClick={() => setActive(index)} className="flex min-w-0 flex-1 items-end justify-center px-px">
              <div
                className={`w-full max-w-8 rounded-t bg-primary transition-opacity ${active !== null && active !== index ? "opacity-45" : ""}`}
                style={{ height: amount > 0 ? `max(3px, ${(amount / peak) * 100}%)` : 0 }}
              />
            </div>
          )
        })}
      </div>
      <div className="mt-2 flex justify-between text-[13px] text-muted-foreground">
        <span>{dayLabel(days[0].day)}</span>
        <span>{dayLabel(days[Math.floor((days.length - 1) / 2)].day)}</span>
        <span>Today</span>
      </div>
    </div>
  )
}

export function AnalyticsView() {
  const [range, setRange] = useState(30)
  const [measure, setMeasure] = useState<Measure>("Tokens")
  const [analytics, setAnalytics] = useState<Analytics | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)

  const load = useCallback(async (isCurrent: () => boolean = () => true) => {
    setIsLoading(true)
    try {
      const offset = -new Date().getTimezoneOffset()
      const result = await requestJson<Analytics>(`/api/analytics/costs?days=${range}&utc_offset_minutes=${offset}`)
      if (!isCurrent()) return
      setAnalytics(result)
      setError(null)
    } catch (caught) {
      if (isCurrent()) setError(errorText(caught))
    } finally {
      if (isCurrent()) setIsLoading(false)
    }
  }, [range])

  useEffect(() => {
    let current = true
    const timer = window.setTimeout(() => void load(() => current), 0)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [load])

  const attempts = analytics ? analytics.total_runs + analytics.failed_runs : 0
  const stats = analytics && [
    ["Runs", analytics.total_runs.toLocaleString("en")],
    ["Tokens", formatTokens(analytics.total_tokens)],
    ["Estimated cost", formatCost(analytics.total_cost_usd)],
    ["Without errors", attempts ? `${Math.floor((analytics.total_runs / attempts) * 100)}%` : "—"],
    ["Average time", formatLatency(analytics.average_latency_ms)],
  ]
  const hasMeasure = analytics?.daily.some((day) => measures[measure].value(day) > 0)
  const activeDays = analytics?.daily.filter((day) => day.runs + day.failed_runs > 0).reverse() ?? []

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:py-9">
      <div className="mx-auto max-w-6xl pb-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[1.75rem] leading-tight font-semibold">Usage and cost</h1>
            <p className="mt-1.5 text-muted-foreground">Playground runs, comparisons and test suites together.</p>
          </div>
          <div className="flex items-center gap-2">
            <Segments label="Date range" options={ranges} value={range} onChange={setRange} render={(days) => `${days} days`} />
            <Button variant="ghost" size="icon" onPress={() => void load()} isDisabled={isLoading} aria-label="Refresh">
              <RefreshCw className={isLoading ? "animate-spin" : ""} />
            </Button>
          </div>
        </div>

        {error && <p role="alert" className="mt-5 rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
        {!analytics && !error && <p className="mt-10 text-center text-muted-foreground" role="status">Loading usage…</p>}

        {analytics && stats && (
          <>
            <dl className="mt-7 flex flex-wrap gap-x-12 gap-y-5">
              {stats.map(([label, value]) => (
                <div key={label} className="flex flex-col-reverse">
                  <dt className="text-[13px] text-muted-foreground">{label}</dt>
                  <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>

            <section className="mt-8 rounded-xl border bg-card p-5" aria-labelledby="daily-title">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <h2 id="daily-title" className="font-semibold">{measure} per day</h2>
                <Segments label="Measure" options={Object.keys(measures) as Measure[]} value={measure} onChange={setMeasure} />
              </div>
              {hasMeasure ? (
                <DailyChart key={`${range}-${measure}`} days={analytics.daily} measure={measure} />
              ) : (
                <p className="py-16 text-center text-sm text-muted-foreground">
                  {measure === "Cost" && analytics.total_runs > 0
                    ? "None of these runs used a model with a known price."
                    : `No runs in the last ${range} days.`}
                </p>
              )}
              {activeDays.length > 0 && (
                <details className="mt-5 border-t pt-4 text-sm">
                  <summary className="cursor-pointer font-medium">Show as a table</summary>
                  <div className="mt-3 max-h-72 overflow-auto">
                    <table className="w-full min-w-[30rem] text-right tabular-nums">
                      <thead className="text-[13px] text-muted-foreground">
                        <tr>
                          <th className="py-2 text-left font-medium">Day</th>
                          {["Runs", "Failed", "Tokens", "Cost"].map((name) => <th key={name} className="py-2 font-medium">{name}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {activeDays.map((day) => (
                          <tr key={day.day} className="border-t">
                            <td className="py-2 text-left">{dayLabel(day.day, true)}</td>
                            <td>{day.runs}</td>
                            <td>{day.failed_runs}</td>
                            <td>{day.tokens.toLocaleString("en")}</td>
                            <td>{formatCost(day.total_cost_usd)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </section>

            {analytics.by_model.length > 0 && (
              <section className="mt-8" aria-labelledby="models-title">
                <h2 id="models-title" className="font-semibold">By model</h2>
                <div className="mt-3 overflow-x-auto rounded-xl border bg-card">
                  <table className="w-full min-w-[40rem] text-right text-sm tabular-nums">
                    <thead className="bg-muted text-[13px] text-muted-foreground">
                      <tr>
                        <th className="px-5 py-3 text-left font-medium">Model</th>
                        <th className="px-3 font-medium">Runs</th>
                        <th className="px-3 font-medium">Tokens</th>
                        <th className="px-3 font-medium">Share</th>
                        <th className="px-3 font-medium">Average time</th>
                        <th className="px-5 font-medium">Cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.by_model.map((item) => {
                        const share = analytics.total_tokens ? (item.tokens / analytics.total_tokens) * 100 : 0
                        return (
                          <tr key={`${item.provider}/${item.model}`} className="border-t">
                            <td className="px-5 py-3.5 text-left">
                              <span className="font-mono">{item.model}</span> <span className="text-muted-foreground">{item.provider}</span>
                            </td>
                            <td className="px-3">{item.runs}</td>
                            <td className="px-3">{formatTokens(item.tokens)}</td>
                            <td className="px-3">
                              <span className="inline-flex items-center gap-2">
                                <span className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary" aria-hidden>
                                  <span className="block h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
                                </span>
                                {Math.round(share)}%
                              </span>
                            </td>
                            <td className="px-3">{formatLatency(item.average_latency_ms)}</td>
                            <td className="px-5">{formatCost(item.total_cost_usd)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="mt-3 text-[13px] text-muted-foreground">
                  Costs are estimated from published prices and stay blank for local or unpriced models. Deleted runs are not included.
                </p>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  )
}
