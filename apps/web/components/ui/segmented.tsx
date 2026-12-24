"use client"

/** A small set of choices where one is always on. */
export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  render,
  className = "",
}: {
  label: string
  options: readonly T[]
  value: T
  onChange: (value: T) => void
  render?: (value: T) => string
  className?: string
}) {
  return (
    <div role="group" aria-label={label} className={`flex rounded-lg bg-secondary p-0.5 ${className}`}>
      {options.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => onChange(option)}
          aria-pressed={option === value}
          className={`h-8 flex-1 rounded-md px-3 text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring ${
            option === value ? "bg-card font-medium shadow-sm" : "text-muted-foreground hover:text-foreground"
          }`}
        >
          {render ? render(option) : option}
        </button>
      ))}
    </div>
  )
}
