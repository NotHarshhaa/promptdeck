"use client"

import {
  BarChart3,
  BookOpen,
  Download,
  GitCompare,
  History,
  ListChecks,
  LogOut,
  type LucideIcon,
  MessageSquareText,
  PanelLeft,
  Pin,
  PlugZap,
  Plus,
  Search,
  ShieldCheck,
  TestTube2,
  Trash2,
} from "lucide-react"

import { PromptDeckLogo } from "@/components/promptdeck-logo"
import { ThemeToggle } from "@/components/theme-toggle"
import type { Conversation, NavigationItem, UsageToday } from "@/lib/workspace"

export const sections: { title: string; items: { label: NavigationItem; name?: string; icon: LucideIcon }[] }[] = [
  {
    title: "Build",
    items: [
      { label: "Playground", icon: MessageSquareText },
      { label: "Compare models", icon: GitCompare },
      { label: "Prompt library", icon: BookOpen },
    ],
  },
  {
    title: "Check quality",
    items: [
      { label: "Test suites", icon: TestTube2 },
      { label: "Evaluations", icon: ListChecks },
      { label: "Safety checks", icon: ShieldCheck },
    ],
  },
  {
    title: "Review",
    items: [
      { label: "Run history", icon: History },
      { label: "Cost analytics", name: "Usage and cost", icon: BarChart3 },
      { label: "Exports", icon: Download },
      { label: "Providers", icon: PlugZap },
    ],
  },
]

const focusRing = "outline-none focus-visible:ring-2 focus-visible:ring-white/70"

export function AppSidebar({
  activeNav,
  apiOnline,
  conversationId,
  conversations,
  usage,
  isCollapsed = false,
  onToggle,
  onSearch,
  onNavigate,
  onOpenConversation,
  onStartNewRun,
  onDeleteConversation,
  onSignOut,
  logoId,
}: {
  activeNav: NavigationItem
  apiOnline: boolean | null
  conversationId: string | null
  conversations: Conversation[]
  usage: UsageToday | null
  isCollapsed?: boolean
  /** Absent in the phone drawer, which is closed instead. */
  onToggle?: () => void
  onSearch: () => void
  onNavigate: (destination: NavigationItem) => void
  onOpenConversation: (id: string) => void
  onStartNewRun: () => void
  onDeleteConversation: (conversation: Conversation) => void
  onSignOut?: () => void
  logoId: string
}) {
  const row = `flex h-9 w-full items-center gap-2.5 rounded-lg text-left text-sm transition-colors ${isCollapsed ? "justify-center" : "px-3"} ${focusRing}`
  const quiet = "hover:bg-sidebar-hover hover:text-white"
  const iconButton = `grid size-8 shrink-0 place-items-center rounded-lg transition-colors ${quiet} ${focusRing}`
  const name = (text: string) => (isCollapsed ? { "aria-label": text, title: text } : {})

  const runs = isCollapsed ? [] : conversations.slice(0, 14)
  const groups = [
    { title: "Pinned", items: runs.filter((run) => run.pinned) },
    { title: "Recent runs", items: runs.filter((run) => !run.pinned) },
  ].filter((group) => group.items.length)

  const share = usage?.daily_runs ? Math.min(100, (usage.runs / usage.daily_runs) * 100) : null

  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className={`flex h-16 shrink-0 items-center gap-2.5 ${isCollapsed ? "justify-center" : "pr-3 pl-5"}`}>
        {isCollapsed ? (
          <button onClick={onToggle} aria-label="Expand sidebar" title="Expand sidebar" className={`rounded-lg ${focusRing}`}>
            <PromptDeckLogo className="size-8" gradientId={logoId} />
          </button>
        ) : (
          <>
            <PromptDeckLogo className="size-8" gradientId={logoId} />
            <p className="flex-1 text-lg font-semibold tracking-tight text-white">PromptDeck</p>
            {onToggle && (
              <button onClick={onToggle} aria-label="Collapse sidebar" title="Collapse sidebar" className={iconButton}>
                <PanelLeft className="size-4" />
              </button>
            )}
          </>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 [scrollbar-color:var(--sidebar-hover)_transparent]">
        <button onClick={onStartNewRun} {...name("New run")} className={`${row} h-10 bg-sidebar-hover font-medium text-white hover:bg-[#582068]`}>
          <Plus className="size-4" /> {!isCollapsed && "New run"}
        </button>
        <button onClick={onSearch} aria-keyshortcuts="Control+K Meta+K" {...name("Search")} className={`${row} mt-1 ${quiet}`}>
          <Search className="size-4" />
          {!isCollapsed && (
            <>
              <span className="flex-1">Search</span>
              <kbd className="font-sans text-[13px] opacity-75 max-lg:hidden">Ctrl K</kbd>
            </>
          )}
        </button>

        <nav aria-label="Workspace">
          {sections.map((section) => (
            <div key={section.title} className={isCollapsed ? "mt-3 border-t border-white/10 pt-3" : "mt-5"}>
              {!isCollapsed && <p className="px-3 pb-1.5 text-[13px] opacity-75">{section.title}</p>}
              {section.items.map(({ label, name: shownName, icon: Icon }) => {
                const isActive = activeNav === label
                return (
                  <button
                    key={label}
                    onClick={() => onNavigate(label)}
                    aria-current={isActive ? "page" : undefined}
                    {...name(shownName ?? label)}
                    className={`${row} ${isActive ? "bg-white font-semibold text-[#3b0b4a]" : quiet}`}
                  >
                    <Icon className={`size-4 shrink-0 ${isActive ? "text-[#9a1b9f]" : ""}`} />
                    {!isCollapsed && (shownName ?? label)}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        {groups.map((group) => (
          <div key={group.title} className="mt-6">
            <p className="px-3 pb-1.5 text-[13px] opacity-75">{group.title}</p>
            {group.items.map((run) => {
              const isOpen = run.id === conversationId && activeNav === "Playground"
              return (
                <div key={run.id} className={`group flex items-center rounded-lg transition-colors hover:bg-sidebar-hover ${isOpen ? "bg-sidebar-hover text-white" : ""}`}>
                  <button
                    onClick={() => onOpenConversation(run.id)}
                    title={run.title}
                    aria-current={isOpen || undefined}
                    className={`h-9 min-w-0 flex-1 truncate rounded-lg px-3 text-left text-sm ${focusRing}`}
                  >
                    {run.pinned && <Pin className="mr-1.5 inline size-3.5 -translate-y-px fill-current opacity-80" aria-hidden />}
                    {run.title}
                  </button>
                  <button
                    onClick={() => onDeleteConversation(run)}
                    aria-label={`Delete run ${run.title}`}
                    className={`mr-1 grid size-7 shrink-0 place-items-center rounded-md group-hover:opacity-100 hover:text-white focus-visible:opacity-100 lg:opacity-0 ${focusRing}`}
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              )
            })}
          </div>
        ))}
      </div>

      <div className="border-t border-white/10 p-3">
        {!isCollapsed && usage && share !== null && (
          <button onClick={() => onNavigate("Cost analytics")} className={`mb-2 block w-full rounded-lg px-2 py-1.5 text-left text-[13px] ${quiet} ${focusRing}`}>
            <span className="flex justify-between gap-2">
              <span>Runs today</span>
              <span className="tabular-nums">{usage.runs} of {usage.daily_runs}</span>
            </span>
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/15" aria-hidden>
              <span className={`block h-full rounded-full ${share >= 90 ? "bg-amber-400" : "bg-[#d86bde]"}`} style={{ width: `${share}%` }} />
            </span>
          </button>
        )}
        <div className={`flex items-center gap-1 ${isCollapsed ? "flex-col" : "pl-2"}`}>
          <p className="flex flex-1 items-center gap-2 text-[13px]" role="status" title={isCollapsed ? (apiOnline ? "Connected" : "Offline") : undefined}>
            <span className={`size-2 rounded-full ${apiOnline ? "bg-emerald-400" : apiOnline === false ? "bg-amber-400" : "bg-white/40"}`} />
            <span className={isCollapsed ? "sr-only" : ""}>{apiOnline ? "Connected" : apiOnline === false ? "API offline" : "Connecting…"}</span>
          </p>
          <ThemeToggle />
          {onSignOut && (
            <button onClick={onSignOut} aria-label="Sign out" title="Sign out" className={iconButton}>
              <LogOut className="size-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
