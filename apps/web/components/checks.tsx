"use client"

import { Check, Plus, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"

export type Rule = { type: string; value: string | null }
export type DraftRule = { key: number; type: string; value: string }
export type RuleResult = { assertion_type: string; expected?: string | null; passed: boolean; detail: string }

const ruleTypes: Record<string, string> = {
  contains: "Contains",
  not_contains: "Does not contain",
  equals: "Is exactly",
  json_valid: "Is valid JSON",
  max_length: "Is at most",
}

let nextKey = 0
export function draftRule(rule: Rule = { type: "contains", value: "" }): DraftRule {
  return { key: nextKey++, type: rule.type, value: rule.value ?? "" }
}

export function toRules(rules: DraftRule[]): Rule[] {
  return rules.map(({ type, value }) => ({ type, value: type === "json_valid" ? null : value }))
}

export function describeRule(type: string, value?: string | null) {
  const label = ruleTypes[type] ?? type
  if (type === "json_valid") return label
  return type === "max_length" ? `${label} ${value} characters` : `${label} “${value}”`
}

/** The rules a reply must meet. Every one has to hold. */
export function RuleEditor({ rules, onChange }: { rules: DraftRule[]; onChange: (rules: DraftRule[]) => void }) {
  function update(key: number, change: Partial<DraftRule>) {
    onChange(rules.map((rule) => (rule.key === key ? { ...rule, ...change } : rule)))
  }

  return (
    <fieldset>
      <legend className="text-sm font-medium">The reply passes when it</legend>
      <div className="mt-2 space-y-2">
        {rules.map((rule) => (
          <div key={rule.key} className="flex items-center gap-2">
            <select
              aria-label="Rule"
              value={rule.type}
              onChange={(event) => update(rule.key, { type: event.target.value, value: "" })}
              className={`field-select ${rule.type === "json_valid" ? "" : "max-w-44"}`}
            >
              {Object.entries(ruleTypes).map(([type, label]) => (
                <option key={type} value={type}>
                  {label.charAt(0).toLowerCase() + label.slice(1)}
                </option>
              ))}
            </select>
            {rule.type === "max_length" ? (
              <>
                <Input
                  type="number"
                  min={1}
                  required
                  aria-label="Number of characters"
                  value={rule.value}
                  onChange={(event) => update(rule.key, { value: event.target.value })}
                />
                <span className="text-sm text-muted-foreground">characters</span>
              </>
            ) : (
              rule.type !== "json_valid" && (
                <Input
                  required
                  maxLength={5000}
                  aria-label="Expected text"
                  placeholder="Text to look for"
                  value={rule.value}
                  onChange={(event) => update(rule.key, { value: event.target.value })}
                />
              )
            )}
            {rules.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="shrink-0 text-muted-foreground"
                onPress={() => onChange(rules.filter((item) => item.key !== rule.key))}
                aria-label="Remove rule"
              >
                <X />
              </Button>
            )}
          </div>
        ))}
      </div>
      {rules.length < 20 && (
        <Button type="button" variant="ghost" size="sm" className="mt-1.5 -ml-3" onPress={() => onChange([...rules, draftRule()])}>
          <Plus /> Add a rule
        </Button>
      )}
    </fieldset>
  )
}

export function PassIcon({ passed, className = "" }: { passed: boolean; className?: string }) {
  const Icon = passed ? Check : X
  return (
    <span
      className={`inline-flex size-6 shrink-0 items-center justify-center rounded-full ${
        passed ? "bg-success/12 text-success" : "bg-destructive/12 text-destructive"
      } ${className}`}
    >
      <Icon className="size-3.5" strokeWidth={2.5} aria-hidden />
      <span className="sr-only">{passed ? "Passed" : "Failed"}</span>
    </span>
  )
}

export function RuleResults({ results }: { results: RuleResult[] }) {
  return (
    <ul className="space-y-2">
      {results.map((result, index) => (
        <li key={index} className="flex gap-2.5 text-sm">
          <PassIcon passed={result.passed} className="size-5" />
          <span className="min-w-0 break-words">
            {describeRule(result.assertion_type, result.expected)}
            {!result.passed && <span className="block text-[13px] text-muted-foreground">{result.detail}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}
