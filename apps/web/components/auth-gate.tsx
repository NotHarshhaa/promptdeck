"use client"

import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react"

import { MessagePage } from "@/components/message-page"
import { PromptDeckLogo } from "@/components/promptdeck-logo"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { type Access, ACCESS_CHANGED, errorText, getSession, signIn, signOut } from "@/lib/api"

function SignInForm({ onSignedIn }: { onSignedIn: () => void }) {
  const [password, setPassword] = useState("")
  const [isShown, setIsShown] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!password || isBusy) return
    setIsBusy(true)
    setError(null)
    try {
      await signIn(password)
      onSignedIn()
    } catch (caught) {
      setError(caught instanceof TypeError ? "Could not reach the API. Check that it is running." : errorText(caught))
      setIsBusy(false)
    }
  }

  return (
    <form onSubmit={submit}>
      <p>Enter the password for this workspace.</p>
      <div className="mt-7 flex items-center justify-between text-sm">
        <label htmlFor="password" className="font-medium text-foreground">
          Password
        </label>
        <button type="button" onClick={() => setIsShown(!isShown)} aria-pressed={isShown} className="rounded text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {isShown ? "Hide" : "Show"}
        </button>
      </div>
      <Input
        id="password"
        type={isShown ? "text" : "password"}
        autoComplete="current-password"
        autoFocus
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "password-error" : undefined}
        className="mt-2 h-11 text-foreground"
      />
      {error && (
        <p id="password-error" role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <Button type="submit" size="lg" className="mt-5 w-full" isDisabled={!password || isBusy}>
        {isBusy ? "Signing in…" : "Sign in"}
      </Button>
    </form>
  )
}

/** Shows the workspace only when the API would answer it. `onSignOut` is absent when no password is set. */
export function AuthGate({ children }: { children: (onSignOut?: () => void) => ReactNode }) {
  const [access, setAccess] = useState<Access | null>(null)
  const [detail, setDetail] = useState<string | null>(null)

  const check = useCallback(async () => {
    try {
      const session = await getSession()
      setAccess(session.access)
      setDetail(session.detail)
    } catch {
      // Unreachable: a workspace that is already open stays, and it explains how to retry.
      setAccess((current) => current ?? "open")
    }
  }, [])

  useEffect(() => {
    const initial = window.setTimeout(() => void check(), 0)
    const recheck = () => void check()
    window.addEventListener(ACCESS_CHANGED, recheck)
    return () => {
      window.clearTimeout(initial)
      window.removeEventListener(ACCESS_CHANGED, recheck)
    }
  }, [check])

  if (access === null) {
    return (
      <main className="grid min-h-dvh place-items-center bg-[#2b0a3a]" role="status" aria-label="Loading PromptDeck">
        <PromptDeckLogo className="size-14 animate-pulse" gradientId="logo-loading" />
      </main>
    )
  }
  if (access === "locked") {
    return (
      <MessagePage title="Set a password first">
        <p>{detail}</p>
        <Button size="lg" className="mt-6 w-full" onPress={() => void check()}>
          Check again
        </Button>
      </MessagePage>
    )
  }
  if (access === "sign_in") {
    return (
      <MessagePage title="Sign in">
        <SignInForm onSignedIn={() => setAccess("signed_in")} />
      </MessagePage>
    )
  }
  return children(
    access === "signed_in"
      ? () => {
          signOut()
          setAccess("sign_in")
        }
      : undefined,
  )
}
