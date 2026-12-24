"use client"

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react"
import { Download, Menu, PanelRight, Pencil, Pin, Plus, SlidersHorizontal, X } from "lucide-react"

import { AppSidebar, sections } from "@/components/app-sidebar"
import { AuthGate } from "@/components/auth-gate"
import { type Command, CommandMenu } from "@/components/command-menu"
import { FeatureWorkspace, type FeatureView } from "@/components/feature-workspace"
import { InspectorPanel, type InspectorProps } from "@/components/inspector-panel"
import { ChatThread, Composer, PlaygroundStart } from "@/components/playground"
import { RenameDialog, SavePromptDialog } from "@/components/run-dialogs"
import { Button } from "@/components/ui/button"
import { ProvidersView, RunHistoryView } from "@/components/workspace-views"
import { apiFetch, downloadRun, errorText as apiError, type Provider, requestJson, responseError } from "@/lib/api"
import { readPreferences, writePreferences } from "@/lib/preferences"
import type { Conversation, Message, MetricsSummary, NavigationItem, PromptVariable, RunMetric, UsageToday } from "@/lib/workspace"

const emptySummary: MetricsSummary = {
  total_runs: 0,
  completed_runs: 0,
  total_tokens: 0,
  average_latency_ms: 0,
  total_cost_usd: null,
}

export default function Page() {
  return <AuthGate>{(onSignOut) => <Workspace onSignOut={onSignOut} />}</AuthGate>
}

function Workspace({ onSignOut }: { onSignOut?: () => void }) {
  // Rendered only after sign-in has been checked in the browser, so storage is available here.
  const [saved] = useState(readPreferences)
  const [providers, setProviders] = useState<Provider[]>([])
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [summary, setSummary] = useState<MetricsSummary>(emptySummary)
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
  const [feedback, setFeedback] = useState<Record<string, -1 | 1>>({})
  const [isStreaming, setIsStreaming] = useState(false)
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [activeNav, setActiveNav] = useState<NavigationItem>("Playground")
  const [notice, setNotice] = useState<string | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [isNavigationOpen, setIsNavigationOpen] = useState(false)
  const [isInspectorOpen, setIsInspectorOpen] = useState(false)
  const [isVariablePanelOpen, setIsVariablePanelOpen] = useState(false)
  const [isPanelOpen, setIsPanelOpen] = useState(saved.isPanelOpen)
  const [menu, setMenu] = useState<"all" | "templates" | null>(null)
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null)
  const [promptToSave, setPromptToSave] = useState<string | null>(null)
  const [isEditingLast, setIsEditingLast] = useState(false)
  const [variables, setVariables] = useState<PromptVariable[]>([])
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)

  const abortControllerRef = useRef<AbortController | null>(null)
  // The thread as it was before a turn was replaced, to restore if the new run produces nothing.
  const beforeReplaceRef = useRef<Message[] | null>(null)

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
      const [providerResult, conversationResult, metricResult, usageResult] = await Promise.allSettled([
        apiFetch(`/api/providers`).then(async (response) => {
          if (!response.ok) throw new Error("Unable to load provider status.")
          return response.json() as Promise<Provider[]>
        }),
        apiFetch(`/api/conversations`).then(async (response) => {
          if (!response.ok) throw new Error("Unable to load saved runs.")
          return response.json() as Promise<Conversation[]>
        }),
        apiFetch(`/api/metrics/summary`).then(async (response) => {
          if (!response.ok) throw new Error("Unable to load workspace metrics.")
          return response.json() as Promise<MetricsSummary>
        }),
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
      if (metricResult.status === "fulfilled") setSummary(metricResult.value)
      if (usageResult.status === "fulfilled") setUsage(usageResult.value)
      if ([providerResult, conversationResult, metricResult, usageResult].some((result) => result.status === "rejected")) {
        setNotice("Some workspace data could not be refreshed. Check that the API is running.")
      }
    } finally {
      setIsRefreshing(false)
    }
  }

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void refreshControlPlane(), 0)
    return () => window.clearTimeout(initialLoad)
    // The control-plane state is loaded once; subsequent runs call this function explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    function closeDrawers(event: KeyboardEvent) {
      if (event.key !== "Escape") return
      setIsNavigationOpen(false)
      setIsInspectorOpen(false)
    }
    window.addEventListener("keydown", closeDrawers)
    return () => window.removeEventListener("keydown", closeDrawers)
  }, [])

  useEffect(() => {
    writePreferences({
      providerId: provider?.id ?? selectedProviderId,
      model,
      temperature,
      maxTokens: chosenMaxTokens,
      systemPrompt,
      isPanelOpen,
    })
  }, [provider, selectedProviderId, model, temperature, chosenMaxTokens, systemPrompt, isPanelOpen])

  useEffect(() => {
    function openMenu(event: KeyboardEvent) {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      event.preventDefault()
      setMenu((current) => (current ? null : document.querySelector("dialog[open]") ? null : "all"))
    }
    window.addEventListener("keydown", openMenu)
    return () => window.removeEventListener("keydown", openMenu)
  }, [])

  function startNewRun() {
    if (isStreaming) {
      stopStream()
    }
    setConversationId(null)
    setConversationName("New run")
    setMessages([])
    setLastRun(null)
    setPrompt("")
    setIsEditingLast(false)
    setNotice(null)
  }

  function openNewRun() {
    startNewRun()
    setActiveNav("Playground")
    setIsNavigationOpen(false)
  }

  function navigate(destination: NavigationItem) {
    setActiveNav(destination)
    setIsNavigationOpen(false)
  }

  async function loadConversation(id: string) {
    if (isStreaming) stopStream()
    if (isEditingLast) cancelEdit()
    try {
      const response = await apiFetch(`/api/conversations/${id}`)
      if (!response.ok) throw new Error("Unable to load this run history.")
      const conversation = (await response.json()) as Conversation
      setConversationId(conversation.id)
      setConversationName(conversation.title)
      setMessages(conversation.messages.filter((message) => message.role !== "system"))
      setLastRun(null)
      setNotice(null)
    } catch (error) {
      setNotice(apiError(error))
    }
  }

  async function openConversation(id: string) {
    await loadConversation(id)
    setActiveNav("Playground")
    setIsNavigationOpen(false)
  }

  async function deleteConversation(id: string) {
    try {
      const res = await apiFetch(`/api/conversations/${id}`, { method: "DELETE" })
      if (!res.ok) throw new Error("Could not delete run.")
      setConversations((current) => current.filter((item) => item.id !== id))
      if (conversationId === id) {
        startNewRun()
      }
      setNotice("Run deleted.")
      void refreshControlPlane()
    } catch (error) {
      setNotice(apiError(error))
    }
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
      const response = await apiFetch(`/api/runs/${runId}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating }),
      })
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { detail?: string } | null
        throw new Error(body?.detail ?? "Could not save feedback.")
      }
      setFeedback((current) => ({ ...current, [runId]: rating }))
    } catch (error) {
      setNotice(apiError(error))
    }
  }

  function selectProvider(providerId: string) {
    if (providerId !== provider?.id) setModel("")
    setSelectedProviderId(providerId)
    setNotice(null)
  }

  /** Lists every {{name}} in the text that is not listed yet. Returns how many names the text has. */
  function addVariablesFrom(text: string) {
    const names = new Set(Array.from(text.matchAll(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g), (match) => match[1]))
    if (!names.size) return 0
    setVariables((current) => {
      const listed = new Set(current.map((item) => item.name.trim()))
      const added = [...names].filter((name) => !listed.has(name))
      return [...current, ...added.map((name) => ({ id: `variable-${name}-${Date.now()}`, name, value: "" }))]
    })
    setIsVariablePanelOpen(true)
    return names.size
  }

  function extractVariablesFromPrompt() {
    if (!addVariablesFrom(`${systemPrompt} ${prompt}`)) {
      setNotice("No variables found. Write one as {{name}} in the prompt or system instruction.")
    }
  }

  function loadPrompt(content: string, nextSystemPrompt: string) {
    setPrompt(content)
    setSystemPrompt(nextSystemPrompt)
    setIsEditingLast(false)
    setActiveNav("Playground")
    addVariablesFrom(`${nextSystemPrompt} ${content}`)
    window.setTimeout(() => document.getElementById("prompt")?.focus(), 0)
  }

  function cancelEdit() {
    setIsEditingLast(false)
    setPrompt("")
  }

  function interpolateTemplate(template: string) {
    return template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (placeholder, name: string) => {
      const variable = variables.find((item) => item.name.trim() === name.trim())
      return variable?.value || placeholder
    })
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
    const input = interpolateTemplate(prompt).trim()
    const blank = input.match(/\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/)
    if (blank && variables.some((item) => item.name.trim() === blank[1])) {
      setIsVariablePanelOpen(true)
      setNotice(`Fill in "${blank[1]}" before running, or remove it from the list to send it as written.`)
      return
    }
    await runPrompt(input, isEditingLast)
  }

  function regenerate() {
    const last = messages.findLast((message) => message.role === "user")
    if (last) void runPrompt(last.content, true)
  }

  async function runPrompt(input: string, replaceLast: boolean) {
    const resolvedSystemPrompt = interpolateTemplate(systemPrompt)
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
    selectProvider,
    model,
    setModel,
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
    onNavigate: navigate,
    onSearch: () => {
      setIsNavigationOpen(false)
      setMenu("all")
    },
    onOpenConversation: (id: string) => void openConversation(id),
    onStartNewRun: openNewRun,
    onDeleteConversation: (id: string) => void deleteConversation(id),
  }

  const commands: Command[] = [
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
  const openRun = conversations.find((conversation) => conversation.id === conversationId)

  const isPlayground = activeNav === "Playground"
  const needsProvider = apiOnline === true && !provider

  return (
    <main className="flex h-dvh overflow-hidden">
      <aside className="hidden w-64 shrink-0 lg:block">
        <AppSidebar {...sidebarProps} logoId="logo-desktop" />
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
                  <Button variant="ghost" size="icon-sm" onPress={() => togglePin(openRun)} aria-label="Pin run" aria-pressed={openRun.pinned} className={openRun.pinned ? "text-primary" : ""}>
                    <Pin className={openRun.pinned ? "fill-current" : ""} />
                  </Button>
                  <Button variant="ghost" size="icon-sm" onPress={() => setRenaming(openRun)} aria-label="Rename run">
                    <Pencil />
                  </Button>
                  <Button variant="ghost" size="icon-sm" className="max-sm:hidden" onPress={() => exportRun(openRun.id)} aria-label="Download as Markdown">
                    <Download />
                  </Button>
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
              <div data-chat-scroll className="min-h-0 flex-1 overflow-y-auto px-4 sm:px-8">
                {messages.length ? (
                  <ChatThread
                    messages={messages}
                    copiedId={copiedId}
                    feedback={feedback}
                    onCopy={(message) => void copyMessage(message)}
                    onReuse={setPrompt}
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
                    onPick={(value) => {
                      loadPrompt(value, systemPrompt)
                    }}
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
                modelLabel={provider ? model || "Choose a model" : "No model"}
                canRun={Boolean(prompt.trim() && provider && model)}
                isStreaming={isStreaming}
                onSubmit={(event) => void submitPrompt(event)}
                onStop={stopStream}
                variables={variables}
                setVariables={setVariables}
                isVariablePanelOpen={isVariablePanelOpen}
                setIsVariablePanelOpen={setIsVariablePanelOpen}
                onDetectVariables={extractVariablesFromPrompt}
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
          <RunHistoryView
            conversations={conversations}
            summary={summary}
            isRefreshing={isRefreshing}
            onRefresh={() => void refreshControlPlane()}
            onOpen={(id) => void openConversation(id)}
            onDelete={(id) => void deleteConversation(id)}
            onRename={setRenaming}
            onPin={togglePin}
            onExport={exportRun}
          />
        ) : activeNav === "Providers" ? (
          <ProvidersView
            providers={providers}
            isRefreshing={isRefreshing}
            onRefresh={() => void refreshControlPlane()}
            onUse={(id) => {
              selectProvider(id)
              setActiveNav("Playground")
            }}
          />
        ) : (
          <FeatureWorkspace
            view={activeNav as FeatureView}
            providers={providers}
            conversations={conversations}
            onRefresh={refreshControlPlane}
            onUsePrompt={loadPrompt}
          />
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
          onOpenConversation={(id) => void openConversation(id)}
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

      {isNavigationOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <button className="absolute inset-0 bg-black/50" onClick={() => setIsNavigationOpen(false)} aria-label="Close navigation" />
          <aside className="relative h-full w-[min(18rem,85vw)]">
            <AppSidebar {...sidebarProps} logoId="logo-mobile" />
          </aside>
        </div>
      )}

      {/* Stays mounted so the model picker can choose a default on narrow screens too. */}
      <div className={`fixed inset-0 z-50 xl:hidden ${isInspectorOpen ? "" : "hidden"}`} role="dialog" aria-modal="true" aria-label="Run settings">
        <button className="absolute inset-0 bg-black/50" onClick={() => setIsInspectorOpen(false)} aria-label="Close settings" />
        <aside className="relative ml-auto flex h-full w-[min(22rem,92vw)] flex-col bg-background">
          <div className="flex h-14 shrink-0 items-center justify-between border-b pr-3 pl-5">
            <p className="font-semibold">Run settings</p>
            <Button onPress={() => setIsInspectorOpen(false)} variant="ghost" size="icon-sm" aria-label="Close settings">
              <X />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <InspectorPanel {...inspectorProps} />
          </div>
        </aside>
      </div>
    </main>
  )
}
