"use client"

import { useEffect, useState } from "react"
import { Download, Pencil, Pin, Plus, Search, Trash2 } from "lucide-react"

import { EmptyState, ErrorMessage, Screen, ScreenHeader } from "@/components/screen"
import { Button } from "@/components/ui/button"
import { IconAction } from "@/components/ui/icon-action"
import { Input } from "@/components/ui/input"
import { errorText, requestJson } from "@/lib/api"
import { formatTokens } from "@/lib/format"
import type { Conversation } from "@/lib/workspace"

const PAGE = 50
const API_MAX = 200

function dayStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
}

function groupOf(run: Conversation) {
  if (run.pinned) return "Pinned"
  const date = new Date(run.updated_at)
  const days = Math.round((dayStart(new Date()) - dayStart(date)) / 86_400_000)
  if (days <= 0) return "Today"
  if (days === 1) return "Yesterday"
  if (days < 7) return "Earlier this week"
  return date.toLocaleDateString(undefined, { month: "long", year: "numeric" })
}

function timeOf(run: Conversation) {
  const date = new Date(run.updated_at)
  return dayStart(date) === dayStart(new Date())
    ? date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

export function RunHistory({
  conversations,
  onOpen,
  onStart,
  onDelete,
  onRename,
  onPin,
  onExport,
}: {
  /** The workspace's own list. A new one means something changed, so this screen loads again. */
  conversations: Conversation[]
  onOpen: (id: string) => void
  onStart: () => void
  onDelete: (conversation: Conversation) => void
  onRename: (conversation: Conversation) => void
  onPin: (conversation: Conversation) => void
  onExport: (id: string) => void
}) {
  const [search, setSearch] = useState("")
  const [query, setQuery] = useState("")
  const [count, setCount] = useState(PAGE)
  const [result, setResult] = useState<{ query: string; runs: Conversation[]; hasMore: boolean } | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim())
      setCount(PAGE)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        // One more than shown tells whether there is another page.
        const runs: Conversation[] = []
        while (runs.length <= count) {
          const limit = Math.min(API_MAX, count + 1 - runs.length)
          const page = await requestJson<Conversation[]>(`/api/conversations?${new URLSearchParams({ search: query, limit: String(limit), offset: String(runs.length) })}`)
          if (cancelled) return
          runs.push(...page)
          if (page.length < limit) break
        }
        setResult({ query, runs: runs.slice(0, count), hasMore: runs.length > count })
        setError(null)
      } catch (caught) {
        if (!cancelled) setError(errorText(caught))
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [query, count, conversations])

  const groups: { title: string; runs: Conversation[] }[] = []
  for (const run of result?.runs ?? []) {
    const title = groupOf(run)
    if (groups.at(-1)?.title === title) groups.at(-1)!.runs.push(run)
    else groups.push({ title, runs: [run] })
  }

  return (
    <Screen>
      <ScreenHeader
        title="Run history"
        description="Every playground conversation. Open one to read it or keep going."
        actions={<Button onPress={onStart}><Plus /> New run</Button>}
      />
      <div className="relative mt-7">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={search}
          maxLength={200}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search titles, prompts and replies"
          aria-label="Search runs"
          className="h-10 pl-9"
        />
      </div>
      <ErrorMessage>{error}</ErrorMessage>
      {!result && !error && <p role="status" className="mt-8 text-muted-foreground">Loading runs…</p>}

      {groups.map((group) => (
        <section key={group.title} className="mt-8">
          <h2 className="text-sm font-semibold">{group.title}</h2>
          <ul className="mt-2 divide-y border-y">
            {group.runs.map((run) => (
              <li key={run.id} className="flex flex-wrap items-center gap-x-3 py-1.5 sm:flex-nowrap">
                <button onClick={() => onOpen(run.id)} className="group min-w-0 flex-1 basis-full rounded-lg py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring sm:basis-0">
                  <span className="block truncate font-medium group-hover:text-primary">{run.title}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {timeOf(run)}
                    {run.models.length > 0 && <>, <span className="font-mono">{run.models.join(", ")}</span></>}
                    {run.total_tokens > 0 && `, ${formatTokens(run.total_tokens)} tokens`}
                  </span>
                </button>
                <div className="-ml-2 flex shrink-0 sm:ml-0">
                  <IconAction icon={Pin} size="icon-sm" label={run.pinned ? "Unpin" : "Pin"} isActive={run.pinned} onPress={() => onPin(run)} />
                  <IconAction icon={Pencil} size="icon-sm" label="Rename" onPress={() => onRename(run)} />
                  <IconAction icon={Download} size="icon-sm" label="Download as Markdown" onPress={() => onExport(run.id)} />
                  <IconAction icon={Trash2} size="icon-sm" label="Delete" onPress={() => onDelete(run)} />
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {result?.hasMore && (
        <div className="mt-6 text-center">
          <Button variant="outline" onPress={() => setCount(count + PAGE)}>Show more</Button>
        </div>
      )}
      {result && !result.runs.length &&
        (result.query ? (
          <EmptyState title="Nothing found">No title, prompt or reply contains “{result.query}”.</EmptyState>
        ) : (
          <EmptyState title="No runs yet" action={<Button onPress={onStart}>Open the playground</Button>}>
            Send a prompt in the playground and it is saved here.
          </EmptyState>
        ))}
    </Screen>
  )
}
