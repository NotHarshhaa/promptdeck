"use client"

import type { LucideIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"

export function IconAction({
  icon: Icon,
  label,
  onPress,
  isActive,
  size = "icon-xs",
  className = "",
}: {
  icon: LucideIcon
  label: string
  onPress: () => void
  /** Set only for a button that turns something on and off. */
  isActive?: boolean
  size?: "icon-xs" | "icon-sm"
  className?: string
}) {
  return (
    <TooltipTrigger>
      <Button
        type="button"
        variant="ghost"
        size={size}
        onPress={onPress}
        aria-label={label}
        aria-pressed={isActive}
        className={`${isActive ? "text-primary [&_svg]:fill-current" : "text-muted-foreground"} ${className}`}
      >
        <Icon />
      </Button>
      <Tooltip>{label}</Tooltip>
    </TooltipTrigger>
  )
}
