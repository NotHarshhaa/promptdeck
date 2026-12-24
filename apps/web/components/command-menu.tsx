"use client"

import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react"
import { BookOpen, type LucideIcon, MessageSquareText, Search } from "lucide-react"

import { Modal } from "@/components/ui/modal"
import { requestJson } from "@/lib/api"
import type { Conversation } from "@/lib/workspace"

export type Command = { id: string; group: string; label: string; detail?: string; icon: LucideIcon; run: () => void }

type Template = { id: string; title: string; category: string; content: string; system_prompt: string }

export function CommandMenu({
  commands,
  conversations,
  templatesOnly,
  onOpenConversation,
  onUseTemplate,
  onClose,
}: {
  commands: Command[]
  conversations: Conversation[]
  templatesOnly: boolean
  onOpenConversation: (id: string) => void
  onUseTemplate: (content: string, systemPrompt: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [failed, setFailed] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    requestJson<Template[]>("/api/prompts")
      .then((result) => !cancelled && setTemplates(result))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [])

  const results = useMemo(() => {
    const templateItems: Command[] = (templates ?? []).map((template) => ({
      id: `template-${template.id}`,
      group: "Prompt library",
      label: template.title,
      detail: template.category,
      icon: BookOpen,
      run: () => onUseTemplate(template.content, template.system_prompt),
    }))
    const runItems: Command[] = conversations.map((conversation) => ({
      id: `run-${conversation.id}`,
      group: "Runs",
      label: conversation.title,
      icon: MessageSquareText,
      run: () => onOpenConversation(conversation.id),
    }))
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const matches = (item: Command) => {
      const text = `${item.label} ${item.detail ?? ""}`.toLowerCase()
      return words.every((word) => text.includes(word))
    }
    if (templatesOnly) return templateItems.filter(matches)
    // Before a search, show only the most recent few so every group is visible.
    const limit = words.length ? 8 : 4
    return [
      ...commands.filter(matches),
      ...runItems.filter(matches).slice(0, limit),
      ...templateItems.filter(matches).slice(0, limit),
    ]
  }, [commands, conversations, onOpenConversation, onUseTemplate, query, templates, templatesOnly])

  const index = Math.min(active, results.length - 1)

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [index])

  function choose(item: Command | undefined) {
    if (!item) return
    onClose()
    item.run()
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Enter") {
      event.preventDefault()
      choose(results[index])
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && results.length) {
      event.preventDefault()
      setActive((index + (event.key === "ArrowDown" ? 1 : -1) + results.length) % results.length)
    }
  }

  const label = templatesOnly ? "Choose a template" : "Search PromptDeck"
  const empty = failed && templatesOnly
    ? "The prompt library could not be loaded."
    : templates === null && templatesOnly
      ? "Loading templates…"
      : query
        ? "Nothing matches that search."
        : "Your prompt library is empty. Save a prompt to use it here."

  return (
    <Modal label={label} onClose={onClose} className="mt-[12vh] w-[min(38rem,calc(100vw-2rem))] overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="command-results"
          aria-activedescendant={results[index]?.id}
          aria-label={label}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setActive(0)
          }}
          onKeyDown={handleKey}
          placeholder={templatesOnly ? "Search templates" : "Search screens, runs and templates"}
          className="h-13 min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div ref={listRef} id="command-results" role="listbox" aria-label="Results" className="max-h-[min(24rem,55vh)] overflow-y-auto p-2">
        {results.map((item, position) => (
          <div key={item.id} role="presentation">
            {results[position - 1]?.group !== item.group && (
              <p className="px-3 pt-3 pb-1.5 text-[13px] text-muted-foreground">{item.group}</p>
            )}
            <div
              id={item.id}
              role="option"
              aria-selected={position === index}
              onMouseMove={() => setActive(position)}
              onClick={() => choose(item)}
              className={`flex h-10 cursor-pointer items-center gap-3 rounded-lg px-3 text-sm ${
                position === index ? "bg-accent text-accent-foreground" : ""
              }`}
            >
              <item.icon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.detail && <span className="shrink-0 text-[13px] text-muted-foreground">{item.detail}</span>}
            </div>
          </div>
        ))}
        {!results.length && <p className="px-3 py-8 text-center text-sm text-muted-foreground">{empty}</p>}
      </div>
    </Modal>
  )
}
