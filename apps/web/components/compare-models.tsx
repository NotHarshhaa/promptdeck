"use client"

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react"
import { Check, ChevronDown, CircleDollarSign, CircleX, Copy, GitCompare, MessageSquareText, Plus, Trash2, X, Zap } from "lucide-react"

import { MarkdownMessage } from "@/components/markdown-message"
import { ModelPicker } from "@/components/model-picker"
import { ConfirmDialog, EmptyState, ErrorMessage, Screen, ScreenHeader } from "@/components/screen"
import { Button } from "@/components/ui/button"
import { IconAction } from "@/components/ui/icon-action"
import { Textarea } from "@/components/ui/textarea"
import { errorText, type Provider, requestJson } from "@/lib/api"
import { formatCost, formatDate, formatLatency, formatTokens } from "@/lib/format"

const MAX_MODELS = 5

type Target = { key: number; provider: string; model: string }

type Result = {
  id: string
  provider: string
  model: string
  response: string
  status: "complete" | "error"
  latency_ms: number
  prompt_tokens: number
  completion_tokens: number
  cost_usd: number | null
  error?: string | null
}

type Comparison = { id: string; title: string; prompt: string; system_prompt: string; created_at: string; results: Result[] }

type Try = (content: string, systemPrompt: string, model: { provider: string; model: string }) => void

/** The lowest value as it is shown, when there are at least two to compare and they do not all read the same. */
function best(values: number[], format: (value: number) => string) {
  return new Set(values.map(format)).size > 1 ? format(Math.min(...values)) : null
}

function Results({ comparison, onTry }: { comparison: Comparison; onTry: Try }) {
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const answered = comparison.results.filter((result) => result.status === "complete")
  const fastest = best(
    answered.map((result) => result.latency_ms),
    formatLatency
  )
  const cheapest = best(
    answered.flatMap((result) => (result.cost_usd === null ? [] : [result.cost_usd])),
    formatCost
  )

  async function copy(result: Result) {
    try {
      await navigator.clipboard.writeText(result.response)
      setCopiedId(result.id)
      window.setTimeout(() => setCopiedId(null), 1400)
    } catch {
      // Clipboard access was refused; the reply can still be selected by hand.
    }
  }

  return (
    <div
      className={`grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-2 ${comparison.results.length === 3 || comparison.results.length > 4 ? "xl:grid-cols-3" : ""}`}
    >
      {comparison.results.map((result) => {
        const isFastest = result.status === "complete" && formatLatency(result.latency_ms) === fastest
        const isCheapest = result.cost_usd !== null && formatCost(result.cost_usd) === cheapest
        return (
          <article key={result.id} className="flex min-w-0 flex-col rounded-xl border bg-card">
            <header className="border-b px-4 py-3">
              <h3 className="truncate font-mono text-sm font-medium" title={result.model}>
                {result.model}
              </h3>
              <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted-foreground tabular-nums">
                {result.status === "error" ? (
                  <span className="flex items-center gap-1 text-destructive">
                    <CircleX className="size-3.5" /> No reply
                  </span>
                ) : (
                  <>
                    <span className={`flex items-center gap-1 ${isFastest ? "font-medium text-success" : ""}`}>
                      {isFastest && <Zap className="size-3.5" />}
                      {formatLatency(result.latency_ms)}
                      {isFastest && " fastest"}
                    </span>
                    <span>{formatTokens(result.prompt_tokens + result.completion_tokens)} tokens</span>
                    {result.cost_usd !== null && (
                      <span className={`flex items-center gap-1 ${isCheapest ? "font-medium text-success" : ""}`}>
                        {isCheapest && <CircleDollarSign className="size-3.5" />}
                        {formatCost(result.cost_usd)}
                        {isCheapest && " cheapest"}
                      </span>
                    )}
                  </>
                )}
              </p>
            </header>
            <div className="max-h-[32rem] flex-1 overflow-y-auto px-4 py-4 [&_.prose-reply]:text-sm [&_.prose-reply]:leading-6">
              {result.error ? <p className="text-sm break-words text-destructive">{result.error}</p> : <MarkdownMessage content={result.response} />}
            </div>
            <footer className="flex items-center justify-between gap-2 border-t p-2">
              <Button variant="ghost" size="sm" onPress={() => onTry(comparison.prompt, comparison.system_prompt, result)}>
                <MessageSquareText /> Continue in playground
              </Button>
              {result.status === "complete" && (
                <IconAction
                  icon={copiedId === result.id ? Check : Copy}
                  label={copiedId === result.id ? "Copied" : "Copy reply"}
                  onPress={() => void copy(result)}
                />
              )}
            </footer>
          </article>
        )
      })}
    </div>
  )
}

export function CompareModels({
  providers,
  onTry,
  onOpenProviders,
  onRefresh,
}: {
  providers: Provider[]
  onTry: Try
  onOpenProviders: () => void
  onRefresh: () => Promise<void>
}) {
  const [comparisons, setComparisons] = useState<Comparison[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [toDelete, setToDelete] = useState<Comparison | null>(null)
  const [prompt, setPrompt] = useState("")
  const [systemPrompt, setSystemPrompt] = useState("You are a helpful assistant. Be concise and concrete.")
  const [running, setRunning] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const promptRef = useRef<HTMLTextAreaElement>(null)

  const configured = useMemo(() => providers.filter((provider) => provider.configured), [providers])
  // null until edited, so the starting rows follow whichever providers are configured.
  const [editedTargets, setEditedTargets] = useState<Target[] | null>(null)
  const targets = useMemo<Target[]>(() => {
    if (editedTargets) return editedTargets
    if (!configured.length) return []
    return [0, 1].map((key) => ({ key, provider: (configured[key] ?? configured[0]).id, model: "" }))
  }, [editedTargets, configured])

  const chosen = targets.filter((target) => target.model).map((target) => `${target.provider}/${target.model}`)
  const hasRepeat = new Set(chosen).size !== chosen.length

  useEffect(() => {
    let cancelled = false
    requestJson<Comparison[]>("/api/comparisons")
      .then((result) => {
        if (cancelled) return
        setComparisons(result)
        setOpenId(result[0]?.id ?? null)
      })
      .catch((caught) => !cancelled && setError(errorText(caught)))
    return () => {
      cancelled = true
    }
  }, [])

  /** What the rows above already use from the same provider, or null while one of them is still choosing. */
  function takenAbove(index: number) {
    const above = targets.slice(0, index).filter((target) => target.provider === targets[index].provider)
    return above.every((target) => target.model) ? above.map((target) => target.model) : null
  }

  function updateTarget(key: number, change: Partial<Target>) {
    // Several pickers can report their default model at once, so build on the latest state.
    setEditedTargets((current) => (current ?? targets).map((target) => (target.key === key ? { ...target, ...change } : target)))
  }

  function addTarget() {
    setEditedTargets((current) => {
      const rows = current ?? targets
      return [...rows, { key: Math.max(-1, ...rows.map((row) => row.key)) + 1, provider: configured[0].id, model: "" }]
    })
  }

  function reuse(comparison: Comparison) {
    setPrompt(comparison.prompt)
    setSystemPrompt(comparison.system_prompt)
    const usable = comparison.results.filter((result) => configured.some((provider) => provider.id === result.provider))
    if (usable.length > 1) setEditedTargets(usable.map(({ provider, model }, key) => ({ key, provider, model })))
    promptRef.current?.focus()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (running) return
    setRunning(targets.map((target) => target.model))
    setError(null)
    try {
      const result = await requestJson<Comparison>("/api/comparisons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: prompt.trim().split("\n", 1)[0].slice(0, 80),
          prompt,
          system_prompt: systemPrompt,
          targets: targets.map(({ provider, model }) => ({ provider, model })),
        }),
      })
      setComparisons((current) => [result, ...(current ?? [])])
      setOpenId(result.id)
      void onRefresh()
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setRunning(null)
    }
  }

  async function remove(id: string) {
    await requestJson(`/api/comparisons/${id}`, { method: "DELETE" })
    setComparisons((current) => (current ?? []).filter((item) => item.id !== id))
  }

  return (
    <Screen>
      <ScreenHeader title="Compare models" description="Send one prompt to up to five models and read the replies side by side." />

      {providers.length > 0 && !configured.length ? (
        <EmptyState title="Connect a provider first" action={<Button onPress={onOpenProviders}>Set up a provider</Button>}>
          Comparing needs at least one connected provider with two models.
        </EmptyState>
      ) : (
        <form
          onSubmit={submit}
          className="mt-7 grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-xl border bg-card lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
        >
          <div className="flex flex-col gap-4 p-5">
            <label className="flex flex-1 flex-col text-sm font-medium">
              Prompt
              <Textarea
                ref={promptRef}
                required
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Write the prompt every model should answer"
                className="mt-2 max-h-96 min-h-36 flex-1 resize-none"
              />
            </label>
            <label className="block text-sm font-medium">
              System instruction
              <Textarea value={systemPrompt} onChange={(event) => setSystemPrompt(event.target.value)} className="mt-2 max-h-48 min-h-16 resize-none" />
            </label>
          </div>
          <div className="flex flex-col border-t bg-muted/50 p-5 lg:border-t-0 lg:border-l">
            <h2 className="text-sm font-medium">Models</h2>
            <ul className="mt-2 space-y-2">
              {targets.map((target, index) => (
                <li key={target.key} className="flex items-center gap-1">
                  <div className="min-w-0 flex-1">
                    <ModelPicker
                      providers={providers}
                      provider={providers.find((provider) => provider.id === target.provider)}
                      model={target.model}
                      taken={takenAbove(index)}
                      isDisabled={running !== null}
                      onChange={(provider, model) => updateTarget(target.key, { provider, model })}
                    />
                  </div>
                  {targets.length > 2 && (
                    <IconAction
                      icon={X}
                      size="icon-sm"
                      label={`Remove ${target.model || "model"}`}
                      onPress={() => setEditedTargets(targets.filter((row) => row.key !== target.key))}
                    />
                  )}
                </li>
              ))}
            </ul>
            {targets.length > 0 && targets.length < MAX_MODELS && (
              <Button type="button" variant="ghost" size="sm" className="mt-2 self-start" onPress={addTarget}>
                <Plus /> Add a model
              </Button>
            )}
            <div className="mt-auto pt-5">
              {hasRepeat && <p className="mb-3 text-sm text-muted-foreground">Choose a different model in each row.</p>}
              <Button
                type="submit"
                size="lg"
                className="w-full"
                isDisabled={running !== null || hasRepeat || chosen.length < 2 || chosen.length !== targets.length || !prompt.trim()}
              >
                <GitCompare /> {running ? "Waiting for every model…" : targets.length ? `Compare ${targets.length} models` : "Compare models"}
              </Button>
            </div>
          </div>
        </form>
      )}
      <ErrorMessage>{error}</ErrorMessage>

      {running && (
        <div role="status" className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {running.map((model) => (
            <div key={model} className="rounded-xl border border-dashed p-4">
              <p className="truncate font-mono text-sm font-medium">{model}</p>
              <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                <span className="size-2 animate-pulse rounded-full bg-primary" /> Writing a reply
              </p>
            </div>
          ))}
        </div>
      )}

      {comparisons && comparisons.length > 0 && (
        <section className="mt-10">
          <h2 className="text-lg font-semibold">Results</h2>
          <ul className="mt-3 border-t">
            {comparisons.map((comparison) => {
              const isOpen = comparison.id === openId
              return (
                <li key={comparison.id} className="border-b">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setOpenId(isOpen ? null : comparison.id)}
                      aria-expanded={isOpen}
                      className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-3.5 text-left outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{comparison.title}</span>
                        <span className="block truncate text-[13px] text-muted-foreground">
                          {formatDate(comparison.created_at)}, {comparison.results.map((result) => result.model).join(", ")}
                        </span>
                      </span>
                    </button>
                    <Button variant="ghost" size="sm" onPress={() => reuse(comparison)}>
                      Run again
                    </Button>
                    <IconAction icon={Trash2} size="icon-sm" label="Delete comparison" onPress={() => setToDelete(comparison)} />
                  </div>
                  {isOpen && (
                    <div className="pb-6">
                      {comparison.prompt.trim() !== comparison.title && (
                        <p className="mb-4 max-h-40 overflow-y-auto rounded-lg bg-accent px-4 py-3 text-sm break-words whitespace-pre-wrap text-accent-foreground">
                          {comparison.prompt}
                        </p>
                      )}
                      <Results comparison={comparison} onTry={onTry} />
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {comparisons?.length === 0 && !running && configured.length > 0 && (
        <EmptyState title="No comparisons yet">Each comparison is kept here with its replies, speed and cost.</EmptyState>
      )}

      {toDelete && (
        <ConfirmDialog title="Delete this comparison?" action="Delete" onConfirm={() => remove(toDelete.id)} onClose={() => setToDelete(null)}>
          “{toDelete.title}” and its {toDelete.results.length} replies will be gone for good.
        </ConfirmDialog>
      )}
    </Screen>
  )
}
