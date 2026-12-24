"use client"

import { type ReactNode, useEffect, useRef } from "react"

import { cn } from "@/lib/utils"

/** A native dialog: it traps focus, closes on Escape and returns focus when it closes. Mount it to open it. */
export function Modal({
  label,
  onClose,
  className,
  children,
}: {
  label: string
  onClose: () => void
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    return () => dialog?.close()
  }, [])

  return (
    <dialog
      ref={ref}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      className={cn(
        "m-auto w-[min(30rem,calc(100vw-2rem))] rounded-2xl border bg-popover p-0 text-popover-foreground shadow-2xl backdrop:bg-black/50",
        className,
      )}
    >
      {children}
    </dialog>
  )
}
