"use client"

import { useSyncExternalStore } from "react"
import { Moon, Sun } from "lucide-react"
import { useTheme } from "next-themes"

import { Button } from "@/components/ui/button"
import { Tooltip, TooltipTrigger } from "@/components/ui/tooltip"

const buttonClass = "text-sidebar-foreground hover:bg-sidebar-hover hover:text-white dark:hover:bg-sidebar-hover"

function subscribe() {
  return () => {}
}

export function ThemeToggle() {
  const { theme, setTheme, resolvedTheme } = useTheme()
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false
  )

  if (!mounted) {
    return (
      <Button variant="ghost" size="icon-sm" className={buttonClass} aria-label="Toggle theme" isDisabled>
        <Sun className="size-4" />
      </Button>
    )
  }

  const isDark = resolvedTheme === "dark"

  const toggleTheme = () => {
    setTheme(isDark ? "light" : "dark")
  }

  return (
    <TooltipTrigger>
      <Button
        variant="ghost"
        size="icon-sm"
        className={buttonClass}
        onPress={toggleTheme}
        aria-label={`Current theme: ${theme}. Click to switch to ${isDark ? "light" : "dark"} mode (Hotkey: D)`}
      >
        {isDark ? (
          <Sun className="size-4" />
        ) : (
          <Moon className="size-4" />
        )}
      </Button>
      <Tooltip>
        Switch to {isDark ? "light" : "dark"} mode (Press D)
      </Tooltip>
    </TooltipTrigger>
  )
}
