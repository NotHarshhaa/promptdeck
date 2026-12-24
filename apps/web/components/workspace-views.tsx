"use client"

import { useState } from "react"
import { Check, Copy, Download, ExternalLink, Pencil, Pin, RefreshCw, Search, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { Provider } from "@/lib/api"
import { formatDate, formatLatency, formatTokens } from "@/lib/format"
import type { Conversation, MetricsSummary } from "@/lib/workspace"

const keyPages: Record<string, { label: string; url: string }> = {
  openai: { label: "Get an API key", url: "https://platform.openai.com/api-keys" },
  anthropic: { label: "Get an API key", url: "https://platform.claude.com" },
  google: { label: "Get an API key", url: "https://aistudio.google.com/apikey" },
  groq: { label: "Get an API key", url: "https://console.groq.com/keys" },
  ollama: { label: "Install Ollama", url: "https://ollama.com/download" },
}

function ViewShell({ title, description, onRefresh, isRefreshing, children }: { title: string; description: string; onRefresh: () => void; isRefreshing: boolean; children: React.ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:py-9">
      <div className="mx-auto max-w-6xl pb-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[1.75rem] leading-tight font-semibold">{title}</h1>
            <p className="mt-1.5 max-w-2xl text-muted-foreground">{description}</p>
          </div>
          <Button onPress={onRefresh} variant="outline" size="sm" isDisabled={isRefreshing}>
            <RefreshCw className={isRefreshing ? "animate-spin" : ""} /> Refresh
          </Button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function RunHistoryView({
  conversations,
  summary,
  isRefreshing,
  onRefresh,
  onOpen,
  onDelete,
  onRename,
  onPin,
  onExport,
}: {
  conversations: Conversation[]
  summary: MetricsSummary
  isRefreshing: boolean
  onRefresh: () => void
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  onRename: (conversation: Conversation) => void
  onPin: (conversation: Conversation) => void
  onExport: (id: string) => void
}) {
  const [search, setSearch] = useState("")
  const query = search.trim().toLowerCase()
  const visible = conversations.filter((conversation) => conversation.title.toLowerCase().includes(query))
  const stats = [
    ["Runs", summary.total_runs.toLocaleString("en")],
    ["Completed", summary.completed_runs.toLocaleString("en")],
    ["Tokens", formatTokens(summary.total_tokens)],
    ["Average response time", formatLatency(summary.average_latency_ms)],
  ]

  return (
    <ViewShell title="Run history" description="Pinned runs first, then the most recent, up to 50. Open one to read it or keep going." onRefresh={onRefresh} isRefreshing={isRefreshing}>
      <dl className="mt-7 grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border md:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse justify-end bg-card p-5">
            <dt className="text-[13px] text-muted-foreground">{label}</dt>
            <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="relative mt-6">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search by title" aria-label="Search runs" className="pl-9" />
      </div>
      {visible.length ? (
        <ul className="mt-4 divide-y overflow-hidden rounded-xl border">
          {visible.map((conversation) => (
            <li key={conversation.id} className="flex items-center gap-1 bg-card pr-3 transition-colors hover:bg-muted">
              <button onClick={() => onOpen(conversation.id)} className="min-w-0 flex-1 px-5 py-3.5 text-left outline-none focus-visible:bg-accent">
                <span className="block truncate font-medium">{conversation.title}</span>
                <span className="block text-[13px] text-muted-foreground">{formatDate(conversation.updated_at)}</span>
              </button>
              <Button
                onPress={() => onPin(conversation)}
                variant="ghost"
                size="icon-sm"
                className={conversation.pinned ? "text-primary" : "text-muted-foreground"}
                aria-pressed={conversation.pinned}
                aria-label={`Pin ${conversation.title}`}
              >
                <Pin className={conversation.pinned ? "fill-current" : ""} />
              </Button>
              <Button onPress={() => onRename(conversation)} variant="ghost" size="icon-sm" className="text-muted-foreground max-sm:hidden" aria-label={`Rename ${conversation.title}`}>
                <Pencil />
              </Button>
              <Button onPress={() => onExport(conversation.id)} variant="ghost" size="icon-sm" className="text-muted-foreground max-sm:hidden" aria-label={`Download ${conversation.title}`}>
                <Download />
              </Button>
              <Button onPress={() => onDelete(conversation.id)} variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-destructive" aria-label={`Delete ${conversation.title}`}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          {query ? "No runs match that search." : "No runs yet. Send a prompt in the playground to create one."}
        </p>
      )}
    </ViewShell>
  )
}

export function ProvidersView({
  providers,
  isRefreshing,
  onRefresh,
  onUse,
}: {
  providers: Provider[]
  isRefreshing: boolean
  onRefresh: () => void
  onUse: (id: string) => void
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null)

  async function copyLine(provider: Provider) {
    const value = provider.id === "ollama" ? "http://localhost:11434" : ""
    try {
      await navigator.clipboard.writeText(`${provider.required_env}=${value}`)
      setCopiedId(provider.id)
      window.setTimeout(() => setCopiedId(null), 1500)
    } catch {
      // Clipboard access was refused; the name is visible on the page.
    }
  }

  return (
    <ViewShell
      title="Providers"
      description="Keys stay in the .env file on your API server and never reach the browser. Add one, then restart the API."
      onRefresh={onRefresh}
      isRefreshing={isRefreshing}
    >
      {providers.length ? (
        <ul className="mt-7 divide-y overflow-hidden rounded-xl border bg-card">
          {providers.map((provider) => (
            <li key={provider.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-5">
              <span className="grid size-11 shrink-0 place-items-center rounded-lg text-lg font-semibold text-[#1f1024]" style={{ backgroundColor: provider.color }} aria-hidden>
                {provider.name[0]}
              </span>
              <div className="min-w-48 flex-1">
                <p className="font-semibold">{provider.name}</p>
                <p className="text-[13px] text-muted-foreground">
                  {provider.configured ? (
                    <span className="font-medium text-success">Connected</span>
                  ) : (
                    <>
                      Needs <code className="font-mono">{provider.required_env}</code>
                    </>
                  )}
                </p>
              </div>
              {provider.configured ? (
                <Button onPress={() => onUse(provider.id)}>Use in playground</Button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <a href={keyPages[provider.id]?.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-primary underline-offset-4 hover:underline">
                    {keyPages[provider.id]?.label} <ExternalLink className="size-3.5" />
                  </a>
                  <Button onPress={() => void copyLine(provider)} variant="outline">
                    {copiedId === provider.id ? <Check className="text-success" /> : <Copy />}
                    {copiedId === provider.id ? "Copied" : "Copy .env line"}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-7 rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          The API isn&apos;t responding. Start it, then refresh.
        </p>
      )}
    </ViewShell>
  )
}
