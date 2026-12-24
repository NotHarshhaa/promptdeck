"use client"

import { type FormEvent, useEffect, useRef } from "react"
import { ArrowUp, BookmarkPlus, BookOpen, Check, Copy, CornerDownLeft, Pencil, Plus, RefreshCw, Square, ThumbsDown, ThumbsUp, Variable, Wand2, X } from "lucide-react"

import { MarkdownMessage } from "@/components/markdown-message"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"
import { formatCost, formatLatency, formatTokens } from "@/lib/format"
import type { Message, PromptVariable } from "@/lib/workspace"

const starters = [
  {
    title: "Extract structured data",
    prompt:
      'Extract the name, company and request from this message as JSON.\n\n"Hi, this is Maya from Northwind. Could you move our review to Thursday afternoon?"',
  },
  {
    title: "Review a function",
    prompt:
      "Review this Python function for bugs and suggest a fix.\n\n```python\ndef average(values):\n    return sum(values) / len(values)\n```",
  },
  {
    title: "Rewrite with a variable",
    prompt: "Rewrite this for {{audience}} in under 60 words:\n\nOur API now returns errors in a consistent format with a machine-readable code.",
  },
]

export function PlaygroundStart({ onPick }: { onPick: (prompt: string) => void }) {
  return (
    <div className="mx-auto w-full max-w-3xl py-6 sm:py-12">
      <h1 className="text-[2rem] leading-[1.1] font-semibold sm:text-[2.75rem]">What do you want to test?</h1>
      <p className="mt-3 max-w-xl text-muted-foreground">
        Write a prompt below, or start from one of these cards. Follow-up prompts remember the conversation.
      </p>
      {/* The deck: each card sits on the edges of two more, like the PromptDeck mark. */}
      <div className="mt-14 grid gap-x-5 gap-y-12 sm:grid-cols-3">
        {starters.map((starter) => (
          <button
            key={starter.title}
            onClick={() => onPick(starter.prompt)}
            className="group relative rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
          >
            <span className="absolute inset-x-5 -top-5 h-16 rounded-xl bg-[#db2777]/45 transition-transform duration-200 group-hover:-translate-y-1.5" />
            <span className="absolute inset-x-2.5 -top-2.5 h-16 rounded-xl bg-[#a21caf]/75 transition-transform duration-200 group-hover:-translate-y-0.5" />
            <span className="relative flex min-h-36 flex-col sm:h-44 rounded-xl bg-[#3b0b4a] p-5 text-white">
              <span className="font-mono text-lg leading-none text-[#f0a6f4]" aria-hidden>
                &gt;_
              </span>
              <span className="mt-4 text-[1.05rem] leading-snug font-semibold">{starter.title}</span>
              <span className="mt-1.5 line-clamp-2 text-sm text-white/75">{starter.prompt}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

export function ChatThread({
  messages,
  copiedId,
  feedback,
  onCopy,
  onReuse,
  onFeedback,
  canChangeLast,
  onRegenerate,
  onEditLast,
  onSavePrompt,
}: {
  messages: Message[]
  copiedId: string | null
  feedback: Record<string, -1 | 1>
  onCopy: (message: Message) => void
  onReuse: (content: string) => void
  onFeedback: (runId: string, rating: -1 | 1) => void
  canChangeLast: boolean
  onRegenerate: () => void
  onEditLast: () => void
  onSavePrompt: (content: string) => void
}) {
  const lastPromptId = messages.findLast((message) => message.role === "user")?.id
  const lastId = messages.at(-1)?.id

  const endRef = useRef<HTMLDivElement>(null)
  const count = messages.length
  const lastLength = messages.at(-1)?.content.length ?? 0

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" })
  }, [count])

  useEffect(() => {
    // Follow the reply only while the reader is already near the bottom.
    const scroller = endRef.current?.closest("[data-chat-scroll]")
    if (scroller && scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 160) {
      scroller.scrollTop = scroller.scrollHeight
    }
  }, [lastLength])

  return (
    <div className="mx-auto w-full max-w-3xl space-y-8 py-6">
      {messages.map((message) => {
        if (message.role === "user") {
          return (
            <article key={message.id} className="group/turn -mb-5 flex flex-col items-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-4 py-3 break-words whitespace-pre-wrap text-accent-foreground">
                {message.content}
              </div>
              <div className="mt-1 flex text-muted-foreground transition-opacity group-focus-within/turn:opacity-100 group-hover/turn:opacity-100 lg:opacity-0">
                {message.id === lastPromptId && canChangeLast && (
                  <TooltipTrigger>
                    <Button variant="ghost" size="icon-xs" onPress={onEditLast} aria-label="Edit and run again">
                      <Pencil />
                    </Button>
                    <Tooltip>Edit and run again</Tooltip>
                  </TooltipTrigger>
                )}
                <TooltipTrigger>
                  <Button variant="ghost" size="icon-xs" onPress={() => onSavePrompt(message.content)} aria-label="Save to prompt library">
                    <BookmarkPlus />
                  </Button>
                  <Tooltip>Save to prompt library</Tooltip>
                </TooltipTrigger>
              </div>
            </article>
          )
        }
        const run = message.metrics
        return (
          <article key={message.id} className="min-w-0">
            <p className="mb-2 flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
              <span className="font-mono font-medium text-foreground">{message.model ?? "Assistant"}</span>
              {message.status === "stopped" && <span>Stopped early</span>}
            </p>
            {message.status === "error" ? (
              <div role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm break-words text-destructive">
                {message.content}
              </div>
            ) : message.content ? (
              <MarkdownMessage content={message.content} />
            ) : message.status === "stopped" ? (
              <p className="text-muted-foreground">Stopped before the model replied.</p>
            ) : (
              <p className="flex items-center gap-2 text-muted-foreground" role="status">
                <span className="size-2 animate-pulse rounded-full bg-primary" /> Waiting for the model
              </p>
            )}
            {message.id === lastId && canChangeLast && (message.status === "error" || !message.content) && (
              <Button variant="outline" size="sm" className="mt-3" onPress={onRegenerate}>
                <RefreshCw /> Try again
              </Button>
            )}
            {message.content && message.status !== "streaming" && message.status !== "error" && (
              <div className="mt-3 flex flex-wrap items-center gap-1 text-muted-foreground">
                <TooltipTrigger>
                  <Button variant="ghost" size="icon-xs" onPress={() => onCopy(message)} aria-label="Copy reply">
                    {copiedId === message.id ? <Check className="text-success" /> : <Copy />}
                  </Button>
                  <Tooltip>{copiedId === message.id ? "Copied" : "Copy"}</Tooltip>
                </TooltipTrigger>
                <TooltipTrigger>
                  <Button variant="ghost" size="icon-xs" onPress={() => onReuse(message.content)} aria-label="Use as prompt">
                    <CornerDownLeft />
                  </Button>
                  <Tooltip>Use as prompt</Tooltip>
                </TooltipTrigger>
                {message.id === lastId && canChangeLast && (
                  <TooltipTrigger>
                    <Button variant="ghost" size="icon-xs" onPress={onRegenerate} aria-label="Regenerate reply">
                      <RefreshCw />
                    </Button>
                    <Tooltip>Regenerate with the current settings</Tooltip>
                  </TooltipTrigger>
                )}
                {run && (
                  <>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className={feedback[run.id] === 1 ? "bg-accent text-accent-foreground" : ""}
                      onPress={() => onFeedback(run.id, 1)}
                      aria-label="Good reply"
                      aria-pressed={feedback[run.id] === 1}
                    >
                      <ThumbsUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      className={feedback[run.id] === -1 ? "bg-accent text-accent-foreground" : ""}
                      onPress={() => onFeedback(run.id, -1)}
                      aria-label="Needs work"
                      aria-pressed={feedback[run.id] === -1}
                    >
                      <ThumbsDown />
                    </Button>
                    <span className="ml-2 text-[13px] tabular-nums">
                      {formatLatency(run.latency_ms)}, {formatTokens(run.prompt_tokens + run.completion_tokens)} tokens
                      {run.cost_usd !== null && `, ${formatCost(run.cost_usd)}`}
                    </span>
                  </>
                )}
              </div>
            )}
          </article>
        )
      })}
      <div ref={endRef} />
    </div>
  )
}

export function Composer({
  prompt,
  setPrompt,
  modelLabel,
  canRun,
  isStreaming,
  onSubmit,
  onStop,
  variables,
  setVariables,
  isVariablePanelOpen,
  setIsVariablePanelOpen,
  onDetectVariables,
  onOpenTemplates,
  onSavePrompt,
  isEditing,
  onCancelEdit,
}: {
  prompt: string
  setPrompt: (value: string) => void
  modelLabel: string
  canRun: boolean
  isStreaming: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onStop: () => void
  variables: PromptVariable[]
  setVariables: (update: (current: PromptVariable[]) => PromptVariable[]) => void
  isVariablePanelOpen: boolean
  setIsVariablePanelOpen: (open: boolean) => void
  onDetectVariables: () => void
  onOpenTemplates: () => void
  onSavePrompt: () => void
  isEditing: boolean
  onCancelEdit: () => void
}) {
  function updateVariable(id: string, field: "name" | "value", value: string) {
    setVariables((current) => current.map((item) => (item.id === id ? { ...item, [field]: value } : item)))
  }

  return (
    <form onSubmit={onSubmit} className="px-4 pb-4 sm:px-8 sm:pb-6">
      <div className="mx-auto max-w-3xl rounded-2xl border border-input bg-card shadow-[0_6px_24px_-12px_rgb(43_10_58/0.35)] transition-colors focus-within:border-ring">
        {isEditing && (
          <div className="flex items-center justify-between gap-3 border-b py-2 pr-2.5 pl-4 text-sm">
            <p>Editing your last prompt. Its reply will be replaced.</p>
            <Button type="button" variant="ghost" size="sm" onPress={onCancelEdit}>
              Cancel
            </Button>
          </div>
        )}
        {isVariablePanelOpen && (
          <div className="border-b p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-sm font-semibold">Variables</p>
                <p className="text-[13px] text-muted-foreground">
                  Write <code className="font-mono">{"{{name}}"}</code> in the prompt or system instruction.
                </p>
              </div>
              <Button type="button" variant="ghost" size="icon-xs" onPress={() => setIsVariablePanelOpen(false)} aria-label="Close variables">
                <X />
              </Button>
            </div>
            <div className="mt-3 space-y-2">
              {variables.map((variable) => (
                <div key={variable.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] gap-2">
                  <Input value={variable.name} onChange={(event) => updateVariable(variable.id, "name", event.target.value)} placeholder="Name" aria-label="Variable name" className="font-mono" />
                  <Input value={variable.value} onChange={(event) => updateVariable(variable.id, "value", event.target.value)} placeholder="Value" aria-label={`Value for ${variable.name || "variable"}`} />
                  <Button type="button" variant="ghost" size="icon" onPress={() => setVariables((current) => current.filter((item) => item.id !== variable.id))} aria-label={`Remove ${variable.name || "variable"}`}>
                    <X />
                  </Button>
                </div>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onPress={onDetectVariables}>
                <Wand2 /> Find in prompt
              </Button>
              <Button type="button" variant="ghost" size="sm" onPress={() => setVariables((current) => [...current, { id: `variable-${Date.now()}-${current.length}`, name: "", value: "" }])}>
                <Plus /> Add variable
              </Button>
            </div>
          </div>
        )}
        <textarea
          id="prompt"
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }
          }}
          placeholder="Write a prompt"
          aria-label="Prompt"
          className="field-sizing-content block max-h-60 min-h-14 w-full resize-none bg-transparent px-4 pt-4 pb-1 leading-6 outline-none placeholder:text-muted-foreground"
        />
        <div className="flex items-center gap-1 p-2.5">
          <Button type="button" variant="ghost" size="sm" onPress={onOpenTemplates} aria-label="Templates">
            <BookOpen /> <span className="max-sm:hidden">Templates</span>
          </Button>
          <Button type="button" variant="ghost" size="sm" onPress={() => setIsVariablePanelOpen(!isVariablePanelOpen)} aria-expanded={isVariablePanelOpen} aria-label="Variables">
            <Variable /> <span className="max-sm:hidden">Variables</span>{variables.length > 0 && ` (${variables.length})`}
          </Button>
          {prompt.trim() && !isEditing && (
            <Button type="button" variant="ghost" size="sm" onPress={onSavePrompt} aria-label="Save to prompt library">
              <BookmarkPlus /> <span className="max-sm:hidden">Save</span>
            </Button>
          )}
          <span className="mr-1 min-w-0 flex-1 truncate text-right font-mono text-[13px] text-muted-foreground">{modelLabel}</span>
          {isStreaming ? (
            <Button type="button" onPress={onStop} aria-label="Stop" size="icon">
              <Square className="size-3.5 fill-current" />
            </Button>
          ) : (
            <Button type="submit" isDisabled={!canRun} aria-label="Run prompt" size="icon">
              <ArrowUp />
            </Button>
          )}
        </div>
      </div>
    </form>
  )
}
