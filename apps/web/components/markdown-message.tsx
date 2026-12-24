"use client"

import { type ComponentProps, memo, useRef, useState } from "react"
import { Check, Copy } from "lucide-react"
import Markdown from "react-markdown"
import rehypeHighlight from "rehype-highlight"
import remarkGfm from "remark-gfm"

import { Button } from "@/components/ui/button"

function CodeBlock({ children }: ComponentProps<"pre">) {
  const codeRef = useRef<HTMLPreElement>(null)
  const [copied, setCopied] = useState(false)

  async function copyCode() {
    try {
      await navigator.clipboard.writeText(codeRef.current?.innerText.trimEnd() ?? "")
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard access was refused; the code can still be selected by hand.
    }
  }

  return (
    <div className="group/code relative">
      <pre ref={codeRef} className="overflow-x-auto rounded-lg bg-muted p-4 pr-12 font-mono text-[13px] leading-6">
        {children}
      </pre>
      <Button
        variant="ghost"
        size="icon-xs"
        className="absolute top-2.5 right-2.5 bg-muted"
        onPress={() => void copyCode()}
        aria-label={copied ? "Copied" : "Copy code"}
      >
        {copied ? <Check className="text-success" /> : <Copy />}
      </Button>
    </div>
  )
}

/** Raw HTML in a reply is shown as text, because replies are untrusted. */
export const MarkdownMessage = memo(function MarkdownMessage({ content }: { content: string }) {
  return (
    <div className="prose-reply">
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeHighlight]}
        components={{
          pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full border-collapse">{children}</table>
            </div>
          ),
          a: ({ children, href }) => (
            <a href={href} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          ),
          // Loading a remote image would send a request to an address the model chose.
          img: ({ alt, src }) => (
            <a href={typeof src === "string" ? src : undefined} target="_blank" rel="noopener noreferrer">
              {alt || "Image link"}
            </a>
          ),
        }}
      >
        {content}
      </Markdown>
    </div>
  )
})
