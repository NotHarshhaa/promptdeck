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
import type { Conversation, NavigationItem } from "@/lib/workspace"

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
      { label: "Cost analytics", name: "Usage and cost", icon: BarChart3 },
      { label: "Run history", icon: History },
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
  onSearch: () => void
  onNavigate: (destination: NavigationItem) => void
  onOpenConversation: (id: string) => void
  onStartNewRun: () => void
  onDeleteConversation: (id: string) => void
  onSignOut?: () => void
  logoId: string
}) {
  return (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex items-center gap-2.5 px-5 pt-5 pb-4">
        <PromptDeckLogo className="size-8" gradientId={logoId} />
        <p className="text-lg font-semibold tracking-tight text-white">PromptDeck</p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 [scrollbar-color:var(--sidebar-hover)_transparent]">
        <button
          onClick={onStartNewRun}
          className={`flex h-10 w-full items-center gap-2.5 rounded-lg bg-sidebar-hover px-3 text-sm font-medium text-white transition-colors hover:bg-[#582068] ${focusRing}`}
        >
          <Plus className="size-4" /> New run
        </button>
        <button
          onClick={onSearch}
          aria-keyshortcuts="Control+K Meta+K"
          className={`mt-1 flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors hover:bg-sidebar-hover hover:text-white ${focusRing}`}
        >
          <Search className="size-4" /> <span className="flex-1">Search</span>
          <kbd className="font-sans text-[13px] opacity-75 max-lg:hidden">Ctrl K</kbd>
        </button>

        <nav aria-label="Workspace">
          {sections.map((section) => (
            <div key={section.title} className="mt-5">
              <p className="px-3 pb-1.5 text-[13px] opacity-75">{section.title}</p>
              {section.items.map(({ label, name, icon: Icon }) => {
                const isActive = activeNav === label
                return (
                  <button
                    key={label}
                    onClick={() => onNavigate(label)}
                    aria-current={isActive ? "page" : undefined}
                    className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm transition-colors ${focusRing} ${
                      isActive ? "bg-white font-semibold text-[#3b0b4a]" : "hover:bg-sidebar-hover hover:text-white"
                    }`}
                  >
                    <Icon className={`size-4 ${isActive ? "text-[#9a1b9f]" : ""}`} />
                    {name ?? label}
                  </button>
                )
              })}
            </div>
          ))}
        </nav>

        {conversations.length > 0 && (
          <div className="mt-6">
            <p className="px-3 pb-1.5 text-[13px] opacity-75">Recent runs</p>
            {conversations.slice(0, 12).map((conversation) => (
              <div
                key={conversation.id}
                className={`group flex items-center rounded-lg transition-colors hover:bg-sidebar-hover ${
                  conversation.id === conversationId && activeNav === "Playground" ? "bg-sidebar-hover text-white" : ""
                }`}
              >
                <button
                  onClick={() => onOpenConversation(conversation.id)}
                  title={conversation.title}
                  className={`h-9 min-w-0 flex-1 truncate rounded-lg px-3 items-center gap-2 text-left text-sm ${focusRing}`}
                >
                  {conversation.pinned && <Pin className="mr-1.5 inline size-3.5 -translate-y-px fill-current opacity-80" aria-label="Pinned" />}
                  {conversation.title}
                </button>
                <button
                  onClick={() => onDeleteConversation(conversation.id)}
                  aria-label={`Delete run ${conversation.title}`}
                  className={`mr-1 grid size-7 shrink-0 place-items-center rounded-md group-hover:opacity-100 hover:text-white focus-visible:opacity-100 lg:opacity-0 ${focusRing}`}
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-white/10 py-2.5 pr-3 pl-5">
        <p className="flex items-center gap-2 text-[13px]" role="status">
          <span className={`size-2 rounded-full ${apiOnline ? "bg-emerald-400" : apiOnline === false ? "bg-amber-400" : "bg-white/40"}`} />
          {apiOnline ? "API connected" : apiOnline === false ? "API offline" : "Connecting…"}
        </p>
        <div className="flex items-center">
          <ThemeToggle />
          {onSignOut && (
            <button
              onClick={onSignOut}
              aria-label="Sign out"
              title="Sign out"
              className={`grid size-8 place-items-center rounded-lg transition-colors hover:bg-sidebar-hover hover:text-white ${focusRing}`}
            >
              <LogOut className="size-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
