"use client"

import { useEffect } from "react"

import { MessagePage } from "@/components/message-page"
import { Button } from "@/components/ui/button"

export default function ErrorPage({ error, unstable_retry }: { error: Error & { digest?: string }; unstable_retry: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <MessagePage title="This screen stopped working">
      <p>Your saved runs and prompts are safe. Try again, and reload the page if it keeps happening.</p>
      <Button size="lg" className="mt-6 w-full" onPress={unstable_retry}>Try again</Button>
    </MessagePage>
  )
}
