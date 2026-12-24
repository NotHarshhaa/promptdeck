"use client"

import { useState } from "react"
import { Check, Copy, ShieldCheck } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Textarea } from "@/components/ui/textarea"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"
import { errorText, requestJson } from "@/lib/api"

type SafetyFinding = {
  category: "secret" | "pii"
  kind: string
  severity: "medium" | "high" | "critical"
  start: number
  end: number
  masked_match: string
}
type SafetyScan = {
  safe: boolean
  risk_level: "none" | "medium" | "high" | "critical"
  findings: SafetyFinding[]
  redacted_content: string
}

export function SafetyChecks({ onUsePrompt }: { onUsePrompt: (content: string) => void }) {
  const [notice, setNotice] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [copiedRedacted, setCopiedRedacted] = useState(false)
  const [scanContent, setScanContent] = useState("")
  const [scan, setScan] = useState<SafetyScan | null>(null)

  async function runSafetyScan() {
    setIsLoading(true)
    setNotice(null)
    try {
      setScan(
        await requestJson<SafetyScan>("/api/safety/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content: scanContent }),
        })
      )
    } catch (error) {
      setNotice(errorText(error))
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:py-9">
      <div className="mx-auto max-w-6xl pb-10">
        <div className="flex items-center gap-2">
          <h1 className="text-[1.75rem] leading-tight font-semibold">Safety checks</h1>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">
          Check a prompt for keys, passwords and personal details before you send it. Nothing you scan is stored or sent to a provider.
        </p>
        {notice && <div className="mt-5 rounded-lg bg-accent px-4 py-3 text-sm text-accent-foreground">{notice}</div>}
        <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2">
          <Card className="border">
            <CardHeader className="border-b">
              <CardTitle>Prompt to check</CardTitle>
              <CardDescription>
                Patterns cover common API keys, private key headers, credential assignments, email addresses, and
                phone numbers.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Textarea
                value={scanContent}
                onChange={(event) => {
                  setScanContent(event.target.value)
                  setScan(null)
                }}
                placeholder="Paste draft prompt text to scan locally…"
                className="h-72 resize-y font-mono text-sm"
              />
              <Button onPress={() => void runSafetyScan()} isDisabled={isLoading || !scanContent.trim()}>
                <ShieldCheck /> {isLoading ? "Scanning…" : "Scan content"}
              </Button>
            </CardContent>
          </Card>
          <div className="space-y-4">
            {scan ? (
              <>
                <Card className={`border ${scan.safe ? "border-success/40" : "border-destructive/50"}`}>
                  <CardHeader className="border-b">
                    <div className="flex items-center justify-between gap-3">
                      <CardTitle>
                        {scan.safe
                          ? "No likely sensitive content"
                          : `${scan.findings.length} finding${scan.findings.length === 1 ? "" : "s"}`}
                      </CardTitle>
                      <Badge
                        variant={
                          scan.safe
                            ? "secondary"
                            : scan.risk_level === "critical"
                              ? "destructive"
                              : "outline"
                        }
                      >
                        {scan.risk_level} risk
                      </Badge>
                    </div>
                    <CardDescription>
                      {scan.safe
                        ? "The local pattern scan found no credential or PII matches."
                        : "Review the redacted preview before sending this content externally."}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {scan.findings.map((finding, index) => (
                      <div
                        key={`${finding.kind}-${index}`}
                        className={`flex items-center justify-between rounded-md bg-muted px-3 py-2 text-sm ${
                          finding.severity === "critical"
                            ? "font-medium" : ""
                        }`}
                      >
                        <span>
                          <strong>{finding.kind}</strong> · {finding.category}
                        </span>
                        <Badge
                          variant={finding.severity === "critical" ? "destructive" : "outline"}
                          className="text-[13px]"
                        >
                          {finding.severity}
                        </Badge>
                      </div>
                    ))}
                  </CardContent>
                </Card>
                <Card className="border">
                  <CardHeader className="border-b">
                    <div className="flex items-center justify-between gap-2">
                      <CardTitle>Redacted preview</CardTitle>
                      <div className="flex items-center gap-1.5">
                        <TooltipTrigger>
                          <Button
                            onPress={async () => {
                              await navigator.clipboard.writeText(scan.redacted_content)
                              setCopiedRedacted(true)
                              window.setTimeout(() => setCopiedRedacted(false), 1400)
                            }}
                            variant="outline"
                            size="icon-xs"
                            aria-label="Copy redacted preview"
                          >
                            {copiedRedacted ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
                          </Button>
                          <Tooltip>{copiedRedacted ? "Copied" : "Copy redacted content"}</Tooltip>
                        </TooltipTrigger>
                        <Button onPress={() => onUsePrompt(scan.redacted_content)} size="sm" variant="outline">
                          Use in playground
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="">
                    <pre className="max-h-80 overflow-auto whitespace-pre-wrap font-mono text-sm leading-6">
                      {scan.redacted_content}
                    </pre>
                  </CardContent>
                </Card>
              </>
            ) : (
              <Card className="border">
                <CardContent className="py-16 text-center text-sm text-muted-foreground">
                  Results and a redacted copy will appear here. Pattern checks can miss things, so review sensitive prompts yourself.
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
