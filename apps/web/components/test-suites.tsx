"use client"

import { type FormEvent, useEffect, useState } from "react"
import { ChevronRight, CircleAlert, Pencil, Play, Plus, Trash2 } from "lucide-react"

import { describeRule, type DraftRule, draftRule, PassIcon, type Rule, RuleEditor, type RuleResult, RuleResults, toRules } from "@/components/checks"
import { MarkdownMessage } from "@/components/markdown-message"
import { ModelPicker, ProviderSelect } from "@/components/model-picker"
import { BackButton, ConfirmDialog, EmptyState, ErrorMessage, Screen, ScreenHeader } from "@/components/screen"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { errorText, type Provider, requestJson } from "@/lib/api"
import { formatDate, formatLatency, formatTokens } from "@/lib/format"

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
  outcomes: RuleResult[]
}
type SuiteRun = { id: string; provider: string; model: string; total_cases: number; passed_cases: number; created_at: string; case_runs: CaseRun[] }
type TestCase = { id: string; name: string; input: string; assertions: Rule[] }
type Suite = {
  id: string
  title: string
  description: string
  prompt_template: string
  system_prompt: string
  cases: TestCase[]
  runs: SuiteRun[]
}
type DraftCase = { key: number; id: string | null; name: string; input: string; rules: DraftRule[] }
type LibraryPrompt = { id: string; title: string; content: string; system_prompt: string }

const SHOWN_RUNS = 6
const MAX_CASES = 25

function CaseIcon({ run }: { run: CaseRun }) {
  if (run.status !== "error") return <PassIcon passed={run.passed} />
  return (
    <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
      <CircleAlert className="size-3.5" aria-hidden />
      <span className="sr-only">No reply</span>
    </span>
  )
}

export function TestSuites({ providers, onRefresh }: { providers: Provider[]; onRefresh: () => Promise<void> }) {
  const [suites, setSuites] = useState<Suite[] | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [isEditing, setIsEditing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    requestJson<Suite[]>("/api/test-suites").then(setSuites).catch((caught) => setError(errorText(caught)))
  }, [])

  const suite = suites?.find((item) => item.id === openId) ?? null

  if (isEditing) {
    return (
      <SuiteEditor
        suite={suite}
        onClose={() => setIsEditing(false)}
        onSaved={(saved) => {
          setSuites((current) => [saved, ...(current ?? []).filter((item) => item.id !== saved.id)])
          setOpenId(saved.id)
          setIsEditing(false)
        }}
      />
    )
  }
  if (suite) {
    return (
      <SuiteDetail
        key={suite.id}
        suite={suite}
        providers={providers}
        onClose={() => setOpenId(null)}
        onEdit={() => setIsEditing(true)}
        onRan={(run) => {
          setSuites((current) => (current ?? []).map((item) => (item.id === suite.id ? { ...item, runs: [run, ...item.runs] } : item)))
          void onRefresh()
        }}
        onDeleted={() => {
          setSuites((current) => (current ?? []).filter((item) => item.id !== suite.id))
          setOpenId(null)
        }}
      />
    )
  }

  const newButton = (
    <Button onPress={() => setIsEditing(true)}>
      <Plus /> New suite
    </Button>
  )
  return (
    <Screen>
      <ScreenHeader title="Test suites" description="Run the same cases against any model and see what still passes." actions={newButton} />
      <ErrorMessage>{error}</ErrorMessage>
      {!suites && !error && <p role="status" className="mt-10 text-center text-muted-foreground">Loading suites…</p>}
      {suites?.length === 0 && (
        <EmptyState title="No test suites yet" action={newButton}>
          Write a prompt, add a few inputs, and say what a good reply must contain. Then run it before you change a prompt or switch model.
        </EmptyState>
      )}
      {suites && suites.length > 0 && (
        <ul className="mt-7 divide-y overflow-hidden rounded-xl border bg-card">
          {suites.map((item) => {
            const latest = item.runs[0]
            return (
              <li key={item.id}>
                <button
                  onClick={() => setOpenId(item.id)}
                  className="flex w-full items-center gap-4 px-5 py-4 text-left transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{item.title}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {item.cases.length} {item.cases.length === 1 ? "case" : "cases"}
                      {item.description && `. ${item.description}`}
                    </span>
                  </span>
                  {latest ? (
                    <span className="flex min-w-0 shrink-0 items-center gap-3 text-sm">
                      <span className="text-right">
                        <span className="block font-medium tabular-nums">{latest.passed_cases} of {latest.total_cases} passed</span>
                        <span className="block max-w-48 truncate font-mono text-[13px] text-muted-foreground max-sm:hidden">{latest.model}</span>
                      </span>
                      <PassIcon passed={latest.passed_cases === latest.total_cases} />
                    </span>
                  ) : (
                    <span className="shrink-0 text-sm text-muted-foreground">Not run yet</span>
                  )}
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </Screen>
  )
}

function SuiteDetail({
  suite,
  providers,
  onClose,
  onEdit,
  onRan,
  onDeleted,
}: {
  suite: Suite
  providers: Provider[]
  onClose: () => void
  onEdit: () => void
  onRan: (run: SuiteRun) => void
  onDeleted: () => void
}) {
  const [providerId, setProviderId] = useState<string | null>(suite.runs[0]?.provider ?? null)
  const [model, setModel] = useState("")
  const [selected, setSelected] = useState<{ runId: string; caseId: string | null } | null>(null)
  const [isRunning, setIsRunning] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const configured = providers.filter((item) => item.configured)
  const provider = configured.find((item) => item.id === providerId) ?? configured[0]
  const runs = suite.runs.slice(0, SHOWN_RUNS)
  const run = runs.find((item) => item.id === selected?.runId) ?? runs[0]

  async function start() {
    if (!provider || !model) return
    setIsRunning(true)
    setError(null)
    try {
      const result = await requestJson<SuiteRun>(`/api/test-suites/${suite.id}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: provider.id, model }),
      })
      onRan(result)
      setSelected({ runId: result.id, caseId: null })
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setIsRunning(false)
    }
  }

  return (
    <Screen>
      <div className="flex items-center justify-between gap-2">
        <BackButton onPress={onClose}>Test suites</BackButton>
        <div className="flex gap-2">
          <Button variant="ghost" size="icon" className="text-muted-foreground" onPress={() => setIsDeleting(true)} aria-label="Delete suite">
            <Trash2 />
          </Button>
          <Button variant="outline" onPress={onEdit} isDisabled={isRunning}>
            <Pencil /> Edit suite
          </Button>
        </div>
      </div>
      <h1 className="mt-4 text-[1.75rem] leading-tight font-semibold break-words">{suite.title}</h1>
      {suite.description && <p className="mt-1.5 text-muted-foreground">{suite.description}</p>}

      <div className="mt-6 flex flex-wrap items-end gap-3 rounded-xl bg-secondary p-4">
        <div className="w-full sm:w-48">
          <p className="mb-2 text-sm font-medium">Provider</p>
          <ProviderSelect
            providers={providers}
            value={provider?.id ?? ""}
            onChange={(id) => {
              setProviderId(id)
              setModel("")
            }}
          />
        </div>
        <div className="w-full min-w-0 sm:w-80">
          <p className="mb-2 text-sm font-medium">Model</p>
          <ModelPicker key={provider?.id} provider={provider} value={model} onChange={setModel} />
        </div>
        <Button onPress={() => void start()} isDisabled={isRunning || !provider || !model} className="max-sm:w-full">
          <Play /> {isRunning ? `Running ${suite.cases.length} cases…` : `Run ${suite.cases.length} ${suite.cases.length === 1 ? "case" : "cases"}`}
        </Button>
      </div>
      <p className="mt-2 text-[13px] text-muted-foreground">Each case uses one run of your daily limit.</p>
      <ErrorMessage>{error}</ErrorMessage>

      <div className="mt-8 overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b">
              <th scope="col" className="sticky left-0 z-10 min-w-44 bg-card px-5 py-3 text-left font-medium sm:min-w-72">Case</th>
              {runs.map((item) => (
                <th key={item.id} scope="col" className={`p-0 font-normal ${item.id === run?.id ? "bg-accent/45" : ""}`}>
                  <button
                    onClick={() => setSelected({ runId: item.id, caseId: null })}
                    aria-pressed={item.id === run?.id}
                    className="w-full min-w-28 px-3 py-3 text-center outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset "
                  >
                    <span title={item.model} className="mx-auto block max-w-32 truncate font-mono text-[13px]">{item.model}</span>
                    <span className="block text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                      {item.passed_cases} of {item.total_cases} passed
                    </span>
                  </button>
                </th>
              ))}
              {!runs.length && <th scope="col" className="px-5 text-left font-normal text-muted-foreground max-sm:hidden">What a good reply does</th>}
            </tr>
          </thead>
          <tbody>
            {suite.cases.map((item) => (
              <tr key={item.id} className="border-b last:border-b-0">
                <th scope="row" className="sticky left-0 z-10 max-w-44 bg-card px-5 py-3 text-left font-normal sm:max-w-72">
                  <span className="block truncate font-medium">{item.name}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">{item.input}</span>
                </th>
                {runs.map((column) => {
                  const result = column.case_runs.find((caseRun) => caseRun.case_id === item.id)
                  return (
                    <td key={column.id} className={`p-0 text-center ${column.id === run?.id ? "bg-accent/45" : ""}`}>
                      {result ? (
                        <button
                          onClick={() => {
                            setSelected({ runId: column.id, caseId: item.id })
                            window.setTimeout(() => document.getElementById(`result-${result.id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }), 50)
                          }}
                          aria-label={`${item.name}, ${column.model}: ${result.status === "error" ? "no reply" : result.passed ? "passed" : "failed"}. Show the reply`}
                          className="inline-flex size-10 items-center justify-center rounded-full outline-none hover:bg-foreground/8 focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <CaseIcon run={result} />
                        </button>
                      ) : (
                        <span className="text-muted-foreground">
                          <span aria-hidden>–</span>
                          <span className="sr-only">Not in this run</span>
                        </span>
                      )}
                    </td>
                  )
                })}
                {!runs.length && (
                  <td className="px-5 py-3 text-muted-foreground max-sm:hidden">
                    {item.assertions.map((rule) => describeRule(rule.type, rule.value)).join(", ")}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {runs.some((column) => suite.cases.some((item) => !column.case_runs.some((caseRun) => caseRun.case_id === item.id))) && (
        <p className="mt-2 text-[13px] text-muted-foreground">A dash means the case was added or changed after that run.</p>
      )}

      {run && (
        <section className="mt-9" aria-labelledby="replies-title">
          <h2 id="replies-title" className="font-semibold">
            Replies from <span className="font-mono text-[0.95em]">{run.model}</span>
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{formatDate(run.created_at)}</p>
          <div className="mt-4 space-y-3">
            {run.case_runs.map((caseRun) => (
              <details
                key={`${caseRun.id}-${selected?.caseId === caseRun.case_id}`}
                id={`result-${caseRun.id}`}
                open={selected?.caseId ? selected.caseId === caseRun.case_id : !caseRun.passed}
                className="group rounded-xl border bg-card"
              >
                <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-5 py-3.5 outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  <CaseIcon run={caseRun} />
                  <span className="min-w-0 flex-1 truncate font-medium">{caseRun.case_name}</span>
                  <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums max-sm:hidden">
                    {formatLatency(caseRun.latency_ms)}, {formatTokens(caseRun.prompt_tokens + caseRun.completion_tokens)} tokens
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                </summary>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-5 border-t px-5 py-5 lg:grid-cols-[minmax(0,1fr)_18rem]">
                  <div className="max-h-96 overflow-y-auto">
                    {caseRun.error ? <p className="text-sm text-destructive">{caseRun.error}</p> : <MarkdownMessage content={caseRun.response || "The model returned no text."} />}
                  </div>
                  {caseRun.outcomes.length > 0 ? (
                    <RuleResults results={caseRun.outcomes} />
                  ) : (
                    <p className="text-sm text-muted-foreground">The model did not reply, so nothing was checked.</p>
                  )}
                </div>
              </details>
            ))}
          </div>
        </section>
      )}

      <details className="mt-9 text-sm">
        <summary className="w-fit cursor-pointer font-medium">Prompt used by every case</summary>
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2">
          {[["Prompt", suite.prompt_template], ["System instruction", suite.system_prompt || "None"]].map(([label, text]) => (
            <div key={label}>
              <h3 className="text-[13px] text-muted-foreground">{label}</h3>
              <p className="mt-1.5 rounded-lg bg-secondary px-4 py-3 leading-6 break-words whitespace-pre-wrap">{text}</p>
            </div>
          ))}
        </div>
      </details>

      {isDeleting && (
        <ConfirmDialog
          title="Delete this suite?"
          action="Delete suite"
          onClose={() => setIsDeleting(false)}
          onConfirm={async () => {
            await requestJson(`/api/test-suites/${suite.id}`, { method: "DELETE" })
            onDeleted()
          }}
        >
          “{suite.title}”, its cases and every past result will be removed. This cannot be undone.
        </ConfirmDialog>
      )}
    </Screen>
  )
}

let nextCaseKey = 0
function draftCase(testCase?: TestCase): DraftCase {
  return {
    key: nextCaseKey++,
    id: testCase?.id ?? null,
    name: testCase?.name ?? "",
    input: testCase?.input ?? "",
    rules: testCase ? testCase.assertions.map(draftRule) : [draftRule()],
  }
}

function SuiteEditor({ suite, onClose, onSaved }: { suite: Suite | null; onClose: () => void; onSaved: (suite: Suite) => void }) {
  const [title, setTitle] = useState(suite?.title ?? "")
  const [description, setDescription] = useState(suite?.description ?? "")
  const [template, setTemplate] = useState(suite?.prompt_template ?? "{{input}}")
  const [systemPrompt, setSystemPrompt] = useState(suite?.system_prompt ?? "You are a helpful assistant.")
  const [cases, setCases] = useState<DraftCase[]>(() => (suite ? suite.cases.map(draftCase) : [draftCase()]))
  const [library, setLibrary] = useState<LibraryPrompt[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [isLeaving, setIsLeaving] = useState(false)

  useEffect(() => {
    // The library is only a shortcut here, so the form still works without it.
    requestJson<LibraryPrompt[]>("/api/prompts").then(setLibrary).catch(() => undefined)
  }, [])

  const body = {
    title,
    description,
    prompt_template: template,
    system_prompt: systemPrompt,
    cases: cases.map((item, index) => ({ id: item.id, name: item.name.trim() || `Case ${index + 1}`, input: item.input, assertions: toRules(item.rules) })),
  }
  const snapshot = JSON.stringify(body)
  const [initialSnapshot] = useState(snapshot)

  function updateCase(key: number, change: Partial<DraftCase>) {
    setCases((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)))
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsBusy(true)
    setError(null)
    try {
      onSaved(
        await requestJson<Suite>(suite ? `/api/test-suites/${suite.id}` : "/api/test-suites", {
          method: suite ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: snapshot,
        })
      )
    } catch (caught) {
      setError(errorText(caught))
      setIsBusy(false)
    }
  }

  return (
    <Screen>
      <form onSubmit={save} className="mx-auto max-w-3xl">
        <div className="flex items-center justify-between gap-2">
          <BackButton onPress={() => (snapshot === initialSnapshot ? onClose() : setIsLeaving(true))}>{suite ? suite.title : "Test suites"}</BackButton>
          <Button type="submit" isDisabled={isBusy}>{isBusy ? "Saving…" : "Save suite"}</Button>
        </div>
        <ErrorMessage>{error}</ErrorMessage>
        <h1 className="mt-4 text-[1.75rem] leading-tight font-semibold">{suite ? "Edit suite" : "New test suite"}</h1>
        {suite && suite.runs.length > 0 && (
          <p className="mt-1.5 text-muted-foreground">Past runs are kept. A case starts fresh when its input or rules change.</p>
        )}

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Name
            <Input required autoFocus={!suite} maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-2" />
          </label>
          <label className="text-sm font-medium">
            Description <span className="font-normal text-muted-foreground">Optional</span>
            <Input maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} className="mt-2" />
          </label>
        </div>

        <section className="mt-9" aria-labelledby="suite-prompt">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="suite-prompt" className="text-lg font-semibold">Prompt to test</h2>
            {library.length > 0 && (
              <select
                aria-label="Start from a saved prompt"
                value=""
                onChange={(event) => {
                  const prompt = library.find((item) => item.id === event.target.value)
                  if (!prompt) return
                  setTemplate(prompt.content)
                  setSystemPrompt(prompt.system_prompt)
                }}
                className="field-select max-w-60"
              >
                <option value="">Start from a saved prompt…</option>
                {library.map((prompt) => <option key={prompt.id} value={prompt.id}>{prompt.title}</option>)}
              </select>
            )}
          </div>
          <label className="mt-4 block text-sm font-medium">
            Prompt
            <Textarea required maxLength={50_000} value={template} onChange={(event) => setTemplate(event.target.value)} className="mt-2 min-h-28 resize-none px-4 py-3" />
          </label>
          <p className={`mt-2 text-[13px] ${template.includes("{{input}}") ? "text-muted-foreground" : "text-destructive"}`}>
            {template.includes("{{input}}")
              ? "{{input}} is replaced with the input from each case."
              : "Add {{input}} where each case’s input should go. Without it, every case sends the same prompt."}
          </p>
          <label className="mt-4 block text-sm font-medium">
            System instruction
            <Textarea maxLength={20_000} value={systemPrompt} onChange={(event) => setSystemPrompt(event.target.value)} className="mt-2 resize-none px-4 py-3" />
          </label>
        </section>

        <section className="mt-9" aria-labelledby="suite-cases">
          <h2 id="suite-cases" className="text-lg font-semibold">Cases</h2>
          <ol className="mt-4 space-y-4">
            {cases.map((item, index) => (
              <li key={item.key} className="space-y-4 rounded-xl border bg-card p-5">
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={`Name of case ${index + 1}`}
                    maxLength={120}
                    placeholder={`Case ${index + 1}`}
                    value={item.name}
                    onChange={(event) => updateCase(item.key, { name: event.target.value })}
                    className="font-medium"
                  />
                  {cases.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" className="shrink-0 text-muted-foreground" onPress={() => setCases((current) => current.filter((other) => other.key !== item.key))} aria-label={`Remove case ${index + 1}`}>
                      <Trash2 />
                    </Button>
                  )}
                </div>
                <label className="block text-sm font-medium">
                  Input
                  <Textarea required maxLength={50_000} value={item.input} onChange={(event) => updateCase(item.key, { input: event.target.value })} className="mt-2 resize-none" />
                </label>
                <RuleEditor rules={item.rules} onChange={(rules) => updateCase(item.key, { rules })} />
              </li>
            ))}
          </ol>
          {cases.length < MAX_CASES ? (
            <Button type="button" variant="outline" className="mt-4" onPress={() => setCases((current) => [...current, draftCase()])}>
              <Plus /> Add a case
            </Button>
          ) : (
            <p className="mt-4 text-sm text-muted-foreground">A suite can hold up to {MAX_CASES} cases.</p>
          )}
        </section>
      </form>
      {isLeaving && (
        <ConfirmDialog title="Discard your changes?" action="Discard changes" onConfirm={onClose} onClose={() => setIsLeaving(false)}>
          The edits to this suite have not been saved.
        </ConfirmDialog>
      )}
    </Screen>
  )
}
