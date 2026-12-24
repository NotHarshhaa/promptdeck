"use client"

import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react"

import { PromptDeckLogo } from "@/components/promptdeck-logo"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { type Access, ACCESS_CHANGED, errorText, getSession, signIn, signOut } from "@/lib/api"

function Card({ children }: { children: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-sidebar px-4 py-10">
      <div className="relative w-full max-w-sm">
        <span className="absolute inset-x-8 -top-6 h-20 rounded-2xl bg-[#db2777]/60" aria-hidden />
        <span className="absolute inset-x-4 -top-3 h-20 rounded-2xl bg-[#a21caf]" aria-hidden />
        <div className="relative rounded-2xl bg-card p-7">
          <PromptDeckLogo className="size-11" gradientId="logo-sign-in" />
          {children}
        </div>
      </div>
    </main>
  )
}

function SignInForm({ onSignedIn }: { onSignedIn: () => void }) {
  const [password, setPassword] = useState("")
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
      <h1 className="mt-5 text-2xl font-semibold">Sign in to PromptDeck</h1>
      <label htmlFor="password" className="mt-5 block text-sm font-medium">
        Password
      </label>
      <Input
        id="password"
        type="password"
        autoComplete="current-password"
        autoFocus
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? "password-error" : undefined}
        className="mt-2 h-10"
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
      <main className="grid min-h-dvh place-items-center bg-sidebar" role="status" aria-label="Loading PromptDeck">
        <PromptDeckLogo className="size-14 animate-pulse" gradientId="logo-loading" />
      </main>
    )
  }
  if (access === "locked") {
    return (
      <Card>
        <h1 className="mt-5 text-2xl font-semibold">Set a password first</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{detail}</p>
        <Button size="lg" className="mt-5 w-full" onPress={() => void check()}>
          Check again
        </Button>
      </Card>
    )
  }
  if (access === "sign_in") {
    return (
      <Card>
        <SignInForm onSignedIn={() => setAccess("signed_in")} />
      </Card>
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
