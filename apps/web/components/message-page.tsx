import type { ReactNode } from "react"

import { PromptDeckLogo } from "@/components/promptdeck-logo"

/** Full-screen pages outside the workspace: sign-in, errors and missing pages. */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
      <div className="relative flex flex-col justify-between overflow-hidden bg-[#2b0a3a] px-6 py-7 text-white sm:px-10 lg:p-14">
        <p className="flex items-center gap-3 text-xl font-semibold tracking-tight">
          <PromptDeckLogo className="size-10" gradientId="logo-message" /> PromptDeck
        </p>
        <p className="mt-10 max-w-lg text-[2rem] leading-[1.08] font-semibold tracking-tight max-lg:hidden xl:text-[3.25rem]">
          Write a prompt once. Test it on every model you use.
        </p>
        <div className="relative mt-16 h-44 max-lg:hidden" aria-hidden>
          <span className="absolute inset-x-12 top-0 h-60 rounded-t-3xl bg-[#db2777]/60" />
          <span className="absolute inset-x-6 top-6 h-60 rounded-t-3xl bg-[#a21caf]" />
          <span className="absolute inset-x-0 top-12 h-60 rounded-t-3xl bg-[#4a1159] p-8 font-mono text-4xl text-[#f0a6f4]">&gt;_</span>
        </div>
      </div>
      <div className="flex justify-center px-6 py-12 lg:items-center lg:px-14">
        <div className="w-full max-w-sm">
          <h1 className="text-[1.75rem] leading-tight font-semibold">{title}</h1>
          <div className="mt-3 text-muted-foreground">{children}</div>
        </div>
      </div>
    </main>
  )
}
