"use client"

import type { ReactNode } from "react"

import { Modal } from "@/components/ui/modal"

/** A full-height panel on one side, for small screens. */
export function Drawer({ label, side, onClose, children }: { label: string; side: "left" | "right"; onClose: () => void; children: ReactNode }) {
  return (
    <Modal
      label={label}
      onClose={onClose}
      className={`my-0 h-dvh max-h-none w-[min(20rem,88vw)] max-w-none overflow-hidden rounded-none border-0 bg-background text-foreground ${side === "left" ? "mr-auto ml-0" : "mr-0 ml-auto"}`}
    >
      {children}
    </Modal>
  )
}
