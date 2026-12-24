"use client"

import { type FormEvent, useEffect, useMemo, useState } from "react"
import { Check, CheckCircle2, Copy, Play, Plus, Save, ShieldCheck, Trash2, XCircle } from "lucide-react"

import { ModelPicker, ProviderSelect } from "@/components/model-picker"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"
import { errorText, type Provider, requestJson } from "@/lib/api"


export type QualityView = "Test suites" | "Safety checks"
type Outcome = { assertion_type: string; expected: string | null; passed: boolean; detail: string }
type CaseRun = {
  id: string
  case_id: string
  case_name: string
  response: string
  status: "complete" | "error"
  passed: boolean
  latency_ms: number
  prompt_tokens: number
  completion_tokens: number
  error?: string | null
  outcomes: Outcome[]
}
type SuiteRun = {
  id: string
  provider: string
  model: string
  status: "complete" | "error"
  total_cases: number
  passed_cases: number
  failed_cases: number
  created_at: string
  case_runs: CaseRun[]
}
type TestCase = { id: string; name: string; input: string; assertions: { type: string; value: string | null }[] }
type Suite = {
  id: string
  title: string
  description: string
  prompt_template: string
  system_prompt: string
  cases: TestCase[]
  runs: SuiteRun[]
}
type SafetyFinding = {
  category: "secret" | "pii"
  kind: string
  severity: "medium" | "high" | "critical"
  start: number
  end: number
  masked_match: string
}
type SafetyScan = {
  safe: boolean
  risk_level: "none" | "medium" | "high" | "critical"
  findings: SafetyFinding[]
  redacted_content: string
}
type DraftCase = { id: string; name: string; input: string; expected: string }

function formatTokens(value: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(value)
}

export function QualityWorkspace({
  view,
  providers,
  onUsePrompt,
  onRefresh,
}: {
  view: QualityView
  providers: Provider[]
  onUsePrompt: (content: string) => void
  onRefresh: () => Promise<void>
}) {
  const [notice, setNotice] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [copiedRedacted, setCopiedRedacted] = useState(false)

  // Test suites
  const [suites, setSuites] = useState<Suite[]>([])
  const [selectedSuite, setSelectedSuite] = useState<Suite | null>(null)
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [template, setTemplate] = useState("Answer the question accurately:\n\n{{input}}")
  const [systemPrompt, setSystemPrompt] = useState("You are a careful production assistant. Be direct and concrete.")
  const [draftCases, setDraftCases] = useState<DraftCase[]>([
    { id: "case-1", name: "Baseline", input: "What is the capital of France? Answer in one word.", expected: "Paris" },
  ])
  const [runProvider, setRunProvider] = useState<string | null>(null)
  const [runModel, setRunModel] = useState("")

  // Safety checks
  const [scanContent, setScanContent] = useState("")
  const [scan, setScan] = useState<SafetyScan | null>(null)

  const provider = useMemo(
    () =>
      providers.find((item) => item.id === runProvider && item.configured) ?? providers.find((item) => item.configured),
    [providers, runProvider]
  )

  async function loadSuites() {
    const result = await requestJson<Suite[]>("/api/test-suites")
    setSuites(result)
  }

  useEffect(() => {
    if (view !== "Test suites") return
    const initialLoad = window.setTimeout(() => {
      void loadSuites().catch((error) => setNotice(errorText(error)))
    }, 0)
    return () => window.clearTimeout(initialLoad)
  }, [view])

  async function selectSuite(id: string) {
    try {
      const suite = await requestJson<Suite>(`/api/test-suites/${id}`)
      setSelectedSuite(suite)
      setNotice(null)
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  function newSuite() {
    setSelectedSuite(null)
    setTitle("")
    setDescription("")
    setTemplate("Answer the question accurately:\n\n{{input}}")
    setSystemPrompt("You are a careful production assistant. Be direct and concrete.")
    setDraftCases([
      {
        id: `case-${Date.now()}`,
        name: "Baseline",
        input: "What is the capital of France? Answer in one word.",
        expected: "Paris",
      },
    ])
    setNotice(null)
  }

  async function createSuite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsLoading(true)
    setNotice(null)
    try {
      const suite = await requestJson<Suite>("/api/test-suites", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          prompt_template: template,
          system_prompt: systemPrompt,
          cases: draftCases.map((item) => ({
            name: item.name,
            input: item.input,
            assertions: [{ type: "contains", value: item.expected }],
          })),
        }),
      })
      setSuites((current) => [suite, ...current])
      setSelectedSuite(suite)
      setNotice("Test suite saved. Choose a model and run it.")
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  async function deleteSuite(id: string, event?: React.MouseEvent) {
    event?.stopPropagation()
    try {
      await requestJson(`/api/test-suites/${id}`, { method: "DELETE" })
      setSuites((current) => current.filter((s) => s.id !== id))
      if (selectedSuite?.id === id) {
        newSuite()
      }
      setNotice("Test suite deleted.")
    } catch (error) {
      setNotice(errorText(error))
    }
  }

  async function runSuite() {
    if (!selectedSuite || !provider || !runModel) return
    setIsLoading(true)
    setNotice(null)
    try {
      const run = await requestJson<SuiteRun>(`/api/test-suites/${selectedSuite.id}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: provider.id, model: runModel }),
      })
      const updated = { ...selectedSuite, runs: [run, ...selectedSuite.runs] }
      setSelectedSuite(updated)
      setSuites((current) => current.map((suite) => (suite.id === updated.id ? updated : suite)))
      await onRefresh()
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  async function runSafetyScan() {
    setIsLoading(true)
    setNotice(null)
    try {
      setScan(
        await requestJson<SafetyScan>("/api/safety/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: scanContent }),
        })
      )
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  if (view === "Safety checks") {
    return (
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:py-9">
        <div className="mx-auto max-w-6xl pb-10">
          <div className="flex items-center gap-2">
            <h1 className="text-[1.75rem] leading-tight font-semibold">Safety checks</h1>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            Check a prompt for keys, passwords and personal details before you send it. Nothing you scan is stored or sent to a provider.
          </p>
          {notice && <div className="mt-5 rounded-lg bg-accent px-4 py-3 text-sm text-accent-foreground">{notice}</div>}
          <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
            <Card className="border">
              <CardHeader className="border-b">
                <CardTitle>Prompt to check</CardTitle>
                <CardDescription>
                  Patterns cover common API keys, private key headers, credential assignments, email addresses, and
                  phone numbers.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <Textarea
                  value={scanContent}
                  onChange={(event) => {
                    setScanContent(event.target.value)
                    setScan(null)
                  }}
                  placeholder="Paste draft prompt text to scan locally…"
                  className="h-72 resize-y font-mono text-sm"
                />
                <Button onPress={() => void runSafetyScan()} isDisabled={isLoading || !scanContent.trim()}>
                  <ShieldCheck /> {isLoading ? "Scanning…" : "Scan content"}
                </Button>
              </CardContent>
            </Card>
            <div className="space-y-4">
              {scan ? (
                <>
                  <Card className={`border ${scan.safe ? "border-success/40" : "border-destructive/50"}`}>
                    <CardHeader className="border-b">
                      <div className="flex items-center justify-between gap-3">
                        <CardTitle>
                          {scan.safe
                            ? "No likely sensitive content"
                            : `${scan.findings.length} finding${scan.findings.length === 1 ? "" : "s"}`}
                        </CardTitle>
                        <Badge
                          variant={
                            scan.safe
                              ? "secondary"
                              : scan.risk_level === "critical"
                                ? "destructive"
                                : "outline"
                          }
                        >
                          {scan.risk_level} risk
                        </Badge>
                      </div>
                      <CardDescription>
                        {scan.safe
                          ? "The local pattern scan found no credential or PII matches."
                          : "Review the redacted preview before sending this content externally."}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-2">
                      {scan.findings.map((finding, index) => (
                        <div
                          key={`${finding.kind}-${index}`}
                          className={`flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm ${
                            finding.severity === "critical"
                              ? "font-medium" : ""
                          }`}
                        >
                          <span>
                            <strong>{finding.kind}</strong> · {finding.category}
                          </span>
                          <Badge
                            variant={finding.severity === "critical" ? "destructive" : "outline"}
                            className="text-[13px]"
                          >
                            {finding.severity}
                          </Badge>
                        </div>
                      ))}
                    </CardContent>
                  </Card>
                  <Card className="border">
                    <CardHeader className="border-b">
                      <div className="flex items-center justify-between gap-2">
                        <CardTitle>Redacted preview</CardTitle>
                        <div className="flex items-center gap-1.5">
                          <TooltipTrigger>
                            <Button
                              onPress={async () => {
                                await navigator.clipboard.writeText(scan.redacted_content)
                                setCopiedRedacted(true)
                                window.setTimeout(() => setCopiedRedacted(false), 1400)
                              }}
                              variant="outline"
                              size="icon-xs"
                              aria-label="Copy redacted preview"
                            >
                              {copiedRedacted ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                            </Button>
                            <Tooltip>{copiedRedacted ? "Copied" : "Copy redacted content"}</Tooltip>
                          </TooltipTrigger>
                          <Button onPress={() => onUsePrompt(scan.redacted_content)} size="sm" variant="outline">
                            Use in playground
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="">
                      <pre className="max-h-80 overflow-auto whitespace-pre-wrap font-mono text-sm leading-6">
                        {scan.redacted_content}
                      </pre>
                    </CardContent>
                  </Card>
                </>
              ) : (
                <Card className="border">
                  <CardContent className="py-16 text-center text-sm text-muted-foreground">
                    Results and a redacted copy will appear here. Pattern checks can miss things, so review sensitive prompts yourself.
                  </CardContent>
                </Card>
              )}
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:py-9">
      <div className="mx-auto max-w-6xl pb-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-[1.75rem] leading-tight font-semibold">Test suites</h1>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
              Write test cases once, then run them against any model to see what passes.
            </p>
          </div>
          <Button onPress={newSuite} variant="outline" size="sm">
            <Plus /> New suite
          </Button>
        </div>
        {notice && <div className="mt-5 rounded-lg bg-accent px-4 py-3 text-sm text-accent-foreground">{notice}</div>}
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 xl:grid-cols-[260px_minmax(0,1fr)]">
          <aside>
            <div className="space-y-2">
              {suites.length ? (
                suites.map((suite) => (
                  <div
                    key={suite.id}
                    className={`group flex items-center justify-between gap-1 rounded-lg border bg-card p-3 transition-colors ${
                      selectedSuite?.id === suite.id ? "border-primary bg-accent" : "hover:border-input hover:bg-muted"
                    }`}
                  >
                    <button onClick={() => void selectSuite(suite.id)} className="min-w-0 flex-1 text-left">
                      <p className="truncate text-sm font-medium">{suite.title}</p>
                      <p className="mt-1 text-[13px] text-muted-foreground">
                        {suite.cases.length} cases ·{" "}
                        {suite.runs[0]
                          ? `${suite.runs[0].passed_cases}/${suite.runs[0].total_cases} passed`
                          : "not run"}
                      </p>
                    </button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className="group-hover:opacity-100 focus-visible:opacity-100 lg:opacity-0 hover:text-destructive"
                      onPress={(e) => void deleteSuite(suite.id, e as unknown as React.MouseEvent)}
                      aria-label={`Delete suite ${suite.title}`}
                    >
                      <Trash2 className="size-3" />
                    </Button>
                  </div>
                ))
              ) : (
                <p className="border rounded-lg border-dashed p-4 text-sm text-muted-foreground">
                  No suites yet. Fill in the form to create one.
                </p>
              )}
            </div>
          </aside>
          <div>
            {selectedSuite ? (
              <div className="space-y-5">
                <Card className="border">
                  <CardHeader className="border-b">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <CardTitle>{selectedSuite.title}</CardTitle>
                        <CardDescription>{selectedSuite.description || "No description provided."}</CardDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline">{selectedSuite.cases.length} cases</Badge>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="hover:text-destructive"
                          onPress={() => void deleteSuite(selectedSuite.id)}
                          aria-label="Delete test suite"
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="text-sm font-medium">
                        <p className="mb-2">Provider</p>
                        <ProviderSelect
                          providers={providers}
                          value={provider?.id ?? ""}
                          onChange={(id) => {
                            setRunProvider(id)
                            setRunModel("")
                          }}
                        />
                      </div>
                      <div className="min-w-0 text-sm font-medium">
                        <p className="mb-2">Model</p>
                        <ModelPicker key={provider?.id} provider={provider} value={runModel} onChange={setRunModel} />
                      </div>
                      <div className="flex items-end">
                        <Button
                          onPress={() => void runSuite()}
                          isDisabled={isLoading || !provider || !runModel}
                          className="w-full"
                        >
                          <Play /> {isLoading ? "Running…" : "Run suite"}
                        </Button>
                      </div>
                    </div>
                    <p className="text-[13px] text-muted-foreground">
                      Prompt template: <code>{"{{input}}"}</code> is replaced separately for every case.
                    </p>
                  </CardContent>
                </Card>

                <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">
                  {selectedSuite.cases.map((testCase) => (
                    <Card key={testCase.id} size="sm" className="border">
                      <CardContent>
                        <p className="text-sm font-medium">{testCase.name}</p>
                        <p className="mt-1 line-clamp-2 text-[13px] text-muted-foreground">{testCase.input}</p>
                        <p className="mt-2 text-[13px] text-muted-foreground">
                          Expects {testCase.assertions.map((assertion) => `${assertion.type}: ${assertion.value}`).join(", ")}
                        </p>
                      </CardContent>
                    </Card>
                  ))}
                </div>

                {selectedSuite.runs.length > 0 && (
                  <Card className="border">
                    <CardHeader className="border-b">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <CardTitle>Latest result</CardTitle>
                        <Badge variant={selectedSuite.runs[0].failed_cases ? "destructive" : "secondary"}>
                          {selectedSuite.runs[0].passed_cases}/{selectedSuite.runs[0].total_cases} passed
                        </Badge>
                      </div>
                      <CardDescription>
                        {selectedSuite.runs[0].provider} / {selectedSuite.runs[0].model}
                      </CardDescription>
                    </CardHeader>
                    <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">
                      {selectedSuite.runs[0].case_runs.map((caseRun) => (
                        <article key={caseRun.id} className="rounded-lg border p-4">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium">{caseRun.case_name}</p>
                            {caseRun.passed ? (
                              <CheckCircle2 className="size-4 text-success" />
                            ) : (
                              <XCircle className="size-4 text-destructive" />
                            )}
                          </div>
                          <p className="mt-2 line-clamp-4 whitespace-pre-wrap text-[13px] leading-6 text-muted-foreground">
                            {caseRun.error ?? caseRun.response}
                          </p>
                          <div className="mt-2 flex gap-2 text-[13px] text-muted-foreground">
                            <span>{(caseRun.latency_ms / 1000).toFixed(1)}s</span>
                            <span>{formatTokens(caseRun.prompt_tokens + caseRun.completion_tokens)} tokens</span>
                          </div>
                          {caseRun.outcomes.map((outcome, index) => (
                            <p
                              key={index}
                              className={`mt-2 text-[13px] ${
                                outcome.passed ? "text-success" : "text-destructive"
                              }`}
                            >
                              {outcome.detail}
                            </p>
                          ))}
                        </article>
                      ))}
                    </CardContent>
                  </Card>
                )}
              </div>
            ) : (
              <form onSubmit={createSuite}>
                <Card className="border">
                  <CardHeader className="border-b">
                    <CardTitle>New test suite</CardTitle>
                    <CardDescription>
                      One prompt template, tried with several inputs. Each case passes when the reply contains the text you expect.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="text-sm font-medium">
                        Suite name
                        <Input value={title} onChange={(event) => setTitle(event.target.value)} className="mt-2" required />
                      </label>
                      <label className="text-sm font-medium">
                        Description
                        <Input
                          value={description}
                          onChange={(event) => setDescription(event.target.value)}
                          className="mt-2"
                        />
                      </label>
                    </div>
                    <label className="block text-sm font-medium">
                      Prompt template
                      <Textarea
                        value={template}
                        onChange={(event) => setTemplate(event.target.value)}
                        className="mt-2 h-24 resize-y font-mono text-sm"
                        required
                      />
                    </label>
                    <label className="block text-sm font-medium">
                      System instruction
                      <Textarea
                        value={systemPrompt}
                        onChange={(event) => setSystemPrompt(event.target.value)}
                        className="mt-2 h-20 resize-y font-mono text-sm"
                      />
                    </label>
                    <div>
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-medium">Test cases</p>
                        <Button
                          type="button"
                          onPress={() =>
                            setDraftCases((current) => [
                              ...current,
                              { id: `case-${Date.now()}`, name: "", input: "", expected: "" },
                            ])
                          }
                          variant="outline"
                          size="sm"
                        >
                          <Plus /> Case
                        </Button>
                      </div>
                      <div className="mt-3 space-y-3">
                        {draftCases.map((testCase, index) => (
                          <div key={testCase.id} className="rounded-lg border p-4">
                            <div className="flex justify-between gap-2">
                              <label className="flex-1 text-sm font-medium">
                                Case name
                                <Input
                                  value={testCase.name}
                                  onChange={(event) =>
                                    setDraftCases((current) =>
                                      current.map((item) =>
                                        item.id === testCase.id ? { ...item, name: event.target.value } : item
                                      )
                                    )
                                  }
                                  className="mt-2"
                                  required
                                />
                              </label>
                              {draftCases.length > 1 && (
                                <Button
                                  type="button"
                                  onPress={() =>
                                    setDraftCases((current) => current.filter((item) => item.id !== testCase.id))
                                  }
                                  variant="ghost"
                                  size="icon-sm"
                                  aria-label={`Remove case ${index + 1}`}
                                >
                                  <Trash2 />
                                </Button>
                              )}
                            </div>
                            <label className="mt-2 block text-sm font-medium">
                              Input
                              <Textarea
                                value={testCase.input}
                                onChange={(event) =>
                                    setDraftCases((current) =>
                                      current.map((item) =>
                                        item.id === testCase.id ? { ...item, input: event.target.value } : item
                                      )
                                    )
                                }
                                className="mt-2 h-16 resize-y"
                                required
                              />
                            </label>
                            <label className="mt-2 block text-sm font-medium">
                              Response must contain
                              <Input
                                value={testCase.expected}
                                onChange={(event) =>
                                  setDraftCases((current) =>
                                    current.map((item) =>
                                      item.id === testCase.id ? { ...item, expected: event.target.value } : item
                                    )
                                  )
                                }
                                className="mt-2"
                                required
                              />
                            </label>
                          </div>
                        ))}
                      </div>
                    </div>
                    <Button type="submit" isDisabled={isLoading}>
                      <Save /> {isLoading ? "Saving…" : "Save suite"}
                    </Button>
                  </CardContent>
                </Card>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
