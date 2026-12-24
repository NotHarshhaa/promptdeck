"use client"

import { type FormEvent, useEffect, useMemo, useState } from "react"
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  GitCompare,
  ListChecks,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  SendHorizontal,
  Trash2,
  Zap,
  XCircle,
} from "lucide-react"

import { MarkdownMessage } from "@/components/markdown-message"
import { ModelPicker, ProviderSelect } from "@/components/model-picker"
import { QualityWorkspace, type QualityView } from "@/components/quality-workspace"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"
import { API_URL, errorText, type Provider, requestJson } from "@/lib/api"

export type FeatureView = "Compare models" | "Prompt library" | "Cost analytics" | "Evaluations" | "Exports" | QualityView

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

type PromptRevision = {
  id: string
  version: number
  content: string
  system_prompt: string
  change_note?: string | null
  created_at: string
}

type PromptTemplate = {
  id: string
  title: string
  description: string
  category: string
  tags: string[]
  content: string
  system_prompt: string
  latest_version: number
  updated_at: string
  revisions: PromptRevision[]
}

type CostBreakdown = {
  provider: string
  model: string
  runs: number
  tokens: number
  total_cost_usd: number | null
  average_latency_ms: number
}

type CostAnalytics = {
  total_runs: number
  total_tokens: number
  total_cost_usd: number | null
  by_model: CostBreakdown[]
}

type EvaluationResult = {
  id: string
  assertion_type: string
  expected: string | null
  passed: boolean
  detail: string
}

type Evaluation = {
  id: string
  title: string
  passed: boolean
  created_at: string
  results: EvaluationResult[]
}

type PromptDraft = {
  title: string
  description: string
  category: string
  tags: string
  content: string
  system_prompt: string
}

const assertionLabels: Record<string, string> = {
  contains: "Contains text",
  not_contains: "Does not contain",
  equals: "Equals",
  json_valid: "Valid JSON",
  max_length: "Maximum length",
}

const blankDraft: PromptDraft = {
  title: "",
  description: "",
  category: "General",
  tags: "",
  content: "",
  system_prompt: "You are a helpful assistant.",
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
  const [comparisonPrompt, setComparisonPrompt] = useState("Explain a safe canary deployment strategy for a production API.")
  const [comparisonSystem, setComparisonSystem] = useState("You are a senior platform engineer. Be concise and concrete.")
  const configuredProviders = useMemo(() => providers.filter((provider) => provider.configured), [providers])
  // null until edited, so the starting rows follow whichever providers are configured.
  const [editedTargets, setEditedTargets] = useState<ComparisonTarget[] | null>(null)
  const targets = useMemo<ComparisonTarget[]>(() => {
    if (editedTargets) return editedTargets
    if (!configuredProviders.length) return []
    return [0, 1].map((key) => ({ key, provider: (configuredProviders[key] ?? configuredProviders[0]).id, model: "" }))
  }, [editedTargets, configuredProviders])

  // Prompt library
  const [prompts, setPrompts] = useState<PromptTemplate[]>([])
  const [selectedPrompt, setSelectedPrompt] = useState<PromptTemplate | null>(null)
  const [draft, setDraft] = useState<PromptDraft>(blankDraft)
  const [promptSearch, setPromptSearch] = useState("")
  const [selectedCategory, setSelectedCategory] = useState("all")

  // Cost analytics
  const [analytics, setAnalytics] = useState<CostAnalytics | null>(null)

  // Evaluations
  const [evaluations, setEvaluations] = useState<Evaluation[]>([])
  const [evaluationTitle, setEvaluationTitle] = useState("Response evaluation")
  const [evaluationOutput, setEvaluationOutput] = useState("")
  const [assertionType, setAssertionType] = useState("contains")
  const [assertionValue, setAssertionValue] = useState("")

  // Exports
  const [exportConversationId, setExportConversationId] = useState("")
  const [exportFormat, setExportFormat] = useState("markdown")

  async function loadComparisons() {
    const data = await requestJson<Comparison[]>("/api/comparisons")
    setComparisons(data)
  }

  async function loadPrompts() {
    const data = await requestJson<PromptTemplate[]>("/api/prompts")
    setPrompts(data)
  }

  async function loadAnalytics() {
    setAnalytics(await requestJson<CostAnalytics>("/api/analytics/costs"))
  }

  async function loadEvaluations() {
    setEvaluations(await requestJson<Evaluation[]>("/api/evaluations"))
  }

  useEffect(() => {
    const load = async () => {
      setNotice(null)
      try {
        if (view === "Compare models") await loadComparisons()
        if (view === "Prompt library") await loadPrompts()
        if (view === "Cost analytics") await loadAnalytics()
        if (view === "Evaluations") await loadEvaluations()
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

  async function selectPrompt(id: string) {
    try {
      const prompt = await requestJson<PromptTemplate>(`/api/prompts/${id}`)
      setSelectedPrompt(prompt)
      setDraft({
        title: prompt.title,
        description: prompt.description,
        category: prompt.category,
        tags: prompt.tags.join(", "),
        content: prompt.content,
        system_prompt: prompt.system_prompt,
      })
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  function newPrompt() {
    setSelectedPrompt(null)
    setDraft(blankDraft)
    setNotice(null)
  }

  async function savePrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsLoading(true)
    setNotice(null)
    const body = {
      title: draft.title,
      description: draft.description,
      category: draft.category,
      tags: draft.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      content: draft.content,
      system_prompt: draft.system_prompt,
      change_note: selectedPrompt ? "Edited in workspace" : "Initial version",
    }
    try {
      const saved = await requestJson<PromptTemplate>(
        selectedPrompt ? `/api/prompts/${selectedPrompt.id}` : "/api/prompts",
        {
          method: selectedPrompt ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      )
      setSelectedPrompt(saved)
      setPrompts((current) => [saved, ...current.filter((item) => item.id !== saved.id)])
      setNotice(`Saved ${saved.title} as version ${saved.latest_version}.`)
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  async function deletePrompt(id: string) {
    try {
      await requestJson(`/api/prompts/${id}`, { method: "DELETE" })
      setPrompts((current) => current.filter((item) => item.id !== id))
      if (selectedPrompt?.id === id) {
        newPrompt()
      }
      setNotice("Prompt template deleted.")
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  async function restoreRevision(version: number) {
    if (!selectedPrompt) return
    setIsLoading(true)
    try {
      const restored = await requestJson<PromptTemplate>(
        `/api/prompts/${selectedPrompt.id}/revisions/${version}/restore`,
        { method: "POST" }
      )
      setSelectedPrompt(restored)
      setDraft({
        title: restored.title,
        description: restored.description,
        category: restored.category,
        tags: restored.tags.join(", "),
        content: restored.content,
        system_prompt: restored.system_prompt,
      })
      setPrompts((current) => [restored, ...current.filter((item) => item.id !== restored.id)])
      setNotice(`Restored version ${version} into new version ${restored.latest_version}.`)
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  async function submitEvaluation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsLoading(true)
    setNotice(null)
    try {
      const result = await requestJson<Evaluation>("/api/evaluations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: evaluationTitle,
          output: evaluationOutput,
          assertions: [{ type: assertionType, value: assertionType === "json_valid" ? null : assertionValue }],
        }),
      })
      setEvaluations((current) => [result, ...current])
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  async function deleteEvaluation(id: string) {
    try {
      await requestJson(`/api/evaluations/${id}`, { method: "DELETE" })
      setEvaluations((current) => current.filter((item) => item.id !== id))
      setNotice("Evaluation record deleted.")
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
      const response = await fetch(`${API_URL}/api/exports/conversations/${exportConversationId}?format=${exportFormat}`)
      if (!response.ok) throw new Error("The selected run could not be exported.")
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = `promptdeck-export.${exportFormat === "markdown" ? "md" : exportFormat}`
      link.click()
      URL.revokeObjectURL(url)
      setNotice("Download started.")
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  const promptCategories = useMemo(() => {
    const set = new Set(prompts.map((p) => p.category).filter(Boolean))
    return ["all", ...Array.from(set)]
  }, [prompts])

  const filteredPrompts = useMemo(() => {
    return prompts.filter((prompt) => {
      const matchesSearch =
        !promptSearch.trim() ||
        prompt.title.toLowerCase().includes(promptSearch.toLowerCase()) ||
        prompt.tags.some((t) => t.toLowerCase().includes(promptSearch.toLowerCase()))
      const matchesCategory = selectedCategory === "all" || prompt.category === selectedCategory
      return matchesSearch && matchesCategory
    })
  }, [prompts, promptSearch, selectedCategory])

  const header =
    view === "Compare models"
      ? {
          title: "Compare models",
          description: "Send one prompt to several models and read the replies side by side.",
        }
      : view === "Prompt library"
        ? {
            title: "Prompt library",
            description: "Save prompts you reuse. Every edit is kept, so you can go back to any version.",
          }
        : view === "Cost analytics"
          ? {
              title: "Cost analytics",
              description: "What your runs, comparisons and test suites have used so far.",
            }
          : view === "Evaluations"
            ? {
                title: "Evaluations",
                description: "Check a reply against a rule, such as valid JSON or required text, and keep the result.",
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
          {view !== "Exports" && (
            <Button
              onPress={() => {
                if (view === "Compare models") void loadComparisons()
                if (view === "Prompt library") void loadPrompts()
                if (view === "Cost analytics") void loadAnalytics()
                if (view === "Evaluations") void loadEvaluations()
              }}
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
          <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[360px_minmax(0,1fr)]">
            <form onSubmit={submitComparison} className="space-y-4">
              <Card className="border">
                <CardHeader className="border-b">
                  <CardTitle>New comparison</CardTitle>
                  <CardDescription>Pick two to five models. They can come from the same provider.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <label className="block text-sm font-medium">
                    Prompt
                    <Textarea
                      value={comparisonPrompt}
                      onChange={(event) => setComparisonPrompt(event.target.value)}
                      className="mt-2 h-28 resize-none"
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
                  <div>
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
                  </div>
                  <Button type="submit" className="w-full" isDisabled={isLoading || targets.length < 2}>
                    <GitCompare /> {isLoading ? "Comparing…" : "Compare"}
                  </Button>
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
                      <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">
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
                                <div className="mt-3 max-h-96 overflow-y-auto pr-1">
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

        {/* PROMPT LIBRARY */}
        {view === "Prompt library" && (
          <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[280px_minmax(0,1fr)_240px]">
            <div>
              <Button onPress={newPrompt} size="sm" className="w-full">
                <Plus /> New template
              </Button>
              <div className="mt-3 space-y-2">
                <Input
                  value={promptSearch}
                  onChange={(e) => setPromptSearch(e.target.value)}
                  placeholder="Filter templates…"
                  aria-label="Search prompt templates"
                />
                {promptCategories.length > 2 && (
                  <div className="flex flex-wrap gap-1">
                    {promptCategories.map((cat) => (
                      <button
                        key={cat}
                        onClick={() => setSelectedCategory(cat)}
                        className={`rounded-full border px-3 py-0.5 text-[13px] transition-colors ${
                          selectedCategory === cat ? "border-foreground bg-muted font-medium" : "text-muted-foreground"
                        }`}
                      >
                        {cat === "all" ? "All" : cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="mt-3 space-y-2">
                {filteredPrompts.length ? (
                  filteredPrompts.map((prompt) => (
                    <div
                      key={prompt.id}
                      className={`group flex items-center justify-between gap-1 rounded-lg border bg-card p-3 transition-colors ${
                        selectedPrompt?.id === prompt.id ? "border-primary bg-accent" : "hover:border-input hover:bg-muted"
                      }`}
                    >
                      <button
                        onClick={() => void selectPrompt(prompt.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-sm font-medium">{prompt.title}</p>
                        <p className="mt-1 text-[13px] text-muted-foreground">
                          {prompt.category} · v{prompt.latest_version}
                        </p>
                      </button>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        className="group-hover:opacity-100 focus-visible:opacity-100 lg:opacity-0 hover:text-destructive"
                        onPress={() => void deletePrompt(prompt.id)}
                        aria-label={`Delete ${prompt.title}`}
                      >
                        <Trash2 className="size-3" />
                      </Button>
                    </div>
                  ))
                ) : (
                  <p className="border rounded-lg border-dashed p-4 text-sm text-muted-foreground">
                    {promptSearch ? "No matching templates." : "Save a template to build your library."}
                  </p>
                )}
              </div>
            </div>

            <form onSubmit={savePrompt}>
              <Card className="border">
                <CardHeader className="border-b">
                  <div className="flex items-center justify-between gap-3">
                    <CardTitle>{selectedPrompt ? "Edit template" : "New template"}</CardTitle>
                    {selectedPrompt && <Badge variant="outline">v{selectedPrompt.latest_version}</Badge>}
                  </div>
                  <CardDescription>Changing the prompt or system instruction saves a new version.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm font-medium">
                      Name
                      <Input
                        value={draft.title}
                        onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                        className="mt-2"
                        required
                      />
                    </label>
                    <label className="text-sm font-medium">
                      Category
                      <Input
                        value={draft.category}
                        onChange={(event) => setDraft({ ...draft, category: event.target.value })}
                        className="mt-2"
                        required
                      />
                    </label>
                  </div>
                  <label className="block text-sm font-medium">
                    Description
                    <Input
                      value={draft.description}
                      onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                      className="mt-2"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Tags <span className="text-muted-foreground">(comma separated)</span>
                    <Input
                      value={draft.tags}
                      onChange={(event) => setDraft({ ...draft, tags: event.target.value })}
                      className="mt-2"
                      placeholder="kubernetes, deployment"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Prompt
                    <Textarea
                      value={draft.content}
                      onChange={(event) => setDraft({ ...draft, content: event.target.value })}
                      className="mt-2 h-40 resize-y font-mono text-sm"
                      required
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    System instruction
                    <Textarea
                      value={draft.system_prompt}
                      onChange={(event) => setDraft({ ...draft, system_prompt: event.target.value })}
                      className="mt-2 h-24 resize-y font-mono text-sm"
                    />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button type="submit" isDisabled={isLoading}>
                      <Save /> {isLoading ? "Saving…" : "Save version"}
                    </Button>
                    {selectedPrompt && (
                      <>
                        <Button
                          type="button"
                          variant="outline"
                          onPress={() => onUsePrompt(draft.content, draft.system_prompt)}
                        >
                          Use in playground
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          className="hover:text-destructive"
                          onPress={() => void deletePrompt(selectedPrompt.id)}
                        >
                          <Trash2 className="size-3.5" /> Delete template
                        </Button>
                      </>
                    )}
                  </div>
                </CardContent>
              </Card>
            </form>

            <div>
              <p className="text-[13px] text-muted-foreground">Version history</p>
              <div className="mt-3 space-y-2">
                {selectedPrompt?.revisions.length ? (
                  selectedPrompt.revisions.map((revision) => (
                    <Card key={revision.id} size="sm" className="border">
                      <CardContent>
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-sm font-medium">Version {revision.version}</p>
                          {revision.version !== selectedPrompt.latest_version && (
                            <Button
                              onPress={() => void restoreRevision(revision.version)}
                              variant="ghost"
                              size="sm"
                              isDisabled={isLoading}
                            >
                              <RotateCcw /> Restore
                            </Button>
                          )}
                        </div>
                        <p className="mt-1 text-[13px] text-muted-foreground">
                          {revision.change_note ?? "Saved revision"}
                        </p>
                      </CardContent>
                    </Card>
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">Choose a template to see its versions.</p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* COST ANALYTICS */}
        {view === "Cost analytics" && (
          <div className="mt-6">
            {analytics ? (
              <>
                <div className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3">
                  <div className="bg-card p-5">
                    <p className="text-[13px] text-muted-foreground">Runs</p>
                    <p className="mt-2 text-2xl font-semibold tabular-nums">{analytics.total_runs}</p>
                  </div>
                  <div className="bg-card p-5">
                    <p className="text-[13px] text-muted-foreground">Tokens</p>
                    <p className="mt-2 text-2xl font-semibold tabular-nums">{formatTokens(analytics.total_tokens)}</p>
                  </div>
                  <div className="bg-card p-5">
                    <p className="text-[13px] text-muted-foreground">Estimated cost</p>
                    <p className="mt-2 text-2xl font-semibold tabular-nums">{formatCost(analytics.total_cost_usd)}</p>
                  </div>
                </div>

                <Card className="mt-6 border">
                  <CardHeader className="border-b">
                    <CardTitle>Usage by model</CardTitle>
                    <CardDescription>
                      Costs are estimated from published prices and stay blank for local or unpriced models.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="-mt-5 -mb-5 overflow-x-auto p-0">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead className="border-b bg-muted text-[13px] text-muted-foreground">
                        <tr>
                          <th className="p-3">Model</th>
                          <th className="p-3 text-right">Runs</th>
                          <th className="p-3 text-right">Tokens</th>
                          <th className="p-3 text-right">Share of tokens</th>
                          <th className="p-3 text-right">Average time</th>
                          <th className="p-3 text-right">Cost</th>
                        </tr>
                      </thead>
                      <tbody>
                        {analytics.by_model.map((item) => {
                          const percentage = analytics.total_tokens > 0
                            ? Math.round((item.tokens / analytics.total_tokens) * 100)
                            : 0
                          return (
                            <tr key={`${item.provider}-${item.model}`} className="border-b last:border-0">
                              <td className="p-3">
                                <span className="font-medium">{item.provider}</span>{" "}
                                <span className="font-mono text-muted-foreground">/ {item.model}</span>
                              </td>
                              <td className="p-3 text-right tabular-nums">{item.runs}</td>
                              <td className="p-3 text-right tabular-nums">{formatTokens(item.tokens)}</td>
                              <td className="p-3 text-right">
                                <div className="flex items-center justify-end gap-2">
                                  <div className="h-1.5 w-16 overflow-hidden rounded-full bg-secondary">
                                    <div
                                      className="h-full bg-primary"
                                      style={{ width: `${Math.min(100, percentage)}%` }}
                                    />
                                  </div>
                                  <span className="font-mono text-[13px] text-muted-foreground">{percentage}%</span>
                                </div>
                              </td>
                              <td className="p-3 text-right tabular-nums">
                                {(item.average_latency_ms / 1000).toFixed(1)}s
                              </td>
                              <td className="p-3 text-right tabular-nums">{formatCost(item.total_cost_usd)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                    {!analytics.by_model.length && (
                      <p className="p-8 text-center text-sm text-muted-foreground">
                        Run a prompt or comparison to populate cost analytics.
                      </p>
                    )}
                  </CardContent>
                </Card>
              </>
            ) : (
              <Card className="border">
                <CardContent className="py-10 text-center text-sm text-muted-foreground">
                  Loading analytics…
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {/* EVALUATIONS */}
        {view === "Evaluations" && (
          <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[390px_minmax(0,1fr)]">
            <form onSubmit={submitEvaluation}>
              <Card className="border">
                <CardHeader className="border-b">
                  <CardTitle>Evaluate a response</CardTitle>
                  <CardDescription>Paste any reply and choose the rule it should meet.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <label className="block text-sm font-medium">
                    Evaluation name
                    <Input
                      value={evaluationTitle}
                      onChange={(event) => setEvaluationTitle(event.target.value)}
                      className="mt-2"
                    />
                  </label>
                  <label className="block text-sm font-medium">
                    Reply to check
                    <Textarea
                      value={evaluationOutput}
                      onChange={(event) => setEvaluationOutput(event.target.value)}
                      className="mt-2 h-40 resize-y"
                      required
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-sm font-medium">
                      Rule
                      <select
                        value={assertionType}
                        onChange={(event) => setAssertionType(event.target.value)}
                        className="field-select mt-2"
                      >
                        <option value="contains">Contains text</option>
                        <option value="not_contains">Does not contain</option>
                        <option value="equals">Equals</option>
                        <option value="json_valid">Valid JSON</option>
                        <option value="max_length">Maximum length</option>
                      </select>
                    </label>
                    {assertionType !== "json_valid" && (
                      <label className="text-sm font-medium">
                        Expected {assertionType === "max_length" ? "characters" : "value"}
                        <Input
                          value={assertionValue}
                          onChange={(event) => setAssertionValue(event.target.value)}
                          className="mt-2"
                          required
                        />
                      </label>
                    )}
                  </div>
                  <Button type="submit" className="w-full" isDisabled={isLoading}>
                    <ListChecks /> {isLoading ? "Evaluating…" : "Run evaluation"}
                  </Button>
                </CardContent>
              </Card>
            </form>

            <div className="space-y-3">
              {evaluations.length ? (
                evaluations.map((evaluation) => (
                  <Card key={evaluation.id} className="border">
                    <CardContent className="pt-4">
                      <div className="flex items-center justify-between gap-3">
                        <p className="text-sm font-medium">{evaluation.title}</p>
                        <div className="flex items-center gap-2">
                          <Badge variant={evaluation.passed ? "secondary" : "destructive"}>
                            {evaluation.passed ? "Passed" : "Failed"}
                          </Badge>
                          <Button
                            variant="ghost"
                            size="icon-xs"
                            className="text-muted-foreground hover:text-destructive"
                            onPress={() => void deleteEvaluation(evaluation.id)}
                            aria-label="Delete evaluation"
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        </div>
                      </div>
                      <div className="mt-3 space-y-2">
                        {evaluation.results.map((result) => (
                          <div key={result.id} className="flex gap-2 text-sm">
                            <span className={result.passed ? "text-success" : "text-destructive"}>
                              {result.passed ? (
                                <CheckCircle2 className="size-3.5" />
                              ) : (
                                <XCircle className="size-3.5" />
                              )}
                            </span>
                            <div>
                              <p className="font-medium">{assertionLabels[result.assertion_type] ?? result.assertion_type}</p>
                              <p className="mt-0.5 text-muted-foreground">{result.detail}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                ))
              ) : (
                <Card className="border">
                  <CardContent className="py-12 text-center text-sm text-muted-foreground">
                    Your evaluation results will appear here.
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
                    onChange={(event) => setExportFormat(event.target.value)}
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
  if (props.view === "Test suites" || props.view === "Safety checks") {
    return (
      <QualityWorkspace
        view={props.view}
        providers={props.providers}
        onRefresh={props.onRefresh}
        onUsePrompt={(content) => props.onUsePrompt(content, "You are a helpful assistant.")}
      />
    )
  }
  return <FeatureWorkspaceContent {...props} />
}
