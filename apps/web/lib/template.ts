const BLANK = /\{\{\s*([a-zA-Z0-9_-]+)\s*\}\}/g

/** The names written as {{name}}, in order, each once. */
export function blanksIn(...texts: string[]) {
  return [...new Set(texts.flatMap((text) => Array.from(text.matchAll(BLANK), (match) => match[1])))]
}

/** Blanks without a value stay as written. */
export function fillBlanks(text: string, values: Record<string, string>) {
  return text.replace(BLANK, (blank, name: string) => values[name]?.trim() || blank)
}
