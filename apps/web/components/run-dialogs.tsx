"use client"

import { type FormEvent, type ReactNode, useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Modal } from "@/components/ui/modal"
import { Textarea } from "@/components/ui/textarea"
import { errorText, requestJson } from "@/lib/api"

function DialogForm({
  title,
  action,
  onClose,
  onSubmit,
  children,
}: {
  title: string
  action: string
  onClose: () => void
  onSubmit: () => Promise<void>
  children: ReactNode
}) {
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setIsBusy(true)
    setError(null)
    try {
      await onSubmit()
      onClose()
    } catch (caught) {
      setError(errorText(caught))
      setIsBusy(false)
    }
  }

  return (
    <Modal label={title} onClose={onClose}>
      <form onSubmit={submit} className="p-6">
        <h2 className="text-lg font-semibold">{title}</h2>
        <div className="mt-4 space-y-4">{children}</div>
        {error && (
          <p role="alert" className="mt-3 text-sm text-destructive">
            {error}
          </p>
        )}
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="ghost" onPress={onClose}>
            Cancel
          </Button>
          <Button type="submit" isDisabled={isBusy}>
            {isBusy ? "Saving…" : action}
          </Button>
        </div>
      </form>
    </Modal>
  )
}

export function RenameDialog({ title, onClose, onRename }: { title: string; onClose: () => void; onRename: (title: string) => Promise<void> }) {
  const [value, setValue] = useState(title)
  return (
    <DialogForm title="Rename run" action="Rename" onClose={onClose} onSubmit={() => onRename(value)}>
      <label className="block text-sm font-medium">
        Name
        <Input autoFocus required maxLength={120} value={value} onChange={(event) => setValue(event.target.value)} className="mt-2" />
      </label>
    </DialogForm>
  )
}

export function SavePromptDialog({
  content,
  systemPrompt,
  onClose,
  onSaved,
}: {
  content: string
  systemPrompt: string
  onClose: () => void
  onSaved: (title: string) => void
}) {
  const [title, setTitle] = useState(content.trim().split("\n", 1)[0].slice(0, 60))
  const [category, setCategory] = useState("General")
  const [text, setText] = useState(content)

  async function save() {
    await requestJson("/api/prompts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, category, content: text, system_prompt: systemPrompt }),
    })
    onSaved(title)
  }

  return (
    <DialogForm title="Save to prompt library" action="Save prompt" onClose={onClose} onSubmit={save}>
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr]">
        <label className="block text-sm font-medium">
          Name
          <Input autoFocus required maxLength={120} value={title} onChange={(event) => setTitle(event.target.value)} className="mt-2" />
        </label>
        <label className="block text-sm font-medium">
          Category
          <Input required maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)} className="mt-2" />
        </label>
      </div>
      <label className="block text-sm font-medium">
        Prompt
        <Textarea required value={text} onChange={(event) => setText(event.target.value)} className="mt-2 max-h-60 min-h-32 resize-none" />
      </label>
      <p className="text-[13px] text-muted-foreground">
        The current system instruction is saved with it. Replace any part that changes with{" "}
        <code className="font-mono">{"{{name}}"}</code> to fill it in each time.
      </p>
    </DialogForm>
  )
}
