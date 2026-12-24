"use client"

import { type ReactNode, useState } from "react"
import { ArrowLeft } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Modal } from "@/components/ui/modal"
import { errorText } from "@/lib/api"

export function Screen({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:py-9">
      <div className="mx-auto max-w-6xl pb-10">{children}</div>
    </div>
  )
}

export function ScreenHeader({ title, description, actions }: { title: string; description: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[1.75rem] leading-tight font-semibold">{title}</h1>
        <p className="mt-1.5 text-muted-foreground">{description}</p>
      </div>
      {actions}
    </div>
  )
}

export function BackButton({ children, onPress }: { children: ReactNode; onPress: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="-ml-3 text-muted-foreground" onPress={onPress}>
      <ArrowLeft /> {children}
    </Button>
  )
}

export function ErrorMessage({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="mt-5 rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
      {children}
    </p>
  )
}

export function EmptyState({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mt-8 rounded-xl border border-dashed px-6 py-14 text-center">
      <h2 className="font-semibold">{title}</h2>
      <p className="mx-auto mt-1.5 max-w-md text-sm text-muted-foreground">{children}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}

export function ConfirmDialog({
  title,
  children,
  action,
  onConfirm,
  onClose,
}: {
  title: string
  children: ReactNode
  action: string
  onConfirm: () => void | Promise<void>
  onClose: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const [isBusy, setIsBusy] = useState(false)

  async function confirm() {
    setIsBusy(true)
    try {
      await onConfirm()
      onClose()
    } catch (caught) {
      setError(errorText(caught))
      setIsBusy(false)
    }
  }

  return (
    <Modal label={title} onClose={onClose}>
      <div className="p-6">
        <h2 className="text-lg font-semibold">{title}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{children}</p>
        <ErrorMessage>{error}</ErrorMessage>
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="ghost" onPress={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" isDisabled={isBusy} onPress={() => void confirm()}>
            {action}
          </Button>
        </div>
      </div>
    </Modal>
  )
}
