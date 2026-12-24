"use client"

import { type FormEvent, useEffect, useMemo, useState } from "react"
import {
  Check,
  Copy,
  Download,
  GitCompare,
  Plus,
  RefreshCw,
  SendHorizontal,
  Trash2,
  Zap,
} from "lucide-react"

import { AnalyticsView } from "@/components/analytics-view"
import { Evaluations } from "@/components/evaluations"
import { MarkdownMessage } from "@/components/markdown-message"
import { ModelPicker, ProviderSelect } from "@/components/model-picker"
import { PromptLibrary } from "@/components/prompt-library"
import { SafetyChecks } from "@/components/safety-checks"
import { TestSuites } from "@/components/test-suites"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"
import { downloadRun, errorText, type ExportFormat, type Provider, requestJson } from "@/lib/api"

export type FeatureView = "Compare models" | "Prompt library" | "Cost analytics" | "Evaluations" | "Exports" | "Test suites" | "Safety checks"

type Conversation = { id: string; title: string; updated_at: string }
type ComparisonTarget = { key: number; provider: string; model: string }

type ComparisonResult = {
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

type Comparison = {
  id: string
  title: string
  prompt: string
  system_prompt: string
  created_at: string
  results: ComparisonResult[]
}

function formatCost(value: number | null) {
  return value === null ? "—" : `$${value.toFixed(value < 0.01 ? 4 : 2)}`
}

function formatTokens(value: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

function FeatureWorkspaceContent({
  view,
  providers,
  conversations,
  onUsePrompt,
  onRefresh,
}: {
  view: FeatureView
  providers: Provider[]
  conversations: Conversation[]
  onUsePrompt: (content: string, systemPrompt: string) => void
  onRefresh: () => Promise<void>
}) {
  const [notice, setNotice] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Compare models
  const [comparisons, setComparisons] = useState<Comparison[]>([])
  const [comparisonPrompt, setComparisonPrompt] = useState("")
  const [comparisonSystem, setComparisonSystem] = useState("You are a helpful assistant. Be concise and concrete.")
  const configuredProviders = useMemo(() => providers.filter((provider) => provider.configured), [providers])
  // null until edited, so the starting rows follow whichever providers are configured.
  const [editedTargets, setEditedTargets] = useState<ComparisonTarget[] | null>(null)
  const targets = useMemo<ComparisonTarget[]>(() => {
    if (editedTargets) return editedTargets
    if (!configuredProviders.length) return []
    return [0, 1].map((key) => ({ key, provider: (configuredProviders[key] ?? configuredProviders[0]).id, model: "" }))
  }, [editedTargets, configuredProviders])

  // Exports
  const [exportConversationId, setExportConversationId] = useState("")
  const [exportFormat, setExportFormat] = useState<ExportFormat>("markdown")

  async function loadComparisons() {
    const data = await requestJson<Comparison[]>("/api/comparisons")
    setComparisons(data)
  }

  useEffect(() => {
    const load = async () => {
      setNotice(null)
      try {
        if (view === "Compare models") await loadComparisons()
      } catch (error) {
        setNotice(errorText(error))
      }
    }
    void load()
  }, [view])

  function updateTarget(key: number, change: Partial<ComparisonTarget>) {
    // Several pickers can report their default model at once, so build on the latest state.
    setEditedTargets((current) => (current ?? targets).map((target) => (target.key === key ? { ...target, ...change } : target)))
  }

  function addTarget() {
    if (!configuredProviders.length) return
    setEditedTargets((current) => {
      const rows = current ?? targets
      return [...rows, { key: Math.max(-1, ...rows.map((row) => row.key)) + 1, provider: configuredProviders[0].id, model: "" }]
    })
  }

  async function submitComparison(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (targets.length < 2 || targets.some((target) => !target.model)) {
      setNotice("Choose a model for at least two targets.")
      return
    }
    if (new Set(targets.map((target) => `${target.provider}/${target.model}`)).size !== targets.length) {
      setNotice("Each target needs a different model.")
      return
    }
    setIsLoading(true)
    setNotice(null)
    try {
      const result = await requestJson<Comparison>("/api/comparisons", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: comparisonPrompt.slice(0, 80) || "Model comparison",
          prompt: comparisonPrompt,
          system_prompt: comparisonSystem,
          targets: targets.map(({ provider, model }) => ({ provider, model })),
        }),
      })
      setComparisons((current) => [result, ...current])
      await onRefresh()
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  async function deleteComparison(id: string) {
    try {
      await requestJson(`/api/comparisons/${id}`, { method: "DELETE" })
      setComparisons((current) => current.filter((item) => item.id !== id))
      setNotice("Comparison deleted.")
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  async function exportConversation() {
    if (!exportConversationId) {
      setNotice("Choose a saved run to export.")
      return
    }
    setIsLoading(true)
    try {
      await downloadRun(exportConversationId, exportFormat)
      setNotice("Download started.")
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  const header =
    view === "Compare models"
      ? {
          title: "Compare models",
          description: "Send one prompt to several models and read the replies side by side.",
        }
      : {
          title: "Exports",
          description: "Download a conversation with its response times, tokens and costs.",
        }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:py-9">
      <div className="mx-auto max-w-6xl pb-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[1.75rem] leading-tight font-semibold">{header.title}</h1>
            </div>
            <p className="mt-1.5 max-w-2xl text-muted-foreground">{header.description}</p>
          </div>
          {view === "Compare models" && (
            <Button
              onPress={() => void loadComparisons()}
              variant="outline"
              size="sm"
              isDisabled={isLoading}
            >
              <RefreshCw className={isLoading ? "animate-spin" : ""} /> Refresh
            </Button>
          )}
        </div>
        {notice && <div className="mt-5 rounded-lg bg-accent px-4 py-3 text-sm text-accent-foreground">{notice}</div>}

        {/* COMPARE MODELS */}
        {view === "Compare models" && (
          <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-8">
            <form onSubmit={submitComparison} className="space-y-4">
              <Card className="border">
                <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
                  <div className="space-y-4">
                  <label className="block text-sm font-medium">
                    Prompt
                    <Textarea
                      value={comparisonPrompt}
                      onChange={(event) => setComparisonPrompt(event.target.value)}
                      placeholder="Write the prompt every model should answer"
                      required
                      className="mt-2 h-36 resize-none"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    System instruction
                    <Textarea
                      value={comparisonSystem}
                      onChange={(event) => setComparisonSystem(event.target.value)}
                      className="mt-2 h-20 resize-none"
                    />
                  </label>
                  </div>
                  <div className="flex flex-col">
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-medium">
                        Models <span className="text-muted-foreground">({targets.length}/5)</span>
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onPress={addTarget}
                        isDisabled={!configuredProviders.length || targets.length >= 5}
                      >
                        <Plus /> Add
                      </Button>
                    </div>
                    <div className="mt-2 space-y-2">
                      {targets.map((target) => (
                        <div key={target.key} className="space-y-2 rounded-lg bg-muted p-3">
                          <div className="flex gap-2">
                            <ProviderSelect
                              providers={providers}
                              value={target.provider}
                              onChange={(provider) => updateTarget(target.key, { provider, model: "" })}
                            />
                            {targets.length > 2 && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                onPress={() => setEditedTargets(targets.filter((row) => row.key !== target.key))}
                                aria-label="Remove target"
                              >
                                <Trash2 />
                              </Button>
                            )}
                          </div>
                          <ModelPicker
                            key={target.provider}
                            provider={providers.find((provider) => provider.id === target.provider)}
                            value={target.model}
                            onChange={(model) => updateTarget(target.key, { model })}
                          />
                        </div>
                      ))}
                      {!targets.length && (
                        <p className="border rounded-lg border-dashed p-4 text-sm text-muted-foreground">
                          Configure a provider in .env and restart the API to compare models.
                        </p>
                      )}
                    </div>
                    <Button type="submit" className="mt-4 self-end" isDisabled={isLoading || targets.length < 2 || !comparisonPrompt.trim()}>
                      <GitCompare /> {isLoading ? "Waiting for every model…" : `Compare ${targets.length || ""} models`}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </form>

            <div className="space-y-4">
              {comparisons.length ? (
                comparisons.map((comparison) => {
                  const completedResults = comparison.results.filter((r) => r.status === "complete")
                  const minLatency = completedResults.length
                    ? Math.min(...completedResults.map((r) => r.latency_ms))
                    : null
                  const pricedResults = completedResults.filter((r) => r.cost_usd !== null)
                  const minCost = pricedResults.length
                    ? Math.min(...pricedResults.map((r) => r.cost_usd as number))
                    : null

                  return (
                    <Card key={comparison.id} className="border">
                      <CardHeader className="border-b">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <CardTitle className="text-sm">{comparison.title}</CardTitle>
                          <div className="flex items-center gap-2">
                            <Badge variant="outline">
                              {comparison.results.length} models
                            </Badge>
                            <Button
                              variant="ghost"
                              size="icon-xs"
                              className="text-muted-foreground hover:text-destructive"
                              onPress={() => void deleteComparison(comparison.id)}
                              aria-label="Delete comparison"
                            >
                              <Trash2 className="size-3.5" />
                            </Button>
                          </div>
                        </div>
                        <CardDescription className="line-clamp-2">{comparison.prompt}</CardDescription>
                      </CardHeader>
                      <CardContent className={`grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2 ${comparison.results.length === 3 || comparison.results.length > 4 ? "xl:grid-cols-3" : ""}`}>
                        {comparison.results.map((result) => {
                          const isFastest = minLatency !== null && result.latency_ms === minLatency && completedResults.length > 1
                          const isLowestCost =
                            minCost !== null && result.cost_usd === minCost && pricedResults.length > 1

                          return (
                            <article key={result.id} className="flex min-w-0 flex-col justify-between rounded-lg border p-4 [&_.prose-reply]:text-sm [&_.prose-reply]:leading-6">
                              <div>
                                <div className="flex items-center justify-between gap-2">
                                  <p className="font-mono text-sm font-medium">
                                    {result.provider} / {result.model}
                                  </p>
                                  <div className="flex items-center gap-1">
                                    {isFastest && (
                                      <Badge variant="secondary" className="text-[13px] gap-0.5 px-1 py-0">
                                        <Zap className="size-2.5 text-amber-500" /> Fastest
                                      </Badge>
                                    )}
                                    {isLowestCost && (
                                      <Badge variant="outline" className="text-[13px] px-1 py-0 border-success/40 text-success">
                                        Lowest cost
                                      </Badge>
                                    )}
                                    {result.status === "error" && <Badge variant="destructive">Failed</Badge>}
                                  </div>
                                </div>
                                <div className="mt-3 max-h-[28rem] overflow-y-auto pr-1">
                                  {result.error ? (
                                    <p className="text-sm break-words text-destructive">{result.error}</p>
                                  ) : (
                                    <MarkdownMessage content={result.response} />
                                  )}
                                </div>
                              </div>
                              <div className="mt-3 flex items-center justify-between border-t pt-2 text-[13px] text-muted-foreground">
                                <div className="flex gap-3">
                                  <span>{(result.latency_ms / 1000).toFixed(1)}s</span>
                                  <span>{formatTokens(result.prompt_tokens + result.completion_tokens)} tokens</span>
                                  <span>{formatCost(result.cost_usd)}</span>
                                </div>
                                <div className="flex items-center gap-1">
                                  <TooltipTrigger>
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      onPress={async () => {
                                        await navigator.clipboard.writeText(result.response)
                                        setCopiedId(result.id)
                                        window.setTimeout(() => setCopiedId(null), 1400)
                                      }}
                                      aria-label="Copy response"
                                    >
                                      {copiedId === result.id ? <Check /> : <Copy />}
                                    </Button>
                                    <Tooltip>{copiedId === result.id ? "Copied" : "Copy response"}</Tooltip>
                                  </TooltipTrigger>
                                  <TooltipTrigger>
                                    <Button
                                      variant="ghost"
                                      size="icon-xs"
                                      onPress={() => onUsePrompt(result.response, comparison.system_prompt)}
                                      aria-label="Use as prompt"
                                    >
                                      <SendHorizontal />
                                    </Button>
                                    <Tooltip>Use as new prompt in playground</Tooltip>
                                  </TooltipTrigger>
                                </div>
                              </div>
                            </article>
                          )
                        })}
                      </CardContent>
                    </Card>
                  )
                })
              ) : (
                <Card className="border">
                  <CardContent className="py-12 text-center text-sm text-muted-foreground">
                    Your comparisons will appear here.
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        )}

        {/* EXPORTS */}
        {view === "Exports" && (
          <div className="mt-6 max-w-2xl">
            <Card className="border">
              <CardHeader className="border-b">
                <CardTitle>Export a saved run</CardTitle>
                <CardDescription>
                  Every format includes the messages. Markdown, CSV and JSON also include run statistics.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <label className="block text-sm font-medium">
                  Saved run
                  <select
                    value={exportConversationId}
                    onChange={(event) => setExportConversationId(event.target.value)}
                    className="field-select mt-2"
                  >
                    <option value="">Choose a run…</option>
                    {conversations.map((conversation) => (
                      <option key={conversation.id} value={conversation.id}>
                        {conversation.title}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-medium">
                  Format
                  <select
                    value={exportFormat}
                    onChange={(event) => setExportFormat(event.target.value as ExportFormat)}
                    className="field-select mt-2"
                  >
                    <option value="markdown">Markdown (.md)</option>
                    <option value="json">JSON (.json)</option>
                    <option value="csv">CSV (.csv)</option>
                    <option value="html">HTML (.html)</option>
                  </select>
                </label>
                <Button
                  onPress={() => void exportConversation()}
                  isDisabled={isLoading || !conversations.length}
                >
                  <Download /> {isLoading ? "Preparing…" : "Download export"}
                </Button>
                {!conversations.length && (
                  <p className="text-sm text-muted-foreground">Run and save a prompt before exporting it.</p>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  )
}

export function FeatureWorkspace(props: {
  view: FeatureView
  providers: Provider[]
  conversations: Conversation[]
  onUsePrompt: (content: string, systemPrompt: string) => void
  onRefresh: () => Promise<void>
}) {
  if (props.view === "Prompt library") return <PromptLibrary onUsePrompt={props.onUsePrompt} />
  if (props.view === "Test suites") return <TestSuites providers={props.providers} onRefresh={props.onRefresh} />
  if (props.view === "Evaluations") return <Evaluations conversations={props.conversations} />
  if (props.view === "Safety checks") {
    return (
      <SafetyChecks onUsePrompt={(content) => props.onUsePrompt(content, "You are a helpful assistant.")} />
    )
  }
  if (props.view === "Cost analytics") return <AnalyticsView />
  return <FeatureWorkspaceContent {...props} />
}
