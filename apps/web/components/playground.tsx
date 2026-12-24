"use client"

import { type FormEvent, type ReactNode, useEffect, useRef } from "react"
import { ArrowUp, BookmarkPlus, BookOpen, Check, Copy, CornerDownLeft, ListChecks, Pencil, RefreshCw, Square, ThumbsDown, ThumbsUp } from "lucide-react"

import { MarkdownMessage } from "@/components/markdown-message"
import { Button } from "@/components/ui/button"
import { IconAction } from "@/components/ui/icon-action"
import { Input } from "@/components/ui/input"
import { formatCost, formatDate, formatLatency, formatTokens } from "@/lib/format"
import type { Conversation, Message } from "@/lib/workspace"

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
    title: "Rewrite for an audience",
    prompt: "Rewrite this for {{audience}} in under 60 words:\n\nOur API now returns errors in a consistent format with a machine-readable code.",
  },
]

export function PlaygroundStart({
  recent,
  onPick,
  onOpen,
}: {
  recent: Conversation[]
  onPick: (prompt: string) => void
  onOpen: (id: string) => void
}) {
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
            <span className="relative flex min-h-36 flex-col rounded-xl bg-[#3b0b4a] p-5 text-white sm:h-44">
              <span className="font-mono text-lg leading-none text-[#f0a6f4]" aria-hidden>
                &gt;_
              </span>
              <span className="mt-4 text-[1.05rem] leading-snug font-semibold">{starter.title}</span>
              <span className="mt-1.5 line-clamp-2 text-sm text-white/75">{starter.prompt}</span>
            </span>
          </button>
        ))}
      </div>
      {recent.length > 0 && (
        <section className="mt-12">
          <h2 className="font-semibold">Pick up where you left off</h2>
          <ul className="mt-3 divide-y border-y">
            {recent.map((run) => (
              <li key={run.id}>
                <button
                  onClick={() => onOpen(run.id)}
                  className="flex w-full items-baseline justify-between gap-4 px-1 py-3 text-left outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0 truncate">{run.title}</span>
                  <span className="shrink-0 text-[13px] text-muted-foreground">{formatDate(run.updated_at)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export function ChatThread({
  messages,
  copiedId,
  onCopy,
  onReuse,
  onCheck,
  onFeedback,
  canChangeLast,
  onRegenerate,
  onEditLast,
  onSavePrompt,
}: {
  messages: Message[]
  copiedId: string | null
  onCopy: (message: Message) => void
  onReuse: (content: string) => void
  onCheck: (content: string) => void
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
        const isCopied = copiedId === message.id
        if (message.role === "user") {
          return (
            <article key={message.id} aria-label="Your prompt" className="group/turn -mb-5 flex flex-col items-end">
              <div className="max-w-[85%] rounded-2xl rounded-br-md bg-accent px-4 py-3 break-words whitespace-pre-wrap text-accent-foreground">
                {message.content}
              </div>
              <div className="mt-1 flex transition-opacity group-focus-within/turn:opacity-100 group-hover/turn:opacity-100 lg:opacity-0">
                {message.id === lastPromptId && canChangeLast && <IconAction icon={Pencil} label="Edit and run again" onPress={onEditLast} />}
                <IconAction icon={isCopied ? Check : Copy} label={isCopied ? "Copied" : "Copy prompt"} onPress={() => onCopy(message)} />
                <IconAction icon={BookmarkPlus} label="Save to prompt library" onPress={() => onSavePrompt(message.content)} />
              </div>
            </article>
          )
        }
        const run = message.metrics
        const isLast = message.id === lastId
        return (
          <article key={message.id} aria-label="Reply" className="min-w-0">
            <p className="mb-2 flex flex-wrap items-center gap-x-2 text-[13px] text-muted-foreground">
              <span className="font-mono font-medium text-foreground">{message.model ?? "Assistant"}</span>
              {(message.status === "stopped" || run?.status === "stopped") && <span>Stopped early</span>}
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
            {isLast && canChangeLast && (message.status === "error" || !message.content) && (
              <Button variant="outline" size="sm" className="mt-3" onPress={onRegenerate}>
                <RefreshCw /> Try again
              </Button>
            )}
            {message.content && message.status !== "streaming" && message.status !== "error" && (
              <div className="mt-3 flex flex-wrap items-center gap-1">
                <IconAction icon={isCopied ? Check : Copy} label={isCopied ? "Copied" : "Copy reply"} onPress={() => onCopy(message)} />
                {isLast && canChangeLast && <IconAction icon={RefreshCw} label="Run again with the current settings" onPress={onRegenerate} />}
                <IconAction icon={CornerDownLeft} label="Use as prompt" onPress={() => onReuse(message.content)} />
                <IconAction icon={ListChecks} label="Check this reply" onPress={() => onCheck(message.content)} />
                {run && (
                  <>
                    <IconAction icon={ThumbsUp} label="Good reply" isActive={message.rating === 1} onPress={() => onFeedback(run.id, 1)} />
                    <IconAction icon={ThumbsDown} label="Needs work" isActive={message.rating === -1} onPress={() => onFeedback(run.id, -1)} />
                    <span className="ml-2 text-[13px] text-muted-foreground tabular-nums">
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
  blanks,
  blankValues,
  setBlankValue,
  modelPicker,
  canRun,
  isStreaming,
  onSubmit,
  onStop,
  onOpenTemplates,
  onSavePrompt,
  isEditing,
  onCancelEdit,
}: {
  prompt: string
  setPrompt: (value: string) => void
  /** Names written as {{name}} in the prompt or system instruction. */
  blanks: string[]
  blankValues: Record<string, string>
  setBlankValue: (name: string, value: string) => void
  modelPicker: ReactNode
  canRun: boolean
  isStreaming: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
  onStop: () => void
  onOpenTemplates: () => void
  onSavePrompt: () => void
  isEditing: boolean
  onCancelEdit: () => void
}) {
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
        {blanks.length > 0 && (
          <fieldset className="max-h-48 overflow-y-auto border-b px-4 py-3">
            <legend className="sr-only">Fill in the blanks</legend>
            <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
              {blanks.map((name) => (
                <label key={name} className="flex items-center gap-3 text-sm">
                  <span className="max-w-32 shrink-0 truncate font-mono text-[13px] text-primary">{name}</span>
                  <Input
                    data-blank={name}
                    value={blankValues[name] ?? ""}
                    onChange={(event) => setBlankValue(name, event.target.value)}
                    placeholder="Fill in"
                    className="h-8"
                  />
                </label>
              ))}
            </div>
          </fieldset>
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
          placeholder="Write a prompt. Use {{name}} for a part you want to fill in."
          aria-label="Prompt"
          className="field-sizing-content block max-h-60 min-h-14 w-full resize-none bg-transparent px-4 pt-4 pb-1 leading-6 outline-none placeholder:text-muted-foreground"
        />
        <div className="flex items-center gap-1 p-2.5">
          <Button type="button" variant="ghost" size="sm" onPress={onOpenTemplates} aria-label="Templates">
            <BookOpen /> <span className="max-sm:hidden">Templates</span>
          </Button>
          {prompt.trim() && !isEditing && (
            <Button type="button" variant="ghost" size="sm" onPress={onSavePrompt} aria-label="Save to prompt library">
              <BookmarkPlus /> <span className="max-sm:hidden">Save</span>
            </Button>
          )}
          <div className="flex min-w-0 flex-1 justify-end">{modelPicker}</div>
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
