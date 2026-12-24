"use client"

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react"
import { Check, type LucideIcon, Search } from "lucide-react"

import { Modal } from "@/components/ui/modal"

export type SearchItem = {
  id: string
  group: string
  label: string
  detail?: string
  icon?: LucideIcon
  isCurrent?: boolean
  run: () => void
}

/** A list to search and choose from with the keyboard. The caller filters `items` by `query`. */
export function SearchDialog({
  label,
  placeholder,
  items,
  query,
  onQueryChange,
  empty,
  footer,
  onClose,
}: {
  label: string
  placeholder: string
  items: SearchItem[]
  query: string
  onQueryChange: (query: string) => void
  empty: string
  footer?: ReactNode
  onClose: () => void
}) {
  const [active, setActive] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)
  const index = Math.min(active, items.length - 1)

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" })
  }, [index])

  function choose(item: SearchItem | undefined) {
    if (!item) return
    onClose()
    item.run()
  }

  function handleKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Enter") {
      event.preventDefault()
      choose(items[index])
    }
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && items.length) {
      event.preventDefault()
      setActive((index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length)
    }
  }

  return (
    <Modal label={label} onClose={onClose} className="mt-[12vh] w-[min(38rem,calc(100vw-2rem))] overflow-hidden">
      <div className="flex items-center gap-3 border-b px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="search-results"
          aria-activedescendant={items[index]?.id}
          aria-label={label}
          value={query}
          onChange={(event) => {
            onQueryChange(event.target.value)
            setActive(0)
          }}
          onKeyDown={handleKey}
          placeholder={placeholder}
          className="h-13 min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
        />
      </div>
      <div ref={listRef} id="search-results" role="listbox" aria-label="Results" className="max-h-[min(24rem,55vh)] overflow-y-auto p-2 text-left">
        {items.map((item, position) => (
          <div key={item.id} role="presentation">
            {items[position - 1]?.group !== item.group && <p className="px-3 pt-3 pb-1.5 text-[13px] text-muted-foreground">{item.group}</p>}
            <div
              id={item.id}
              role="option"
              aria-selected={position === index}
              onMouseMove={() => setActive(position)}
              onClick={() => choose(item)}
              className={`flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-3 py-1.5 text-sm ${position === index ? "bg-accent text-accent-foreground" : ""}`}
            >
              {item.icon && <item.icon className="size-4 shrink-0 text-muted-foreground" />}
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.detail && <span className="shrink-0 text-[13px] text-muted-foreground">{item.detail}</span>}
              {item.isCurrent && <Check className="size-4 shrink-0 text-primary" aria-label="Current" />}
            </div>
          </div>
        ))}
        {!items.length && <p className="px-3 py-8 text-center text-sm text-muted-foreground">{empty}</p>}
      </div>
      {footer && <div className="border-t px-4 py-2.5 text-[13px]">{footer}</div>}
    </Modal>
  )
}
