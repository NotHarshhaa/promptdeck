"use client"

import { useEffect, useState } from "react"
import { Check, Copy, Download, Search } from "lucide-react"

import { EmptyState, ErrorMessage, Screen, ScreenHeader } from "@/components/screen"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { errorText, exportRun, type ExportFormat, saveFile } from "@/lib/api"
import { formatDate } from "@/lib/format"
import type { Conversation } from "@/lib/workspace"

const formats: { id: ExportFormat; label: string; hint: string }[] = [
  { id: "markdown", label: "Markdown", hint: "For notes and documents" },
  { id: "html", label: "Web page", hint: "For reading. Messages only" },
  { id: "csv", label: "CSV", hint: "For spreadsheets" },
  { id: "json", label: "JSON", hint: "For your own code" },
]
const PREVIEW_LIMIT = 20_000

type Preview = { key: string; text: string; file: { blob: Blob; name: string } | null; error: string | null }

function fileSize(bytes: number) {
  return bytes < 1024 ? `${bytes} bytes` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function ExportsView({ conversations }: { conversations: Pick<Conversation, "id" | "title" | "updated_at">[] }) {
  const [chosenId, setChosenId] = useState<string | null>(null)
  const [format, setFormat] = useState<ExportFormat>("markdown")
  const [search, setSearch] = useState("")
  const [preview, setPreview] = useState<Preview | null>(null)
  const [isCopied, setIsCopied] = useState(false)

  const run = conversations.find((item) => item.id === chosenId) ?? conversations[0]
  const runId = run?.id
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const shown = conversations.filter((item) => words.every((word) => item.title.toLowerCase().includes(word)))
  // Includes the last change, so a run that has moved on is read again.
  const key = `${runId}/${format}/${run?.updated_at}`

  useEffect(() => {
    if (!runId) return
    let cancelled = false
    exportRun(runId, format)
      .then(async (file) => ({ key, file, text: await file.blob.text(), error: null }))
      .catch((caught) => ({ key, file: null, text: "", error: errorText(caught) }))
      .then((result) => !cancelled && setPreview(result))
    return () => {
      cancelled = true
    }
  }, [runId, format, key])

  // Until the new file arrives, the old one must not be offered as if it were the new one.
  const ready = preview?.key === key ? preview : null
  const file = ready?.file

  async function copy() {
    if (!ready) return
    try {
      await navigator.clipboard.writeText(ready.text)
      setIsCopied(true)
      window.setTimeout(() => setIsCopied(false), 1400)
    } catch {
      // Downloading still works when the browser blocks copying.
    }
  }

  return (
    <Screen>
      <ScreenHeader title="Exports" description="Take a run with you as a file. What you see is exactly what you download." />
      {!run ? (
        <EmptyState title="Nothing to export yet">Send a prompt in the playground. Every run is saved, and you can download it here.</EmptyState>
      ) : (
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
          <div>
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search runs" aria-label="Search runs" className="pl-9" />
            </div>
            <ul aria-label="Runs" className="mt-3 max-h-60 overflow-y-auto lg:max-h-[36rem]">
              {shown.map((item) => (
                <li key={item.id}>
                  <button
                    onClick={() => setChosenId(item.id)}
                    aria-pressed={item.id === run.id}
                    className={`w-full rounded-lg px-3 py-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${
                      item.id === run.id ? "bg-accent text-accent-foreground" : "hover:bg-muted"
                    }`}
                  >
                    <span className="block truncate font-medium">{item.title}</span>
                    <span className={`block text-[13px] ${item.id === run.id ? "" : "text-muted-foreground"}`}>{formatDate(item.updated_at)}</span>
                  </button>
                </li>
              ))}
              {!shown.length && <li className="px-3 py-6 text-sm text-muted-foreground">No runs match that search.</li>}
            </ul>
          </div>

          <div>
            <fieldset>
              <legend className="sr-only">File type</legend>
              <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
                {formats.map((item) => (
                  <label
                    key={item.id}
                    className="cursor-pointer rounded-lg border bg-card px-3.5 py-2.5 transition-colors hover:border-ring has-checked:border-primary has-checked:bg-accent has-checked:text-accent-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring"
                  >
                    <input type="radio" name="export-format" value={item.id} checked={format === item.id} onChange={() => setFormat(item.id)} className="sr-only" />
                    <span className="block text-sm font-medium">{item.label}</span>
                    <span className="block text-[13px] opacity-80">{item.hint}</span>
                  </label>
                ))}
              </div>
            </fieldset>

            <section aria-label="Preview" className="mt-4 overflow-hidden rounded-xl border bg-card">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate font-mono text-[13px]">{file?.name ?? run.title}</p>
                  <p role="status" className="text-[13px] text-muted-foreground">
                    {file ? fileSize(file.blob.size) : ready?.error ? "Not available" : "Preparing…"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button variant="outline" isDisabled={!file} onPress={() => void copy()}>
                    {isCopied ? <Check /> : <Copy />} {isCopied ? "Copied" : "Copy"}
                  </Button>
                  <Button isDisabled={!file} onPress={() => file && saveFile(file)}>
                    <Download /> Download
                  </Button>
                </div>
              </div>
              {ready?.error && <div className="px-5 pb-5"><ErrorMessage>{ready.error}</ErrorMessage></div>}
              {file && format === "html" && (
                // An empty sandbox: the page cannot run scripts or reach this site.
                <iframe title="Web page preview" sandbox="" srcDoc={ready.text} className="h-[30rem] w-full bg-white" />
              )}
              {file && format !== "html" && (
                <pre tabIndex={0} className={`h-[30rem] overflow-auto px-5 py-4 font-mono text-[13px] leading-6 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${format === "markdown" ? "break-words whitespace-pre-wrap" : ""}`}>
                  {ready.text.slice(0, PREVIEW_LIMIT)}
                  {ready.text.length > PREVIEW_LIMIT && "\n\n… The preview stops here. The file has the rest."}
                </pre>
              )}
              {!ready && <div className="h-[30rem]" />}
            </section>
          </div>
        </div>
      )}
    </Screen>
  )
}
