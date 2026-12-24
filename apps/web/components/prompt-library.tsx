"use client"

import { type FormEvent, Fragment, useEffect, useState } from "react"
import { Play, Plus, RotateCcw, Search, Trash2 } from "lucide-react"

import { BackButton, ConfirmDialog, EmptyState, ErrorMessage, Screen, ScreenHeader } from "@/components/screen"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { errorText, requestJson } from "@/lib/api"
import { diffLines } from "@/lib/diff"
import { formatDate } from "@/lib/format"

type Revision = { id: string; version: number; content: string; system_prompt: string; change_note?: string | null; created_at: string }
type Prompt = {
  id: string
  title: string
  description: string
  category: string
  tags: string[]
  content: string
  system_prompt: string
  latest_version: number
  updated_at: string
  revisions: Revision[]
}
type Draft = { title: string; description: string; category: string; tags: string; content: string; system_prompt: string }
type UsePrompt = (content: string, systemPrompt: string) => void

const blank: Draft = { title: "", description: "", category: "General", tags: "", content: "", system_prompt: "You are a helpful assistant." }
const variable = /(\{\{\s*[a-zA-Z0-9_-]+\s*\}\})/

function toDraft(prompt: Prompt): Draft {
  return { ...prompt, tags: prompt.tags.join(", ") }
}

function splitTags(tags: string) {
  return tags.split(",").map((tag) => tag.trim()).filter(Boolean)
}

function variablesIn(text: string) {
  return [...new Set(text.split(variable).filter((part) => variable.test(part)).map((part) => part.slice(2, -2).trim()))]
}

/** Prompt text with every {{name}} picked out. */
function PromptText({ text }: { text: string }) {
  return text.split(variable).map((part, index) =>
    index % 2 ? (
      <span key={index} className="rounded bg-accent px-1 font-mono text-[0.92em] text-accent-foreground">
        {part.slice(2, -2).trim()}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    )
  )
}

export function PromptLibrary({ onUsePrompt }: { onUsePrompt: UsePrompt }) {
  const [prompts, setPrompts] = useState<Prompt[] | null>(null)
  const [open, setOpen] = useState<Prompt | "new" | null>(null)
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    requestJson<Prompt[]>("/api/prompts").then(setPrompts).catch((caught) => setError(errorText(caught)))
  }, [])

  async function openPrompt(id: string) {
    try {
      // The list leaves out past versions, so read the whole prompt.
      setOpen(await requestJson<Prompt>(`/api/prompts/${id}`))
      setError(null)
    } catch (caught) {
      setError(errorText(caught))
    }
  }

  const categories = [...new Set(prompts?.map((prompt) => prompt.category))].sort()

  if (open) {
    return (
      <PromptEditor
        key={open === "new" ? "new" : open.id}
        initial={open === "new" ? null : open}
        categories={categories}
        onUsePrompt={onUsePrompt}
        onClose={() => setOpen(null)}
        onSaved={(saved) => setPrompts((current) => [saved, ...(current ?? []).filter((prompt) => prompt.id !== saved.id)])}
        onDeleted={(id) => setPrompts((current) => (current ?? []).filter((prompt) => prompt.id !== id))}
      />
    )
  }

  const activeCategory = category && categories.includes(category) ? category : null
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = prompts?.filter((prompt) => {
    const text = [prompt.title, prompt.description, prompt.category, ...prompt.tags, prompt.content].join(" ").toLowerCase()
    return (!activeCategory || prompt.category === activeCategory) && words.every((word) => text.includes(word))
  })
  const newButton = (
    <Button onPress={() => setOpen("new")}>
      <Plus /> New prompt
    </Button>
  )

  return (
    <Screen>
      <ScreenHeader title="Prompt library" description="Prompts worth keeping, with every version you have saved." actions={newButton} />
      <ErrorMessage>{error}</ErrorMessage>
      {!prompts && !error && <p role="status" className="mt-10 text-center text-muted-foreground">Loading prompts…</p>}
      {prompts?.length === 0 && (
        <EmptyState title="No saved prompts yet" action={newButton}>
          Write one here, or save a prompt you like from the playground. Use {"{{name}}"} for the parts that change each time.
        </EmptyState>
      )}
      {prompts && prompts.length > 0 && (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="relative w-full sm:w-72">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search names, tags and text" aria-label="Search prompts" className="pl-9" />
            </div>
            {categories.length > 1 && (
              <div role="group" aria-label="Category" className="flex flex-wrap gap-1">
                {[null, ...categories].map((item) => (
                  <button
                    key={item ?? ""}
                    onClick={() => setCategory(item)}
                    aria-pressed={item === activeCategory}
                    className={`h-8 rounded-full px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      item === activeCategory ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    {item ?? "All"}
                  </button>
                ))}
              </div>
            )}
          </div>
          <ul className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shown?.map((prompt) => (
              <li key={prompt.id} className="relative flex min-h-56 flex-col rounded-xl border bg-card p-5 transition-colors focus-within:border-ring hover:border-ring">
                <button onClick={() => void openPrompt(prompt.id)} className="truncate text-left font-semibold outline-none after:absolute after:inset-0 after:rounded-xl">
                  {prompt.title}
                </button>
                <p className="mt-2 line-clamp-4 text-sm leading-6 break-words text-muted-foreground">
                  <PromptText text={prompt.content} />
                </p>
                <div className="mt-auto flex items-center justify-between gap-3 pt-4">
                  <p className="min-w-0 truncate text-[13px] text-muted-foreground">
                    {prompt.category}, {prompt.latest_version} {prompt.latest_version === 1 ? "version" : "versions"}
                  </p>
                  <Button variant="secondary" size="sm" className="relative z-10 shrink-0" onPress={() => onUsePrompt(prompt.content, prompt.system_prompt)} aria-label={`Use ${prompt.title} in the playground`}>
                    <Play /> Use
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {shown?.length === 0 && <p className="py-14 text-center text-sm text-muted-foreground">No prompts match that search.</p>}
        </>
      )}
    </Screen>
  )
}

function PromptEditor({
  initial,
  categories,
  onUsePrompt,
  onClose,
  onSaved,
  onDeleted,
}: {
  initial: Prompt | null
  categories: string[]
  onUsePrompt: UsePrompt
  onClose: () => void
  onSaved: (prompt: Prompt) => void
  onDeleted: (id: string) => void
}) {
  const [saved, setSaved] = useState(initial)
  const [draft, setDraft] = useState<Draft>(initial ? toDraft(initial) : blank)
  const [note, setNote] = useState("")
  const [viewing, setViewing] = useState<Revision | null>(null)
  const [dialog, setDialog] = useState<"delete" | "leave" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  const baseline = saved ? toDraft(saved) : blank
  const isDirty = (Object.keys(blank) as (keyof Draft)[]).some((key) => draft[key] !== baseline[key])
  const makesVersion = saved !== null && (draft.content !== saved.content || draft.system_prompt !== saved.system_prompt)
  const names = variablesIn(`${draft.system_prompt} ${draft.content}`)
  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }))

  async function store(path: string, method: string, body?: object) {
    setIsBusy(true)
    setError(null)
    try {
      const result = await requestJson<Prompt>(path, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body && JSON.stringify(body),
      })
      setSaved(result)
      setDraft(toDraft(result))
      setNote("")
      setViewing(null)
      onSaved(result)
    } catch (caught) {
      setError(errorText(caught))
    } finally {
      setIsBusy(false)
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = { ...draft, tags: splitTags(draft.tags) }
    void (saved
      ? store(`/api/prompts/${saved.id}`, "PUT", { ...body, change_note: note.trim() || "Edited" })
      : store("/api/prompts", "POST", { ...body, change_note: "First version" }))
  }

  return (
    <Screen>
      <form onSubmit={save}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <BackButton onPress={() => (isDirty ? setDialog("leave") : onClose())}>Prompt library</BackButton>
          <div className="flex items-center gap-2">
            {saved && (
              <Button type="button" variant="ghost" size="icon" className="text-muted-foreground" onPress={() => setDialog("delete")} aria-label="Delete prompt">
                <Trash2 />
              </Button>
            )}
            <Button type="button" variant="outline" isDisabled={!draft.content.trim()} onPress={() => onUsePrompt(draft.content, draft.system_prompt)}>
              <Play /> Use in playground
            </Button>
            <Button type="submit" isDisabled={isBusy || !isDirty}>
              {isBusy ? "Saving…" : saved && !isDirty ? "Saved" : makesVersion ? `Save version ${saved.latest_version + 1}` : "Save"}
            </Button>
          </div>
        </div>
        <ErrorMessage>{error}</ErrorMessage>

        <input
          required
          autoFocus={!saved}
          maxLength={120}
          aria-label="Name"
          placeholder="Name this prompt"
          value={draft.title}
          onChange={(event) => set({ title: event.target.value })}
          className="mt-5 w-full rounded-md bg-transparent text-[1.75rem] leading-tight font-semibold outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-4 focus-visible:ring-offset-background"
        />

        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1fr)_17rem]">
          <div>
            {viewing && saved ? (
              <VersionChanges
                revision={viewing}
                current={saved}
                isBusy={isBusy}
                isDirty={isDirty}
                onClose={() => setViewing(null)}
                onRestore={() => void store(`/api/prompts/${saved.id}/revisions/${viewing.version}/restore`, "POST")}
              />
            ) : (
              <div className="space-y-6">
                <label className="block text-sm font-medium">
                  Prompt
                  <Textarea
                    required
                    maxLength={50_000}
                    placeholder="Summarise this for {{audience}} in three sentences…"
                    value={draft.content}
                    onChange={(event) => set({ content: event.target.value })}
                    className="mt-2 min-h-64 resize-none px-4 py-3.5 leading-7 md:text-[0.9375rem]"
                  />
                </label>
                <label className="block text-sm font-medium">
                  System instruction
                  <Textarea
                    maxLength={20_000}
                    value={draft.system_prompt}
                    onChange={(event) => set({ system_prompt: event.target.value })}
                    className="mt-2 min-h-24 resize-none px-4 py-3.5"
                  />
                </label>
                {makesVersion && (
                  <label className="block text-sm font-medium">
                    What changed? <span className="font-normal text-muted-foreground">Optional</span>
                    <Input maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Shorter answers" className="mt-2" />
                  </label>
                )}
              </div>
            )}
          </div>

          <aside className="space-y-6" aria-label="Prompt details">
            <div className="space-y-4">
              <label className="block text-sm font-medium">
                Category
                <Input required maxLength={80} list="prompt-categories" value={draft.category} onChange={(event) => set({ category: event.target.value })} className="mt-2" />
              </label>
              <datalist id="prompt-categories">
                {categories.map((item) => <option key={item} value={item} />)}
              </datalist>
              <label className="block text-sm font-medium">
                Tags
                <Input value={draft.tags} onChange={(event) => set({ tags: event.target.value })} placeholder="email, support" className="mt-2" />
              </label>
              <label className="block text-sm font-medium">
                Notes
                <Textarea maxLength={500} value={draft.description} onChange={(event) => set({ description: event.target.value })} placeholder="When to use this prompt" className="mt-2 resize-none" />
              </label>
            </div>
            <div>
              <h2 className="text-sm font-medium">Blanks to fill in</h2>
              {names.length ? (
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {names.map((name) => <li key={name} className="rounded bg-accent px-2 py-0.5 font-mono text-[13px] text-accent-foreground">{name}</li>)}
                </ul>
              ) : (
                <p className="mt-1.5 text-[13px] text-muted-foreground">None. Write {"{{name}}"} where the text should change each time.</p>
              )}
            </div>
            {saved && (
              <div>
                <h2 className="text-sm font-medium">Versions</h2>
                <ol className="mt-2 -ml-3">
                  {saved.revisions.map((revision) => {
                    const isCurrent = revision.version === saved.latest_version
                    const isActive = viewing ? viewing.id === revision.id : isCurrent
                    return (
                      <li key={revision.id}>
                        <button
                          type="button"
                          aria-current={isActive || undefined}
                          onClick={() => setViewing(isCurrent ? null : revision)}
                          className={`w-full rounded-lg px-3 py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${isActive ? "bg-accent text-accent-foreground" : "hover:bg-muted"}`}
                        >
                          <span className="block truncate font-medium">{revision.change_note || `Version ${revision.version}`}</span>
                          <span className={`block text-[13px] ${isActive ? "" : "text-muted-foreground"}`}>
                            {isCurrent ? "Current" : `Version ${revision.version}`}, {formatDate(revision.created_at)}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ol>
              </div>
            )}
          </aside>
        </div>
      </form>

      {dialog === "leave" && (
        <ConfirmDialog title="Discard your changes?" action="Discard changes" onConfirm={onClose} onClose={() => setDialog(null)}>
          The edits to this prompt have not been saved.
        </ConfirmDialog>
      )}
      {dialog === "delete" && saved && (
        <ConfirmDialog
          title="Delete this prompt?"
          action="Delete prompt"
          onClose={() => setDialog(null)}
          onConfirm={async () => {
            await requestJson(`/api/prompts/${saved.id}`, { method: "DELETE" })
            onDeleted(saved.id)
            onClose()
          }}
        >
          “{saved.title}” and all of its versions will be removed. This cannot be undone.
        </ConfirmDialog>
      )}
    </Screen>
  )
}

function VersionChanges({
  revision,
  current,
  isBusy,
  isDirty,
  onClose,
  onRestore,
}: {
  revision: Revision
  current: Prompt
  isBusy: boolean
  isDirty: boolean
  onClose: () => void
  onRestore: () => void
}) {
  const parts = [
    ["Prompt", revision.content, current.content],
    ["System instruction", revision.system_prompt, current.system_prompt],
  ]
  return (
    <section aria-labelledby="version-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="version-title" className="font-semibold">Version {revision.version} compared with the current one</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {isDirty ? "Save or undo your edits before restoring." : "Restoring adds it as a new version, so nothing is lost."}
          </p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onPress={onClose}>Back to editing</Button>
          <Button type="button" variant="outline" isDisabled={isBusy || isDirty} onPress={onRestore}>
            <RotateCcw /> Restore
          </Button>
        </div>
      </div>
      {parts.map(([label, before, after]) => (
        <div key={label} className="mt-5">
          <h3 className="text-sm font-medium">{label}</h3>
          {before === after ? (
            <p className="mt-1.5 text-sm text-muted-foreground">The same in both versions.</p>
          ) : (
            <div className="mt-2 overflow-hidden rounded-lg border bg-card py-2 text-sm leading-6">
              {diffLines(before, after).map((line, index) => (
                <div
                  key={index}
                  className={`flex gap-3 px-4 ${line.kind === "added" ? "bg-success/10" : line.kind === "removed" ? "bg-destructive/10" : ""}`}
                >
                  <span aria-hidden className="w-2 shrink-0 text-muted-foreground select-none">
                    {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : ""}
                  </span>
                  <span className="min-w-0 break-words whitespace-pre-wrap">
                    {line.kind !== "same" && <span className="sr-only">{line.kind === "added" ? "Added: " : "Removed: "}</span>}
                    {line.text || "\u00a0"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </section>
  )
}
