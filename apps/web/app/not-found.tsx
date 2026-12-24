import Link from "next/link"

import { MessagePage } from "@/components/message-page"

export default function NotFound() {
  return (
    <MessagePage title="There is no page here">
      <p>The address may be mistyped or out of date.</p>
      <Link href="/" className="mt-6 inline-flex h-10 w-full items-center justify-center rounded-lg bg-primary text-sm font-medium text-primary-foreground hover:bg-primary/88">
        Open PromptDeck
      </Link>
    </MessagePage>
  )
}
