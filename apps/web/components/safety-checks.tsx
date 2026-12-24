"use client"

import { type FormEvent, useEffect, useMemo, useState } from "react"
import { Check, Copy, Pencil, Play, ShieldCheck } from "lucide-react"

import { ErrorMessage, Screen, ScreenHeader } from "@/components/screen"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { errorText, requestJson } from "@/lib/api"

type Finding = { category: "secret" | "pii"; kind: string; severity: "medium" | "high" | "critical"; start: number; end: number; masked_match: string }
type Scan = { safe: boolean; findings: Finding[] }
type SavedPrompt = { id: string; title: string; content: string }
type Part = { text: string; index: number | null }

const severityLabels = { critical: "Critical", high: "High risk", medium: "Personal detail" }

/** Splits the text around its findings. The API counts whole characters, so an emoji is one, not two. */
function splitText(text: string, findings: Finding[]): Part[] {
  const characters = Array.from(text)
  const parts: Part[] = []
  let position = 0
  findings.forEach((finding, index) => {
    parts.push({ text: characters.slice(position, finding.start).join(""), index: null })
    parts.push({ text: characters.slice(finding.start, finding.end).join(""), index })
    position = finding.end
  })
  parts.push({ text: characters.slice(position).join(""), index: null })
  return parts
}

export function SafetyChecks({ onUsePrompt }: { onUsePrompt: (content: string) => void }) {
  const [content, setContent] = useState("")
  const [scan, setScan] = useState<Scan | null>(null)
  const [kept, setKept] = useState<ReadonlySet<number>>(new Set())
  const [prompts, setPrompts] = useState<SavedPrompt[]>([])
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)
  const [isCopied, setIsCopied] = useState(false)

  useEffect(() => {
    // Picking a saved prompt is only a shortcut, so the screen still works without the library.
    requestJson<SavedPrompt[]>("/api/prompts").then(setPrompts).catch(() => undefined)
  }, [])

  const parts = useMemo(() => (scan ? splitText(content, scan.findings) : []), [content, scan])
  const cleaned = parts
    .map((part) => (part.index === null || kept.has(part.index) ? part.text : scan!.findings[part.index].masked_match))
    .join("")
  const removed = scan ? scan.findings.length - kept.size : 0

  async function check(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsBusy(true)
    setError(null)
    try {
      const result = await requestJson<Scan>("/api/safety/scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content }),
      })
      setKept(new Set())
      setScan(result)
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setIsBusy(false)
    }
  }

  function toggle(index: number) {
    setKept((current) => {
      const next = new Set(current)
      if (!next.delete(index)) next.add(index)
      return next
    })
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(cleaned)
      setIsCopied(true)
      window.setTimeout(() => setIsCopied(false), 1400)
    } catch {
      setError("Your browser blocked copying. Use the prompt in the playground instead.")
    }
  }

  return (
    <Screen>
      <ScreenHeader title="Safety checks" description="Find keys, passwords and personal details in a prompt before you send it to a model." />
      <ErrorMessage>{error}</ErrorMessage>
      <form onSubmit={check} className="mt-6 grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-xl border bg-card lg:grid-cols-[minmax(0,1fr)_23rem]">
        <div className="flex flex-col p-5">
          <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
            {scan ? (
              <>
                <h2 className="text-sm font-medium">Checked prompt</h2>
                <Button type="button" variant="ghost" size="sm" onPress={() => setScan(null)}>
                  <Pencil /> Edit text
                </Button>
              </>
            ) : (
              <>
                <label htmlFor="safety-content" className="text-sm font-medium">Prompt to check</label>
                {prompts.length > 0 && (
                  <select
                    aria-label="Use a saved prompt"
                    value=""
                    onChange={(event) => setContent(prompts.find((prompt) => prompt.id === event.target.value)?.content ?? "")}
                    className="field-select max-w-56"
                  >
                    <option value="" disabled>Use a saved prompt…</option>
                    {prompts.map((prompt) => <option key={prompt.id} value={prompt.id}>{prompt.title}</option>)}
                  </select>
                )}
              </>
            )}
          </div>
          {scan ? (
            <div className="mt-3 max-h-[32rem] min-h-80 flex-1 overflow-y-auto rounded-lg bg-secondary px-4 py-3 text-sm leading-7 break-words whitespace-pre-wrap">
              {parts.map((part, position) => {
                const index = part.index
                if (index === null) return part.text
                const isKept = kept.has(index)
                return (
                  <mark
                    key={position}
                    className={`rounded px-1 py-0.5 text-foreground ${
                      isKept ? "bg-transparent outline outline-1 outline-muted-foreground/60" : "bg-destructive/15 line-through decoration-destructive"
                    }`}
                  >
                    <span className="sr-only">{isKept ? "Kept: " : "Removed: "}</span>
                    {part.text}
                  </mark>
                )
              })}
            </div>
          ) : (
            <Textarea
              id="safety-content"
              required
              maxLength={50_000}
              placeholder="Paste a prompt, log or email"
              value={content}
              onChange={(event) => setContent(event.target.value)}
              className="mt-3 max-h-[32rem] min-h-80 flex-1 resize-none px-4 py-3 leading-7"
            />
          )}
        </div>

        <div className="flex flex-col border-t p-5 lg:border-t-0 lg:border-l">
          <div aria-live="polite">
            {!scan && (
              <>
                <h2 className="text-sm font-medium">What it looks for</h2>
                <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
                  <li>OpenAI-style and AWS keys</li>
                  <li>Private key blocks</li>
                  <li>Passwords and tokens written as “password: …”</li>
                  <li>Email addresses and phone numbers</li>
                </ul>
                <p className="mt-5 text-[13px] text-muted-foreground">The text goes to your PromptDeck server only. It is not saved or sent to a model.</p>
              </>
            )}
            {scan?.safe && (
              <div className="rounded-lg bg-success/10 p-4">
                <p className="flex items-center gap-2 font-semibold">
                  <ShieldCheck className="size-5 text-success" /> Nothing found
                </p>
                <p className="mt-1.5 text-sm text-muted-foreground">No keys, passwords or personal details matched.</p>
              </div>
            )}
            {scan && !scan.safe && (
              <fieldset>
                <legend className="font-semibold">
                  {scan.findings.length} {scan.findings.length === 1 ? "thing" : "things"} found
                </legend>
                <p className="mt-1 text-sm text-muted-foreground">Ticked items are removed. Untick anything that is fine to send.</p>
                <ul className="mt-3 -ml-2 max-h-80 overflow-y-auto">
                  {scan.findings.map((finding, index) => (
                    <li key={index}>
                      <label className="flex cursor-pointer items-start gap-3 rounded-lg px-2 py-2 text-sm hover:bg-muted">
                        <input type="checkbox" checked={!kept.has(index)} onChange={() => toggle(index)} className="mt-0.5 size-4 shrink-0 accent-primary" />
                        <span className="min-w-0">
                          <span className="block font-medium">{finding.kind}</span>
                          <span className={`block text-[13px] ${finding.severity === "medium" ? "text-muted-foreground" : "text-destructive"}`}>
                            {severityLabels[finding.severity]}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
            {scan && <p className="mt-4 text-[13px] text-muted-foreground">Pattern checks can miss things, so read sensitive prompts yourself too.</p>}
          </div>
          <div className="mt-5 flex flex-col gap-2 lg:mt-auto lg:pt-5">
            {scan ? (
              <>
                {removed > 0 && (
                  <p className="text-[13px] text-muted-foreground">
                    The copy has {removed} {removed === 1 ? "part" : "parts"} replaced with [REDACTED].
                  </p>
                )}
                <Button type="button" onPress={() => onUsePrompt(cleaned)}>
                  <Play /> Use in playground
                </Button>
                <Button type="button" variant="outline" onPress={() => void copy()}>
                  {isCopied ? <Check /> : <Copy />} {isCopied ? "Copied" : removed > 0 ? "Copy cleaned prompt" : "Copy prompt"}
                </Button>
              </>
            ) : (
              <Button type="submit" isDisabled={isBusy || !content.trim()}>
                <ShieldCheck /> {isBusy ? "Checking…" : "Check prompt"}
              </Button>
            )}
          </div>
        </div>
      </form>
    </Screen>
  )
}
