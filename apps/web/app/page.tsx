"use client"

import { type FormEvent, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from "react"
import { Download, Menu, PanelRight, Pencil, Pin, Plus, SlidersHorizontal, Trash2, X } from "lucide-react"

import { AnalyticsView } from "@/components/analytics-view"
import { AppSidebar, sections } from "@/components/app-sidebar"
import { AuthGate } from "@/components/auth-gate"
import { CommandMenu } from "@/components/command-menu"
import { CompareModels } from "@/components/compare-models"
import { Evaluations } from "@/components/evaluations"
import { ExportsView } from "@/components/exports-view"
import { InspectorPanel, type InspectorProps } from "@/components/inspector-panel"
import { ModelPicker } from "@/components/model-picker"
import { ChatThread, Composer, PlaygroundStart } from "@/components/playground"
import { PromptLibrary } from "@/components/prompt-library"
import { ProvidersView } from "@/components/providers-view"
import { RenameDialog, SavePromptDialog } from "@/components/run-dialogs"
import { RunHistory } from "@/components/run-history"
import { SafetyChecks } from "@/components/safety-checks"
import { ConfirmDialog } from "@/components/screen"
import { TestSuites } from "@/components/test-suites"
import { Button } from "@/components/ui/button"
import { Drawer } from "@/components/ui/drawer"
import { IconAction } from "@/components/ui/icon-action"
import type { SearchItem } from "@/components/ui/search-dialog"
import { apiFetch, downloadRun, errorText as apiError, type Provider, requestJson, responseError } from "@/lib/api"
import { readPreferences, writePreferences } from "@/lib/preferences"
import { hashFor, parseHash } from "@/lib/routes"
import { blanksIn, fillBlanks } from "@/lib/template"
import { hasUnsavedChanges } from "@/lib/unsaved"
import type { Conversation, Message, NavigationItem, RunMetric, UsageToday } from "@/lib/workspace"

export default function Page() {
  return <AuthGate>{(onSignOut) => <Workspace onSignOut={onSignOut} />}</AuthGate>
}

function Workspace({ onSignOut }: { onSignOut?: () => void }) {
  // Rendered only after sign-in has been checked in the browser, so storage is available here.
  const [saved] = useState(readPreferences)
  const [initialRoute] = useState(() => parseHash(window.location.hash))
  const [providers, setProviders] = useState<Provider[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [selectedProviderId, setSelectedProviderId] = useState(saved.providerId)
  const [model, setModel] = useState(saved.model)
  const [conversationId, setConversationId] = useState<string | null>(null)
  const [conversationName, setConversationName] = useState("New run")
  const [messages, setMessages] = useState<Message[]>([])
  const [prompt, setPrompt] = useState("")
  const [systemPrompt, setSystemPrompt] = useState(saved.systemPrompt)
  const [temperature, setTemperature] = useState(saved.temperature)
  const [chosenMaxTokens, setMaxTokens] = useState(saved.maxTokens)
  const [usage, setUsage] = useState<UsageToday | null>(null)
  const [lastRun, setLastRun] = useState<RunMetric | null>(null)
  const [isStreaming, setIsStreaming] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [activeNav, setActiveNav] = useState<NavigationItem>(initialRoute.view)
  const [notice, setNotice] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [isNavigationOpen, setIsNavigationOpen] = useState(false)
  const [isInspectorOpen, setIsInspectorOpen] = useState(false)
  const [isPanelOpen, setIsPanelOpen] = useState(saved.isPanelOpen)
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(saved.isSidebarCollapsed)
  const [menu, setMenu] = useState<"all" | "templates" | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const [promptToSave, setPromptToSave] = useState<string | null>(null)
  const [isEditingLast, setIsEditingLast] = useState(false)
  const [blankValues, setBlankValues] = useState<Record<string, string>>({})
  const [runToDelete, setRunToDelete] = useState<Conversation | null>(null)
  const [replyToCheck, setReplyToCheck] = useState<string | null>(null)
  // What to do once the reader agrees to lose unsaved edits.
  const [pendingLeave, setPendingLeave] = useState<{ go: () => void } | null>(null)
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)

  const abortControllerRef = useRef<AbortController | null>(null)
  // The thread as it was before a turn was replaced, to restore if the new run produces nothing.
  const beforeReplaceRef = useRef<Message[] | null>(null)
  // Only the run opened last may fill the screen, however slowly the others load.
  const openingRef = useRef(0)
  // Blanks the reader was already told about; running again sends them as written.
  const warnedBlanksRef = useRef("")

  const provider = useMemo(
    () =>
      providers.find((item) => item.id === selectedProviderId && item.configured) ??
      providers.find((item) => item.configured),
    [providers, selectedProviderId],
  )

  const maxTokens = Math.min(chosenMaxTokens, usage?.max_output_tokens || Infinity)

  async function refreshControlPlane() {
    setIsRefreshing(true)
    try {
      const [providerResult, conversationResult, usageResult] = await Promise.allSettled([
        requestJson<Provider[]>("/api/providers"),
        requestJson<Conversation[]>("/api/conversations?limit=200"),
        requestJson<UsageToday>("/api/usage"),
      ])
      if (providerResult.status === "fulfilled") {
        setProviders(providerResult.value)
        // A remembered model belongs to its provider, so drop both once that provider is gone.
        if (selectedProviderId && !providerResult.value.some((item) => item.id === selectedProviderId && item.configured)) {
          setSelectedProviderId(null)
          setModel("")
        }
        setApiOnline(true)
      } else {
        setApiOnline(false)
      }
      if (conversationResult.status === "fulfilled") setConversations(conversationResult.value)
      if (usageResult.status === "fulfilled") setUsage(usageResult.value)
      if ([providerResult, conversationResult, usageResult].some((result) => result.status === "rejected")) {
        setNotice("Some workspace data could not be refreshed. Check that the API is running.")
      }
    } finally {
      setIsRefreshing(false)
    }
  }

  useEffect(() => {
    const initialLoad = window.setTimeout(() => {
      void refreshControlPlane()
      if (initialRoute.runId) void loadConversation(initialRoute.runId)
    }, 0)
    return () => window.clearTimeout(initialLoad)
    // The control-plane state is loaded once; subsequent runs call this function explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  // The address names the open screen and run, so back, reload and bookmarks work.
  const routeHash = hashFor(activeNav, conversationId)

  useEffect(() => {
    const current = window.location.hash
    if (current === routeHash) return
    // The first screen, and an empty playground that just got its run, are not steps to go back to.
    const isStep = current !== "" && !(current === hashFor("Playground", null) && routeHash.startsWith(current))
    window.history[isStep ? "pushState" : "replaceState"](null, "", routeHash)
  }, [routeHash])

  const followAddress = useEffectEvent(() => {
    const { view, runId } = parseHash(window.location.hash)
    if (hashFor(view, runId) === routeHash) return
    const go = () => {
      if (runId && runId !== conversationId) void openConversation(runId)
      else {
        if (view === "Playground" && !runId && conversationId) clearRun()
        show(view)
      }
    }
    if (hasUnsavedChanges()) window.history.pushState(null, "", routeHash)
    leave(go)
  })

  useEffect(() => {
    const onPopState = () => followAddress()
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [])

  useEffect(() => {
    writePreferences({
      providerId: provider?.id ?? selectedProviderId,
      model,
      temperature,
      maxTokens: chosenMaxTokens,
      systemPrompt,
      isPanelOpen,
      isSidebarCollapsed,
    })
  }, [provider, selectedProviderId, model, temperature, chosenMaxTokens, systemPrompt, isPanelOpen, isSidebarCollapsed])

  useEffect(() => {
    function openMenu(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      event.preventDefault()
      setMenu((current) => (current ? null : document.querySelector("dialog[open]") ? null : "all"))
    }
    window.addEventListener("keydown", openMenu)
    return () => window.removeEventListener("keydown", openMenu)
  }, [])

  /** Runs `go` now, or after asking if an editor has unsaved changes. */
  function leave(go: () => void) {
    if (hasUnsavedChanges()) setPendingLeave({ go })
    else go()
  }

  function show(view: NavigationItem) {
    setActiveNav(view)
    setReplyToCheck(null)
    setIsNavigationOpen(false)
  }

  function clearRun() {
    if (isStreaming) stopStream()
    openingRef.current += 1
    setConversationId(null)
    setConversationName("New run")
    setMessages([])
    setLastRun(null)
    setIsEditingLast(false)
    setNotice(null)
  }

  function startNewRun() {
    clearRun()
    setPrompt("")
  }

  function openNewRun() {
    leave(() => {
      startNewRun()
      show("Playground")
    })
  }

  function navigate(destination: NavigationItem) {
    if (destination === activeNav) setIsNavigationOpen(false)
    else leave(() => show(destination))
  }

  async function loadConversation(id: string) {
    if (isStreaming) stopStream()
    if (isEditingLast) cancelEdit()
    const opening = ++openingRef.current
    try {
      const conversation = await requestJson<Conversation>(`/api/conversations/${encodeURIComponent(id)}`)
      if (opening !== openingRef.current) return
      setConversationId(conversation.id)
      setConversationName(conversation.title)
      setMessages(conversation.messages.filter((message) => message.role !== "system"))
      setLastRun(conversation.messages.findLast((message) => message.metrics)?.metrics ?? null)
      setNotice(null)
    } catch (error) {
      if (opening === openingRef.current) setNotice(apiError(error))
    }
  }

  async function openConversation(id: string) {
    await loadConversation(id)
    show("Playground")
  }

  async function deleteConversation(id: string) {
    await requestJson(`/api/conversations/${id}`, { method: "DELETE" })
    setConversations((current) => current.filter((item) => item.id !== id))
    if (conversationId === id) startNewRun()
    setNotice("Run deleted.")
    void refreshControlPlane()
  }

  async function updateConversation(id: string, change: { title?: string; pinned?: boolean }) {
    const updated = await requestJson<Conversation>(`/api/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
    })
    if (conversationId === id) setConversationName(updated.title)
    void refreshControlPlane()
  }

  function togglePin(conversation: Conversation) {
    updateConversation(conversation.id, { pinned: !conversation.pinned }).catch((error) => setNotice(apiError(error)))
  }

  function exportRun(id: string) {
    downloadRun(id, "markdown").catch((error) => setNotice(apiError(error)))
  }

  async function copyMessage(message: Message) {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopiedId(message.id)
      window.setTimeout(() => setCopiedId(null), 1400)
    } catch {
      setNotice("The browser could not access the clipboard.")
    }
  }

  async function submitRunFeedback(runId: string, rating: -1 | 1) {
    try {
      await requestJson(`/api/runs/${runId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating }),
      })
      setMessages((current) => current.map((message) => (message.metrics?.id === runId ? { ...message, rating } : message)))
    } catch (error) {
      setNotice(apiError(error))
    }
  }

  // Stable, because every model picker waits on it to report a default.
  const chooseModel = useCallback((providerId: string, name: string) => {
    setSelectedProviderId(providerId)
    setModel(name)
  }, [])

  function loadPrompt(content: string, nextSystemPrompt: string) {
    leave(() => {
      setPrompt(content)
      setSystemPrompt(nextSystemPrompt)
      setIsEditingLast(false)
      show("Playground")
      window.setTimeout(() => (document.querySelector<HTMLElement>("[data-blank]") ?? document.getElementById("prompt"))?.focus(), 0)
    })
  }

  function cancelEdit() {
    setIsEditingLast(false)
    setPrompt("")
  }

  function stopStream() {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    setIsStreaming(false)
    const before = beforeReplaceRef.current
    beforeReplaceRef.current = null
    setMessages((current) =>
      before && !current.at(-1)?.content
        ? before
        : current.map((message) => (message.status === "streaming" ? { ...message, status: "stopped" } : message))
    )
    setNotice(before ? "Run stopped." : "Run stopped. The partial response is saved.")
    // The API records the partial run once it sees the disconnect.
    window.setTimeout(() => void refreshControlPlane(), 600)
  }

  async function submitPrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!provider || !model || isStreaming) return
    const input = fillBlanks(prompt, blankValues).trim()
    const empty = blanksIn(input, fillBlanks(systemPrompt, blankValues))
    if (empty.length && warnedBlanksRef.current !== empty.join()) {
      warnedBlanksRef.current = empty.join()
      document.querySelector<HTMLElement>(`[data-blank="${empty[0]}"]`)?.focus()
      setNotice(`Fill in ${empty.join(", ")}, or run again to send ${empty.length === 1 ? "it" : "them"} as written.`)
      return
    }
    await runPrompt(input, isEditingLast)
  }

  function regenerate() {
    const last = messages.findLast((message) => message.role === "user")
    if (last) void runPrompt(last.content, true)
  }

  async function runPrompt(input: string, replaceLast: boolean) {
    const resolvedSystemPrompt = fillBlanks(systemPrompt, blankValues)
    if (!input || !provider || !model || isStreaming) return

    const lastPrompt = replaceLast ? messages.findLastIndex((message) => message.role === "user") : -1
    // A turn the API refused was never saved, so there is nothing to replace on the server.
    const isSaved = lastPrompt >= 0 && !messages[lastPrompt].id.startsWith("user-")
    const before = lastPrompt >= 0 ? messages : null
    beforeReplaceRef.current = before

    const userMessage: Message = { id: `user-${Date.now()}`, role: "user", content: input, status: "complete" }
    const assistantId = `assistant-${Date.now()}`
    setMessages([
      ...(lastPrompt >= 0 ? messages.slice(0, lastPrompt) : messages),
      userMessage,
      { id: assistantId, role: "assistant", content: "", model, status: "streaming" },
    ])
    if (!replaceLast || isEditingLast) setPrompt("")
    setIsEditingLast(false)
    setNotice(null)
    setIsStreaming(true)

    const controller = new AbortController()
    abortControllerRef.current = controller

    try {
      const response = await apiFetch(`/api/chat/stream`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          provider: provider.id,
          model,
          prompt: input,
          system_prompt: resolvedSystemPrompt,
          temperature,
          max_tokens: maxTokens,
          conversation_id: conversationId,
          replace_message_id: isSaved ? messages[lastPrompt].id : null,
        }),
      })
      if (!response.ok || !response.body) {
        throw await responseError(response, "The API did not return a response stream.")
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ""
      let answer = ""
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const events = buffer.split("\n\n")
        buffer = events.pop() ?? ""
        for (const block of events) {
          const data = block.split("\n").find((line) => line.startsWith("data: "))
          if (!data) continue
          const payload = JSON.parse(data.slice(6)) as {
            type: "start" | "token" | "complete" | "error"
            content?: string
            message?: string
            conversation_id?: string
            title?: string
            truncated?: boolean
            prompt_id?: string
            metrics?: RunMetric
          }
          if (payload.type === "start") {
            setConversationId(payload.conversation_id ?? null)
            setConversationName(payload.title ?? "Untitled run")
            const promptId = payload.prompt_id
            if (promptId) {
              setMessages((current) =>
                current.map((message) => (message.id === userMessage.id ? { ...message, id: promptId } : message))
              )
            }
          }
          if (payload.type === "token") {
            answer += payload.content ?? ""
            setMessages((current) =>
              current.map((message) => (message.id === assistantId ? { ...message, content: answer } : message))
            )
          }
          if (payload.type === "complete") {
            if (payload.truncated) setNotice("The response reached the maximum token limit and may be cut off.")
            if (payload.metrics) {
              setLastRun(payload.metrics)
              const metrics = payload.metrics
              setMessages((current) =>
                current.map((message) => (message.id === assistantId ? { ...message, metrics } : message))
              )
            }
          }
          if (payload.type === "error") throw new Error(payload.message ?? "Provider execution failed.")
        }
      }
      setMessages((current) =>
        current.map((message) => (message.id === assistantId ? { ...message, status: "complete" } : message))
      )
      await refreshControlPlane()
    } catch (error) {
      if (controller.signal.aborted) {
        return
      }
      const message = apiError(error)
      setNotice(message)
      setMessages((current) =>
        before && isSaved
          ? before
          : current.map((item) => (item.id === assistantId ? { ...item, content: message, status: "error" } : item))
      )
      void refreshControlPlane()
    } finally {
      // A newer run may already own these after a stop.
      if (abortControllerRef.current === controller) {
        setIsStreaming(false)
        abortControllerRef.current = null
      }
    }
  }

  const inspectorProps: InspectorProps = {
    providers,
    provider,
    model,
    onChooseModel: chooseModel,
    temperature,
    setTemperature,
    maxTokens,
    setMaxTokens,
    systemPrompt,
    setSystemPrompt,
    lastRun,
    usage,
  }

  const sidebarProps = {
    onSignOut,
    activeNav,
    apiOnline,
    conversationId,
    conversations,
    usage,
    onNavigate: navigate,
    onSearch: () => {
      setIsNavigationOpen(false)
      setMenu("all")
    },
    onOpenConversation: (id: string) => leave(() => void openConversation(id)),
    onStartNewRun: openNewRun,
    onDeleteConversation: setRunToDelete,
  }

  const commands: SearchItem[] = [
    { id: "command-new", group: "Actions", label: "New run", icon: Plus, run: openNewRun },
    ...sections.flatMap((section) =>
      section.items.map(({ label, name, icon }) => ({
        id: `command-${label.replaceAll(" ", "-")}`,
        group: "Go to",
        label: name ?? label,
        icon,
        run: () => navigate(label),
      }))
    ),
  ]
  const blanks = blanksIn(systemPrompt, prompt)
  const openRun = conversations.find((conversation) => conversation.id === conversationId)

  const isPlayground = activeNav === "Playground"
  const needsProvider = apiOnline === true && !provider

  return (
    <main className="flex h-dvh overflow-hidden">
      <aside className={`hidden shrink-0 lg:block ${isSidebarCollapsed ? "w-16" : "w-64"}`}>
        <AppSidebar
          {...sidebarProps}
          logoId="logo-desktop"
          isCollapsed={isSidebarCollapsed}
          onToggle={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
        />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className={`flex h-14 shrink-0 items-center gap-2 border-b px-3 sm:px-5 ${isPlayground ? "" : "lg:hidden"}`}>
          <Button variant="ghost" size="icon" className="lg:hidden" onPress={() => setIsNavigationOpen(true)} aria-label="Open navigation">
            <Menu />
          </Button>
          <p className="min-w-0 flex-1 truncate font-semibold">{isPlayground ? conversationName : "PromptDeck"}</p>
          {isPlayground && (
            <>
              {openRun && (
                <>
                  <IconAction icon={Pin} size="icon-sm" label={openRun.pinned ? "Unpin run" : "Pin run"} isActive={openRun.pinned} onPress={() => togglePin(openRun)} />
                  <IconAction icon={Pencil} size="icon-sm" label="Rename run" onPress={() => setRenaming(openRun)} />
                  <IconAction icon={Download} size="icon-sm" label="Download as Markdown" className="max-sm:hidden" onPress={() => exportRun(openRun.id)} />
                  <IconAction icon={Trash2} size="icon-sm" label="Delete run" className="max-sm:hidden" onPress={() => setRunToDelete(openRun)} />
                </>
              )}
              {messages.length > 0 && (
                <Button variant="ghost" size="sm" onPress={startNewRun} aria-label="New run">
                  <Plus /> <span className="max-sm:hidden">New run</span>
                </Button>
              )}
              <Button variant="outline" size="sm" className="xl:hidden" onPress={() => setIsInspectorOpen(true)} aria-label="Settings">
                <SlidersHorizontal /> <span className="max-sm:hidden">Settings</span>
              </Button>
              <Button variant="ghost" size="icon-sm" className="max-xl:hidden" onPress={() => setIsPanelOpen(!isPanelOpen)} aria-label="Settings panel" aria-pressed={isPanelOpen}>
                <PanelRight />
              </Button>
            </>
          )}
        </header>

        {isPlayground ? (
          <div className="flex min-h-0 flex-1">
            <section className="flex min-w-0 flex-1 flex-col">
              <div data-chat-scroll className="min-h-0 flex-1 overflow-y-auto px-4 [scrollbar-gutter:stable_both-edges] sm:px-8">
                {messages.length ? (
                  <ChatThread
                    messages={messages}
                    copiedId={copiedId}
                    onCopy={(message) => void copyMessage(message)}
                    onReuse={(content) => loadPrompt(content, systemPrompt)}
                    onCheck={(content) => {
                      show("Evaluations")
                      setReplyToCheck(content)
                    }}
                    onFeedback={(runId, rating) => void submitRunFeedback(runId, rating)}
                    canChangeLast={!isStreaming && Boolean(provider && model)}
                    onRegenerate={regenerate}
                    onEditLast={() => {
                      setPrompt(messages.findLast((message) => message.role === "user")?.content ?? "")
                      setIsEditingLast(true)
                      document.getElementById("prompt")?.focus()
                    }}
                    onSavePrompt={setPromptToSave}
                  />
                ) : (
                  <PlaygroundStart
                    recent={[...conversations].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 3)}
                    onPick={(value) => loadPrompt(value, systemPrompt)}
                    onOpen={(id) => void openConversation(id)}
                  />
                )}
              </div>
              {(needsProvider || apiOnline === false) && (
                <div className="px-4 pb-3 sm:px-8">
                  <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-3 rounded-xl bg-accent px-4 py-3 text-sm text-accent-foreground">
                    <p className="min-w-52 flex-1">
                      {needsProvider
                        ? "Connect a provider to run prompts. Gemini and Groq both have a free tier."
                        : "The API isn't responding. Start it, then try again."}
                    </p>
                    <Button size="sm" onPress={() => (needsProvider ? navigate("Providers") : void refreshControlPlane())} isDisabled={isRefreshing}>
                      {needsProvider ? "Set up a provider" : "Try again"}
                    </Button>
                  </div>
                </div>
              )}
              <Composer
                prompt={prompt}
                setPrompt={setPrompt}
                blanks={blanks}
                blankValues={blankValues}
                setBlankValue={(name, value) => setBlankValues((current) => ({ ...current, [name]: value }))}
                modelPicker={<ModelPicker variant="inline" providers={providers} provider={provider} model={model} onChange={chooseModel} />}
                canRun={Boolean(prompt.trim() && provider && model)}
                isStreaming={isStreaming}
                onSubmit={(event) => void submitPrompt(event)}
                onStop={stopStream}
                onOpenTemplates={() => setMenu("templates")}
                onSavePrompt={() => setPromptToSave(prompt)}
                isEditing={isEditingLast}
                onCancelEdit={cancelEdit}
              />
            </section>
            <aside className={`hidden w-80 shrink-0 overflow-y-auto border-l ${isPanelOpen ? "xl:block" : ""}`} aria-label="Run settings">
              <InspectorPanel {...inspectorProps} />
            </aside>
          </div>
        ) : activeNav === "Run history" ? (
          <RunHistory
            conversations={conversations}
            onOpen={(id) => void openConversation(id)}
            onStart={openNewRun}
            onDelete={setRunToDelete}
            onRename={setRenaming}
            onPin={togglePin}
            onExport={exportRun}
          />
        ) : activeNav === "Providers" ? (
          <ProvidersView
            providers={providers}
            isRefreshing={isRefreshing || apiOnline === null}
            onRefresh={() => void refreshControlPlane()}
            onUse={(id) => {
              if (id !== provider?.id) chooseModel(id, "")
              show("Playground")
            }}
          />
        ) : activeNav === "Compare models" ? (
          <CompareModels
            providers={providers}
            onRefresh={refreshControlPlane}
            onOpenProviders={() => show("Providers")}
            onTry={(content, nextSystemPrompt, choice) => {
              startNewRun()
              if (providers.some((item) => item.id === choice.provider && item.configured)) chooseModel(choice.provider, choice.model)
              loadPrompt(content, nextSystemPrompt)
            }}
          />
        ) : activeNav === "Prompt library" ? (
          <PromptLibrary onUsePrompt={loadPrompt} />
        ) : activeNav === "Test suites" ? (
          <TestSuites providers={providers} onRefresh={refreshControlPlane} />
        ) : activeNav === "Evaluations" ? (
          <Evaluations conversations={conversations} initialReply={replyToCheck} />
        ) : activeNav === "Safety checks" ? (
          <SafetyChecks onUsePrompt={(content) => loadPrompt(content, systemPrompt)} />
        ) : activeNav === "Exports" ? (
          <ExportsView conversations={conversations} />
        ) : (
          <AnalyticsView />
        )}
      </div>

      {notice && (
        <div role="status" className="fixed top-4 left-1/2 z-60 flex w-max max-w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 items-start gap-3 rounded-xl bg-foreground py-2.5 pr-2 pl-4 text-sm text-background shadow-lg">
          <span className="min-w-0 py-0.5 break-words">{notice}</span>
          <button onClick={() => setNotice(null)} className="grid size-6 shrink-0 place-items-center rounded-md hover:bg-background/20" aria-label="Dismiss">
            <X className="size-4" />
          </button>
        </div>
      )}

      {menu && (
        <CommandMenu
          key={menu}
          commands={commands}
          conversations={conversations}
          templatesOnly={menu === "templates"}
          onOpenConversation={(id) => leave(() => void openConversation(id))}
          onUseTemplate={loadPrompt}
          onClose={() => setMenu(null)}
        />
      )}
      {renaming && (
        <RenameDialog
          title={renaming.title}
          onClose={() => setRenaming(null)}
          onRename={(title) => updateConversation(renaming.id, { title })}
        />
      )}
      {promptToSave !== null && (
        <SavePromptDialog
          content={promptToSave}
          systemPrompt={systemPrompt}
          onClose={() => setPromptToSave(null)}
          onSaved={(title) => setNotice(`Saved "${title}" to the prompt library.`)}
        />
      )}

      {runToDelete && (
        <ConfirmDialog title="Delete this run?" action="Delete" onConfirm={() => deleteConversation(runToDelete.id)} onClose={() => setRunToDelete(null)}>
          “{runToDelete.title}” and all its messages will be gone for good.
        </ConfirmDialog>
      )}
      {pendingLeave && (
        <ConfirmDialog title="Leave without saving?" action="Discard changes" onConfirm={pendingLeave.go} onClose={() => setPendingLeave(null)}>
          Your edits on this screen have not been saved.
        </ConfirmDialog>
      )}

      {isNavigationOpen && (
        <Drawer label="Navigation" side="left" onClose={() => setIsNavigationOpen(false)}>
          <AppSidebar {...sidebarProps} logoId="logo-mobile" />
        </Drawer>
      )}
      {isInspectorOpen && (
        <Drawer label="Run settings" side="right" onClose={() => setIsInspectorOpen(false)}>
          <div className="flex h-full flex-col">
            <div className="flex h-14 shrink-0 items-center justify-between border-b pr-3 pl-5">
              <p className="font-semibold">Run settings</p>
              <Button onPress={() => setIsInspectorOpen(false)} variant="ghost" size="icon-sm" aria-label="Close settings">
                <X />
              </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <InspectorPanel {...inspectorProps} />
            </div>
          </div>
        </Drawer>
      )}
    </main>
  )
}
