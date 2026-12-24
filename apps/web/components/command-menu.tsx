"use client"

import { useEffect, useState } from "react"
import { BookOpen, MessageSquareText } from "lucide-react"

import { type SearchItem, SearchDialog } from "@/components/ui/search-dialog"
import { requestJson } from "@/lib/api"
import type { Conversation } from "@/lib/workspace"

type Template = { id: string; title: string; category: string; content: string; system_prompt: string }

export function CommandMenu({
  commands,
  conversations,
  templatesOnly,
  onOpenConversation,
  onUseTemplate,
  onClose,
}: {
  commands: SearchItem[]
  conversations: Conversation[]
  templatesOnly: boolean
  onOpenConversation: (id: string) => void
  onUseTemplate: (content: string, systemPrompt: string) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState("")
  const [templates, setTemplates] = useState<Template[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    requestJson<Template[]>("/api/prompts")
      .then((result) => !cancelled && setTemplates(result))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [])

  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const matches = (item: SearchItem) => {
    const text = `${item.label} ${item.detail ?? ""}`.toLowerCase()
    return words.every((word) => text.includes(word))
  }
  const templateItems = (templates ?? [])
    .map((template): SearchItem => ({
      id: `template-${template.id}`,
      group: "Prompt library",
      label: template.title,
      detail: template.category,
      icon: BookOpen,
      run: () => onUseTemplate(template.content, template.system_prompt),
    }))
    .filter(matches)
  const runItems = conversations
    .map((conversation): SearchItem => ({
      id: `run-${conversation.id}`,
      group: "Runs",
      label: conversation.title,
      icon: MessageSquareText,
      run: () => onOpenConversation(conversation.id),
    }))
    .filter(matches)
  // Before a search, show only the most recent few so every group is visible.
  const limit = words.length ? 8 : 4
  const items = templatesOnly ? templateItems : [...commands.filter(matches), ...runItems.slice(0, limit), ...templateItems.slice(0, limit)]

  const empty =
    failed && templatesOnly
      ? "The prompt library could not be loaded."
      : templates === null && templatesOnly
        ? "Loading templates…"
        : query
          ? "Nothing matches that search."
          : "Your prompt library is empty. Save a prompt to use it here."

  return (
    <SearchDialog
      label={templatesOnly ? "Choose a template" : "Search PromptDeck"}
      placeholder={templatesOnly ? "Search templates" : "Search screens, runs and templates"}
      items={items}
      query={query}
      onQueryChange={setQuery}
      empty={empty}
      onClose={onClose}
    />
  )
}
