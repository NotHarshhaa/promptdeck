"use client"

import { type FormEvent, useEffect, useRef, useState } from "react"
import { ChevronRight, ListChecks, RotateCcw, Trash2 } from "lucide-react"

import { type DraftRule, draftRule, PassIcon, RuleEditor, type RuleResult, RuleResults, toRules } from "@/components/checks"
import { ErrorMessage, Screen, ScreenHeader } from "@/components/screen"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { errorText, requestJson } from "@/lib/api"
import { formatDate } from "@/lib/format"
import type { Conversation } from "@/lib/workspace"

type Evaluation = { id: string; title: string; output: string; passed: boolean; created_at: string; results: (RuleResult & { id: string })[] }

function verdict(evaluation: Evaluation) {
  const passed = evaluation.results.filter((result) => result.passed).length
  const total = evaluation.results.length
  if (evaluation.passed) return total === 1 ? "Meets the rule" : `Meets all ${total} rules`
  return total === 1 ? "Does not meet the rule" : `Meets ${passed} of ${total} rules`
}

export function Evaluations({ conversations, initialReply }: { conversations: Pick<Conversation, "id" | "title">[]; initialReply: string | null }) {
  const [evaluations, setEvaluations] = useState<Evaluation[] | null>(null)
  const [output, setOutput] = useState(initialReply ?? "")
  const [source, setSource] = useState<string | null>(null)
  const [rules, setRules] = useState<DraftRule[]>(() => [draftRule()])
  const [latest, setLatest] = useState<Evaluation | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    requestJson<Evaluation[]>("/api/evaluations").then(setEvaluations).catch((caught) => setError(errorText(caught)))
  }, [])

  async function loadReply(id: string) {
    setError(null)
    try {
      const run = await requestJson<Conversation>(`/api/conversations/${id}`)
      const reply = run.messages?.findLast((message) => message.role === "assistant" && message.content)
      if (!reply) {
        setError("That run has no reply to check.")
        return
      }
      setOutput(reply.content)
      setSource(run.title)
      setLatest(null)
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsBusy(true)
    setError(null)
    try {
      const title = (source ?? output.trim().split("\n", 1)[0]).slice(0, 120).trim()
      const result = await requestJson<Evaluation>("/api/evaluations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title || "Reply", output, assertions: toRules(rules) }),
      })
      setLatest(result)
      setEvaluations((current) => [result, ...(current ?? [])])
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setIsBusy(false)
    }
  }

  async function remove(id: string) {
    try {
      await requestJson(`/api/evaluations/${id}`, { method: "DELETE" })
      setEvaluations((current) => (current ?? []).filter((item) => item.id !== id))
      if (latest?.id === id) setLatest(null)
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  function reuse(evaluation: Evaluation) {
    setOutput(evaluation.output)
    setSource(evaluation.title)
    setRules(evaluation.results.map((result) => draftRule({ type: result.assertion_type, value: result.expected ?? null })))
    setLatest(null)
    formRef.current?.scrollIntoView({ block: "center", behavior: "smooth" })
  }

  return (
    <Screen>
      <ScreenHeader title="Evaluations" description="Check one reply against your rules. No model is called, so it uses none of your limits." />
      <ErrorMessage>{error}</ErrorMessage>
      <form ref={formRef} onSubmit={check} className="mt-6 grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-xl border bg-card lg:grid-cols-[minmax(0,1fr)_25rem]">
        <div className="flex flex-col p-5">
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
            <label htmlFor="evaluation-reply" className="text-sm font-medium">Reply to check</label>
            {conversations.length > 0 && (
              <select aria-label="Use the last reply from a run" value="" onChange={(event) => void loadReply(event.target.value)} className="field-select max-w-56">
                <option value="" disabled>Use a reply from a run…</option>
                {conversations.map((run) => <option key={run.id} value={run.id}>{run.title}</option>)}
              </select>
            )}
          </div>
          <Textarea
            id="evaluation-reply"
            required
            maxLength={100_000}
            placeholder="Paste a reply, or pick one from a run"
            value={output}
            onChange={(event) => {
              setOutput(event.target.value)
              setSource(null)
              setLatest(null)
            }}
            className="mt-3 max-h-[28rem] min-h-64 flex-1 resize-none px-4 py-3"
          />
        </div>
        <div className="flex flex-col border-t p-5 lg:border-t-0 lg:border-l">
          <RuleEditor
            rules={rules}
            onChange={(next) => {
              setRules(next)
              setLatest(null)
            }}
          />
          <div aria-live="polite" className="mt-5 lg:mb-5">
            {latest && (
              <div className={`rounded-lg p-4 ${latest.passed ? "bg-success/10" : "bg-destructive/10"}`}>
                <p className="mb-3 font-semibold">{verdict(latest)}</p>
                <RuleResults results={latest.results} />
              </div>
            )}
          </div>
          <Button type="submit" className="max-lg:mt-5 lg:mt-auto" isDisabled={isBusy || !output.trim()}>
            <ListChecks /> {isBusy ? "Checking…" : "Check reply"}
          </Button>
        </div>
      </form>

      <h2 className="mt-10 font-semibold">Past checks</h2>
      {evaluations?.length === 0 && <p className="mt-2 text-sm text-muted-foreground">Replies you check are listed here with their results.</p>}
      {evaluations && evaluations.length > 0 && (
        <ul className="mt-3 divide-y rounded-xl border bg-card">
          {evaluations.map((evaluation) => (
            <li key={evaluation.id}>
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl px-5 py-3.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                  <PassIcon passed={evaluation.passed} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{evaluation.title}</span>
                    <span className="block text-[13px] text-muted-foreground">{verdict(evaluation)}</span>
                  </span>
                  <span className="shrink-0 text-[13px] text-muted-foreground max-sm:hidden">{formatDate(evaluation.created_at)}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
                </summary>
                <div className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-5 px-5 pt-1 pb-5 lg:grid-cols-[minmax(0,1fr)_20rem]">
                  <p className="max-h-72 overflow-y-auto rounded-lg bg-secondary px-4 py-3 text-sm leading-6 break-words whitespace-pre-wrap">{evaluation.output}</p>
                  <div>
                    <RuleResults results={evaluation.results} />
                    <div className="mt-5 flex gap-2">
                      <Button variant="outline" size="sm" onPress={() => reuse(evaluation)}>
                        <RotateCcw /> Check again
                      </Button>
                      <Button variant="ghost" size="sm" className="text-muted-foreground" onPress={() => void remove(evaluation.id)}>
                        <Trash2 /> Delete
                      </Button>
                    </div>
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Screen>
  )
}
