import { Fragment, useMemo, type CSSProperties, type ReactNode } from "react"
import { Check } from "lucide-react"
import type { TextAlign } from "./types"
import {
  getChecklistProgress,
  parseMarkdownBlocks,
  toggleChecklistLine,
  type InlineToken,
  type MarkdownBlock,
} from "./utils/markdown"

export interface MarkdownContentProps {
  text: string
  onToggleChecklist?: (nextText: string) => void
  readOnly?: boolean
  textAlign?: TextAlign
  fontSize?: number
  className?: string
  style?: CSSProperties
}

function renderInlineTokens(tokens: InlineToken[], keyPrefix: string): ReactNode {
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}-${idx}`
    switch (token.type) {
      case "text":
        return <Fragment key={key}>{token.value}</Fragment>
      case "bold":
        return (
          <strong key={key} className="font-bold">
            {renderInlineTokens(token.children, key)}
          </strong>
        )
      case "italic":
        return (
          <em key={key} className="italic">
            {renderInlineTokens(token.children, key)}
          </em>
        )
      case "code":
        return (
          <code
            key={key}
            className="rounded px-1 py-0.5 font-mono text-[0.86em] bg-base-content/10 break-words"
          >
            {token.value}
          </code>
        )
      case "link":
        return (
          <a
            key={key}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="underline underline-offset-2 text-primary hover:opacity-80 cursor-pointer break-all"
          >
            {token.label}
          </a>
        )
    }
  })
}

function getAlignClass(textAlign: TextAlign): string {
  switch (textAlign) {
    case "left":
      return "text-left"
    case "right":
      return "text-right"
    default:
      return "text-center"
  }
}

function getRowJustifyClass(textAlign: TextAlign): string {
  switch (textAlign) {
    case "left":
      return "justify-start"
    case "right":
      return "justify-end"
    default:
      return "justify-center"
  }
}

function renderHeading(block: Extract<MarkdownBlock, { type: "heading" }>, key: string): ReactNode {
  const content = renderInlineTokens(block.tokens, key)
  if (block.level === 1) {
    return (
      <div key={key} role="heading" aria-level={1} className="font-bold leading-tight text-[1.35em]">
        {content}
      </div>
    )
  }
  if (block.level === 2) {
    return (
      <div key={key} role="heading" aria-level={2} className="font-bold leading-snug text-[1.2em]">
        {content}
      </div>
    )
  }
  return (
    <div key={key} role="heading" aria-level={3} className="font-semibold leading-snug text-[1.08em]">
      {content}
    </div>
  )
}

export function MarkdownContent({
  text,
  onToggleChecklist,
  readOnly = false,
  textAlign = "center",
  fontSize,
  className = "",
  style,
}: MarkdownContentProps) {
  const blocks = useMemo(() => parseMarkdownBlocks(text), [text])
  const progress = useMemo(() => getChecklistProgress(text), [text])

  if (!text || blocks.length === 0) {
    return null
  }

  const canToggle = !readOnly && typeof onToggleChecklist === "function"
  const alignClass = getAlignClass(textAlign)
  const rowJustifyClass = getRowJustifyClass(textAlign)
  const mergedStyle: CSSProperties = {
    ...style,
    ...(fontSize !== undefined ? { fontSize: `${fontSize}px` } : {}),
    textAlign,
  }

  const progressPct = progress ? Math.round((progress.done / progress.total) * 100) : 0

  return (
    <div
      style={mergedStyle}
      className={`w-full max-h-full overflow-hidden break-words select-none flex flex-col gap-0.5 leading-snug ${alignClass} ${className}`}
    >
      {progress && (
        <div
          className={`flex items-center gap-1.5 mb-1 opacity-80 ${rowJustifyClass}`}
          aria-label={`${progress.done}/${progress.total}`}
        >
          <div
            role="progressbar"
            aria-valuenow={progress.done}
            aria-valuemin={0}
            aria-valuemax={progress.total}
            className="h-1.5 flex-1 max-w-[96px] rounded-full bg-current/15 overflow-hidden"
          >
            <div
              className="h-full rounded-full bg-primary transition-all duration-150"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="text-[0.72em] font-semibold tabular-nums leading-none">
            {progress.done}/{progress.total}
          </span>
        </div>
      )}

      {blocks.map((block) => {
        const key = `md-${block.lineIndex}`

        if (block.type === "blank") {
          return <div key={key} className="h-[0.45em]" aria-hidden="true" />
        }

        if (block.type === "heading") {
          return renderHeading(block, key)
        }

        if (block.type === "bullet") {
          return (
            <div key={key} className={`flex items-start gap-1.5 ${rowJustifyClass}`}>
              <span
                aria-hidden="true"
                className="mt-[0.45em] h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-75"
              />
              <span className="min-w-0 break-words">
                {renderInlineTokens(block.tokens, key)}
              </span>
            </div>
          )
        }

        if (block.type === "checklist") {
          return (
            <div key={key} className={`flex items-start gap-1.5 ${rowJustifyClass}`}>
              <button
                type="button"
                role="checkbox"
                aria-checked={block.checked}
                disabled={!canToggle}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation()
                  if (!canToggle) return
                  onToggleChecklist(toggleChecklistLine(text, block.lineIndex))
                }}
                className={`mt-[0.18em] flex h-[1.05em] w-[1.05em] shrink-0 items-center justify-center rounded-[3px] border transition-colors ${
                  block.checked
                    ? "border-primary bg-primary text-primary-content"
                    : "border-current/55 bg-transparent hover:border-primary"
                } ${canToggle ? "cursor-pointer" : "cursor-default opacity-80"}`}
              >
                {block.checked && <Check className="h-[0.78em] w-[0.78em] stroke-[3]" />}
              </button>
              <span
                className={`min-w-0 break-words ${
                  block.checked ? "line-through opacity-65" : ""
                }`}
              >
                {renderInlineTokens(block.tokens, key)}
              </span>
            </div>
          )
        }

        return (
          <div key={key} className="break-words">
            {renderInlineTokens(block.tokens, key)}
          </div>
        )
      })}
    </div>
  )
}
