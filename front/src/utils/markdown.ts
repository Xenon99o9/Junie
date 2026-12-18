export type InlineToken =
  | { type: "text"; value: string }
  | { type: "bold"; children: InlineToken[] }
  | { type: "italic"; children: InlineToken[] }
  | { type: "code"; value: string }
  | { type: "link"; label: string; href: string }

export type MarkdownBlock =
  | { type: "heading"; level: 1 | 2 | 3; lineIndex: number; tokens: InlineToken[] }
  | { type: "checklist"; checked: boolean; lineIndex: number; tokens: InlineToken[] }
  | { type: "bullet"; lineIndex: number; tokens: InlineToken[] }
  | { type: "paragraph"; lineIndex: number; tokens: InlineToken[] }
  | { type: "blank"; lineIndex: number }

export interface ChecklistProgress {
  done: number
  total: number
}

const CHECKLIST_LINE_RE = /^\s*[-*]\s+\[([ xX])\](?:\s+(.*))?$/
const CHECKLIST_TOGGLE_RE = /^(\s*[-*]\s+\[)([ xX])(\](?:\s.*)?\r?)$/
const HEADING_LINE_RE = /^\s*(#{1,3})\s+(.+)$/
const BULLET_LINE_RE = /^\s*[-*]\s+(.+)$/
const BARE_URL_RE = /^https?:\/\/[^\s<>"]+$/i

const MAX_INLINE_DEPTH = 3

function hasControlOrWhitespace(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f || /\s/.test(value[i])) {
      return true
    }
  }
  return false
}

/**
 * Strictly validates that a URL uses an allowed http: or https: protocol.
 * Rejects javascript:, data:, vbscript:, file:, relative paths, etc.
 */
export function sanitizeSafeUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (hasControlOrWhitespace(trimmed)) return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return null
    }
    return parsed.href
  } catch {
    return null
  }
}

function pushTextToken(tokens: InlineToken[], value: string) {
  if (!value) return
  const prev = tokens[tokens.length - 1]
  if (prev && prev.type === "text") {
    prev.value += value
  } else {
    tokens.push({ type: "text", value })
  }
}

function trimTrailingUrlPunctuation(candidate: string): { url: string; trailing: string } {
  let url = candidate
  let trailing = ""

  while (url.length > 0) {
    const last = url[url.length - 1]
    if (last === "." || last === "," || last === ";" || last === ":" || last === "!" || last === "?") {
      trailing = last + trailing
      url = url.slice(0, -1)
      continue
    }
    if (last === ")") {
      const opens = (url.match(/\(/g) || []).length
      const closes = (url.match(/\)/g) || []).length
      if (closes > opens) {
        trailing = last + trailing
        url = url.slice(0, -1)
        continue
      }
    }
    if (last === "]") {
      const opens = (url.match(/\[/g) || []).length
      const closes = (url.match(/\]/g) || []).length
      if (closes > opens) {
        trailing = last + trailing
        url = url.slice(0, -1)
        continue
      }
    }
    break
  }

  return { url, trailing }
}

function findClosingDoubleAsterisk(input: string, start: number): number {
  let idx = start
  while (idx < input.length - 1) {
    if (input[idx] === "*" && input[idx + 1] === "*") {
      return idx
    }
    idx += 1
  }
  return -1
}

function findClosingSingleAsterisk(input: string, start: number): number {
  let idx = start
  while (idx < input.length) {
    if (input[idx] === "*") {
      // Skip ** pairs inside italic content
      if (input[idx + 1] === "*") {
        idx += 2
        continue
      }
      // Require non-whitespace before closing *
      if (idx > start && !/\s/.test(input[idx - 1])) {
        return idx
      }
    }
    idx += 1
  }
  return -1
}

function parseInlineInternal(input: string, depth: number): InlineToken[] {
  const tokens: InlineToken[] = []
  let i = 0

  while (i < input.length) {
    const ch = input[i]

    // 1. Inline code: `code`
    if (ch === "`") {
      const closeIdx = input.indexOf("`", i + 1)
      if (closeIdx > i + 1) {
        tokens.push({ type: "code", value: input.slice(i + 1, closeIdx) })
        i = closeIdx + 1
        continue
      }
    }

    // 2. Markdown link: [label](https://...)
    if (ch === "[") {
      const closeBracket = input.indexOf("]", i + 1)
      if (closeBracket > i + 1 && input[closeBracket + 1] === "(") {
        const closeParen = input.indexOf(")", closeBracket + 2)
        if (closeParen > closeBracket + 2) {
          const label = input.slice(i + 1, closeBracket)
          const rawHref = input.slice(closeBracket + 2, closeParen)
          const safeHref = sanitizeSafeUrl(rawHref)
          if (safeHref) {
            tokens.push({ type: "link", label, href: safeHref })
            i = closeParen + 1
            continue
          }
        }
      }
    }

    // 3. Bold: **text**
    if (ch === "*" && input[i + 1] === "*" && depth < MAX_INLINE_DEPTH) {
      const closeIdx = findClosingDoubleAsterisk(input, i + 2)
      if (closeIdx > i + 2) {
        const inner = input.slice(i + 2, closeIdx)
        if (inner.trim().length > 0) {
          tokens.push({
            type: "bold",
            children: parseInlineInternal(inner, depth + 1),
          })
          i = closeIdx + 2
          continue
        }
      }
    }

    // 4. Italic: *text*
    if (
      ch === "*" &&
      input[i + 1] !== "*" &&
      i + 1 < input.length &&
      !/\s/.test(input[i + 1]) &&
      depth < MAX_INLINE_DEPTH
    ) {
      const closeIdx = findClosingSingleAsterisk(input, i + 1)
      if (closeIdx > i + 1) {
        const inner = input.slice(i + 1, closeIdx)
        tokens.push({
          type: "italic",
          children: parseInlineInternal(inner, depth + 1),
        })
        i = closeIdx + 1
        continue
      }
    }

    // 5. Bare http:// or https:// URL
    if (
      (ch === "h" || ch === "H") &&
      (i === 0 || /[\s([\u00a0]/.test(input[i - 1])) &&
      /^https?:\/\//i.test(input.slice(i))
    ) {
      let end = i
      while (end < input.length && !/\s/.test(input[end])) {
        end += 1
      }
      const rawCandidate = input.slice(i, end)
      const { url, trailing } = trimTrailingUrlPunctuation(rawCandidate)
      if (BARE_URL_RE.test(url)) {
        const safeHref = sanitizeSafeUrl(url)
        if (safeHref) {
          tokens.push({ type: "link", label: url, href: safeHref })
          if (trailing) {
            pushTextToken(tokens, trailing)
          }
          i = end
          continue
        }
      }
    }

    pushTextToken(tokens, ch)
    i += 1
  }

  return tokens
}

/**
 * Parses inline Markdown (bold, italic, inline code, safe http/https links).
 * Never interprets raw HTML — any HTML tags remain literal escaped text.
 */
export function parseInlineMarkdown(input: string): InlineToken[] {
  if (!input) return []
  return parseInlineInternal(input, 0)
}

/**
 * Parses Markdown text into line-indexed block tokens.
 * Supports headings (#, ##, ###), interactive checklists (- [ ] / - [x]),
 * bullet lists (- / *), paragraphs, and blank lines.
 */
export function parseMarkdownBlocks(text: string): MarkdownBlock[] {
  if (!text) return []
  const rawLines = text.split("\n")

  return rawLines.map((rawLine, lineIndex): MarkdownBlock => {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine

    if (!line.trim()) {
      return { type: "blank", lineIndex }
    }

    const checklistMatch = CHECKLIST_LINE_RE.exec(line)
    if (checklistMatch) {
      return {
        type: "checklist",
        checked: checklistMatch[1].toLowerCase() === "x",
        lineIndex,
        tokens: parseInlineMarkdown(checklistMatch[2] ?? ""),
      }
    }

    const headingMatch = HEADING_LINE_RE.exec(line)
    if (headingMatch) {
      const level = headingMatch[1].length as 1 | 2 | 3
      return {
        type: "heading",
        level,
        lineIndex,
        tokens: parseInlineMarkdown(headingMatch[2].trim()),
      }
    }

    const bulletMatch = BULLET_LINE_RE.exec(line)
    if (bulletMatch) {
      return {
        type: "bullet",
        lineIndex,
        tokens: parseInlineMarkdown(bulletMatch[1]),
      }
    }

    return {
      type: "paragraph",
      lineIndex,
      tokens: parseInlineMarkdown(line),
    }
  })
}

/**
 * Toggles a checklist line between `- [ ]` and `- [x]` at the exact 0-based line index.
 */
export function toggleChecklistLine(text: string, lineIndex: number): string {
  const lines = text.split("\n")
  if (lineIndex < 0 || lineIndex >= lines.length) {
    return text
  }
  const target = lines[lineIndex]
  const match = CHECKLIST_TOGGLE_RE.exec(target)
  if (!match) {
    return text
  }
  const nextState = match[2] === " " ? "x" : " "
  lines[lineIndex] = `${match[1]}${nextState}${match[3]}`
  return lines.join("\n")
}

/**
 * Returns `{ done, total }` checklist counts, or `null` if no checklist items exist.
 */
export function getChecklistProgress(text: string): ChecklistProgress | null {
  if (!text) return null
  const lines = text.split("\n")
  let total = 0
  let done = 0

  for (const rawLine of lines) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine
    const match = CHECKLIST_LINE_RE.exec(line)
    if (match) {
      total += 1
      if (match[1].toLowerCase() === "x") {
        done += 1
      }
    }
  }

  return total > 0 ? { done, total } : null
}

/**
 * Extracts plain text from parsed inline tokens (strips formatting syntax).
 */
export function inlineTokensToPlainText(tokens: InlineToken[]): string {
  return tokens
    .map((token) => {
      switch (token.type) {
        case "text":
        case "code":
          return token.value
        case "link":
          return token.label
        case "bold":
        case "italic":
          return inlineTokensToPlainText(token.children)
      }
    })
    .join("")
}
