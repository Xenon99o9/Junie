import { createElement, type ReactElement } from "react"
import type { ArrowMode, Card, Projet, Side, TextAlign, Wire, WireStyle } from "../types"
import { DEFAULT_THEME, getFontCss, getStickerById } from "../stickers"
import { translate } from "../i18nContext"
import { parseMarkdownBlocks, type InlineToken } from "./markdown"

type RenderStaticFn = (element: ReactElement) => string

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;")
}

function slugifyTitle(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "junie-board"
  )
}

interface ThemePalette {
  base100: string
  base200: string
  base300: string
  baseContent: string
  secondary: string
  secondaryContent: string
  neutralBorder: string
  primary: string
}

const FALLBACK_PALETTE: ThemePalette = {
  base100: "#f9fafb",
  base200: "#f3f4f6",
  base300: "#e5e7eb",
  baseContent: "#1f2937",
  secondary: "#ffffff",
  secondaryContent: "#111827",
  neutralBorder: "rgba(31, 41, 55, 0.28)",
  primary: "#4f46e5",
}

function cssColorToRgba(rawColor: string, fallback: string, alphaOverride?: number): string {
  if (!rawColor || typeof document === "undefined") return fallback
  if (
    typeof CSS !== "undefined" &&
    typeof CSS.supports === "function" &&
    !CSS.supports("color", rawColor)
  ) {
    return fallback
  }
  try {
    const canvas = document.createElement("canvas")
    canvas.width = 1
    canvas.height = 1
    const ctx = canvas.getContext("2d")
    if (!ctx) return fallback
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = rawColor
    ctx.fillRect(0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    const alpha = alphaOverride !== undefined ? alphaOverride : a / 255
    if (alpha >= 0.995) {
      return `rgb(${r}, ${g}, ${b})`
    }
    return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`
  } catch {
    return fallback
  }
}

function resolveThemePalette(theme?: string): ThemePalette {
  if (typeof document === "undefined") return FALLBACK_PALETTE
  const targetTheme = theme || DEFAULT_THEME
  const probe = document.createElement("div")
  probe.setAttribute("data-theme", targetTheme)
  probe.style.position = "fixed"
  probe.style.visibility = "hidden"
  probe.style.pointerEvents = "none"
  document.body.appendChild(probe)

  const readVar = (cssVar: string, fallback: string, alpha?: number) => {
    const rawVar = window.getComputedStyle(probe).getPropertyValue(cssVar).trim()
    if (!rawVar) return fallback
    probe.style.color = ""
    probe.style.color = `var(${cssVar})`
    const computed = window.getComputedStyle(probe).color
    return cssColorToRgba(computed, fallback, alpha)
  }

  try {
    return {
      base100: readVar("--color-base-100", FALLBACK_PALETTE.base100),
      base200: readVar("--color-base-200", FALLBACK_PALETTE.base200),
      base300: readVar("--color-base-300", FALLBACK_PALETTE.base300),
      baseContent: readVar("--color-base-content", FALLBACK_PALETTE.baseContent),
      secondary: readVar("--color-secondary", FALLBACK_PALETTE.secondary),
      secondaryContent: readVar("--color-secondary-content", FALLBACK_PALETTE.secondaryContent),
      neutralBorder: readVar("--color-neutral", FALLBACK_PALETTE.neutralBorder, 0.4),
      primary: readVar("--color-primary", FALLBACK_PALETTE.primary),
    }
  } finally {
    document.body.removeChild(probe)
  }
}

const MONO_FONT_CSS = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace"

interface StyledRun {
  text: string
  bold: boolean
  italic: boolean
  code: boolean
  link: boolean
}

interface WrappedStyledLine {
  runs: StyledRun[]
  width: number
}

function flattenInlineTokens(
  tokens: InlineToken[],
  inherited: { bold: boolean; italic: boolean } = { bold: false, italic: false },
): StyledRun[] {
  const runs: StyledRun[] = []
  for (const token of tokens) {
    switch (token.type) {
      case "text":
        if (token.value) {
          runs.push({
            text: token.value,
            bold: inherited.bold,
            italic: inherited.italic,
            code: false,
            link: false,
          })
        }
        break
      case "code":
        if (token.value) {
          runs.push({
            text: token.value,
            bold: inherited.bold,
            italic: false,
            code: true,
            link: false,
          })
        }
        break
      case "link":
        if (token.label) {
          runs.push({
            text: token.label,
            bold: inherited.bold,
            italic: inherited.italic,
            code: false,
            link: true,
          })
        }
        break
      case "bold":
        runs.push(...flattenInlineTokens(token.children, { bold: true, italic: inherited.italic }))
        break
      case "italic":
        runs.push(...flattenInlineTokens(token.children, { bold: inherited.bold, italic: true }))
        break
    }
  }
  return runs
}

function createTextMeasurer(): (
  text: string,
  fontFamily: string,
  fontSize: number,
  bold: boolean,
  italic: boolean,
) => number {
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d")
    if (ctx) {
      return (text, fontFamily, fontSize, bold, italic) => {
        ctx.font = `${italic ? "italic" : "normal"} ${bold ? "700" : "400"} ${fontSize}px ${fontFamily}`
        return ctx.measureText(text).width
      }
    }
  }
  return (text, _fontFamily, fontSize) => text.length * fontSize * 0.56
}

function mergeAdjacentRuns(runs: StyledRun[]): StyledRun[] {
  const merged: StyledRun[] = []
  for (const run of runs) {
    if (!run.text) continue
    const prev = merged[merged.length - 1]
    if (
      prev &&
      prev.bold === run.bold &&
      prev.italic === run.italic &&
      prev.code === run.code &&
      prev.link === run.link
    ) {
      prev.text += run.text
    } else {
      merged.push({ ...run })
    }
  }
  return merged
}

function trimLineRuns(runs: StyledRun[]): StyledRun[] {
  const copy = runs.map((r) => ({ ...r }))
  while (copy.length > 0) {
    copy[0].text = copy[0].text.replace(/^\s+/, "")
    if (!copy[0].text) {
      copy.shift()
    } else {
      break
    }
  }
  while (copy.length > 0) {
    const last = copy[copy.length - 1]
    last.text = last.text.replace(/\s+$/, "")
    if (!last.text) {
      copy.pop()
    } else {
      break
    }
  }
  return mergeAdjacentRuns(copy)
}

function wrapStyledRuns(
  runs: StyledRun[],
  maxWidth: number,
  baseFontFamily: string,
  fontSize: number,
  measure: ReturnType<typeof createTextMeasurer>,
): WrappedStyledLine[] {
  const safeMaxWidth = Math.max(24, maxWidth)
  const measureRun = (run: StyledRun, text = run.text) =>
    measure(
      text,
      run.code ? MONO_FONT_CSS : baseFontFamily,
      run.code ? fontSize * 0.88 : fontSize,
      run.bold,
      run.italic,
    )

  const measureLineWidth = (lineRuns: StyledRun[]) =>
    lineRuns.reduce((acc, r) => acc + measureRun(r), 0)

  const pieces: StyledRun[] = []
  for (const run of runs) {
    const parts = run.text.match(/\S+|\s+/g)
    if (!parts) continue
    for (const part of parts) {
      pieces.push({ ...run, text: part })
    }
  }

  if (pieces.length === 0) {
    return [{ runs: [], width: 0 }]
  }

  const lines: WrappedStyledLine[] = []
  let currentRuns: StyledRun[] = []
  let currentWidth = 0

  const flushLine = () => {
    const trimmed = trimLineRuns(currentRuns)
    lines.push({ runs: trimmed, width: measureLineWidth(trimmed) })
    currentRuns = []
    currentWidth = 0
  }

  for (const piece of pieces) {
    const isSpace = /^\s+$/.test(piece.text)
    if (isSpace && currentRuns.length === 0) {
      continue
    }

    const pieceWidth = measureRun(piece)
    if (currentWidth + pieceWidth <= safeMaxWidth) {
      currentRuns.push(piece)
      currentWidth += pieceWidth
      continue
    }

    if (isSpace) {
      flushLine()
      continue
    }

    if (currentRuns.length > 0) {
      flushLine()
    }

    if (pieceWidth <= safeMaxWidth) {
      currentRuns.push(piece)
      currentWidth = pieceWidth
      continue
    }

    // Break overly long words character by character
    let chunk = ""
    for (const ch of piece.text) {
      if (chunk && measureRun(piece, chunk + ch) > safeMaxWidth) {
        const chunkRun: StyledRun = { ...piece, text: chunk }
        lines.push({ runs: [chunkRun], width: measureRun(chunkRun) })
        chunk = ch
      } else {
        chunk += ch
      }
    }
    if (chunk) {
      const chunkRun: StyledRun = { ...piece, text: chunk }
      currentRuns.push(chunkRun)
      currentWidth = measureRun(chunkRun)
    }
  }

  if (currentRuns.length > 0) {
    flushLine()
  }

  return lines.length > 0 ? lines : [{ runs: [], width: 0 }]
}

function renderCardMarkdownSvg(params: {
  text: string
  left: number
  width: number
  centerX: number
  textAreaTop: number
  textAreaH: number
  font: string
  fontSize: number
  baseBold: boolean
  baseItalic: boolean
  baseUnderline: boolean
  textColor: string
  linkColor: string
  align: TextAlign
}): string {
  const {
    text,
    left,
    width,
    centerX,
    textAreaTop,
    textAreaH,
    font,
    fontSize,
    baseBold,
    baseItalic,
    baseUnderline,
    textColor,
    linkColor,
    align,
  } = params

  const blocks = parseMarkdownBlocks(text)
  if (blocks.length === 0) return ""

  const measure = createTextMeasurer()
  const textPadX = 12
  const contentMaxW = Math.max(24, width - textPadX * 2)

  interface LayoutRow {
    kind: "spacer" | "line"
    height: number
    fontSize: number
    runs: StyledRun[]
    lineWidth: number
    marker?: {
      type: "bullet" | "checkbox"
      checked?: boolean
      advance: number
      boxSize: number
    }
    strikethrough?: boolean
    dimmed?: boolean
  }

  const rows: LayoutRow[] = []

  for (const block of blocks) {
    if (block.type === "blank") {
      rows.push({
        kind: "spacer",
        height: fontSize * 0.55,
        fontSize,
        runs: [],
        lineWidth: 0,
      })
      continue
    }

    let blockFontSize = fontSize
    let blockBold = baseBold
    let lineHeight = fontSize * 1.28

    if (block.type === "heading") {
      blockBold = true
      if (block.level === 1) {
        blockFontSize = Math.round(fontSize * 1.35)
        lineHeight = blockFontSize * 1.22
      } else if (block.level === 2) {
        blockFontSize = Math.round(fontSize * 1.2)
        lineHeight = blockFontSize * 1.24
      } else {
        blockFontSize = Math.round(fontSize * 1.08)
        lineHeight = blockFontSize * 1.26
      }
    }

    let markerAdvance = 0
    let boxSize = 0
    if (block.type === "bullet") {
      markerAdvance = Math.max(12, Math.round(blockFontSize * 0.85))
    } else if (block.type === "checklist") {
      boxSize = Math.max(10, Math.round(blockFontSize * 0.85))
      markerAdvance = boxSize + Math.max(6, Math.round(blockFontSize * 0.38))
    }

    const runs = flattenInlineTokens(block.tokens, { bold: blockBold, italic: baseItalic })
    const wrapped = wrapStyledRuns(
      runs,
      Math.max(24, contentMaxW - markerAdvance),
      font,
      blockFontSize,
      measure,
    )

    wrapped.forEach((line, idx) => {
      rows.push({
        kind: "line",
        height: lineHeight,
        fontSize: blockFontSize,
        runs: line.runs,
        lineWidth: line.width,
        marker:
          idx === 0 && (block.type === "bullet" || block.type === "checklist")
            ? {
                type: block.type === "checklist" ? "checkbox" : "bullet",
                checked: block.type === "checklist" ? block.checked : undefined,
                advance: markerAdvance,
                boxSize,
              }
            : undefined,
        strikethrough: block.type === "checklist" && block.checked,
        dimmed: block.type === "checklist" && block.checked,
      })
    })
  }

  const totalHeight = rows.reduce((sum, r) => sum + r.height, 0)
  let cursorY = Math.max(textAreaTop + 4, textAreaTop + (textAreaH - totalHeight) / 2)
  const parts: string[] = []

  for (const row of rows) {
    if (row.kind === "spacer") {
      cursorY += row.height
      continue
    }

    const rowCenterY = cursorY + row.height / 2
    let textX: number
    let textAnchor: "start" | "middle" | "end"
    let markerX = 0

    if (row.marker) {
      if (align === "left") {
        markerX = left + textPadX
        textX = markerX + row.marker.advance
        textAnchor = "start"
      } else if (align === "right") {
        textX = left + width - textPadX
        textAnchor = "end"
        markerX = textX - row.lineWidth - row.marker.advance
      } else {
        const totalRowW = row.marker.advance + row.lineWidth
        markerX = centerX - totalRowW / 2
        textX = markerX + row.marker.advance
        textAnchor = "start"
      }

      if (row.marker.type === "bullet") {
        const r = Math.max(2, row.fontSize * 0.14)
        parts.push(
          `<circle cx="${markerX + r + 2}" cy="${rowCenterY}" r="${r}" fill="${escapeXml(textColor)}" opacity="0.75" />`,
        )
      } else {
        const bs = row.marker.boxSize
        const boxY = rowCenterY - bs / 2
        if (row.marker.checked) {
          const p1x = markerX + bs * 0.24
          const p1y = boxY + bs * 0.52
          const p2x = markerX + bs * 0.44
          const p2y = boxY + bs * 0.72
          const p3x = markerX + bs * 0.78
          const p3y = boxY + bs * 0.3
          parts.push(
            `<rect x="${markerX}" y="${boxY}" width="${bs}" height="${bs}" rx="2.5" fill="${escapeXml(linkColor)}" />` +
              `<polyline points="${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y}" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />`,
          )
        } else {
          parts.push(
            `<rect x="${markerX}" y="${boxY}" width="${bs}" height="${bs}" rx="2.5" fill="none" stroke="${escapeXml(textColor)}" stroke-opacity="0.6" stroke-width="1.5" />`,
          )
        }
      }
    } else {
      textAnchor = align === "left" ? "start" : align === "right" ? "end" : "middle"
      textX =
        align === "left"
          ? left + textPadX
          : align === "right"
            ? left + width - textPadX
            : centerX
    }

    if (row.runs.length > 0) {
      const tspans = row.runs
        .map((run) => {
          const attrs: string[] = []
          if (run.bold) attrs.push('font-weight="700"')
          if (run.italic) attrs.push('font-style="italic"')
          if (run.code) {
            attrs.push(`font-family="${escapeXml(MONO_FONT_CSS)}"`)
            attrs.push(`font-size="${Math.round(row.fontSize * 0.88)}"`)
          }
          if (run.link) {
            attrs.push(`fill="${escapeXml(linkColor)}"`)
          }
          const decos: string[] = []
          if (row.strikethrough) decos.push("line-through")
          if (run.link || baseUnderline) decos.push("underline")
          if (decos.length > 0) {
            attrs.push(`text-decoration="${decos.join(" ")}"`)
          }
          const attrStr = attrs.length > 0 ? ` ${attrs.join(" ")}` : ""
          return `<tspan${attrStr}>${escapeXml(run.text)}</tspan>`
        })
        .join("")

      const opacityAttr = row.dimmed ? ' opacity="0.65"' : ""
      parts.push(
        `<text x="${textX}" y="${rowCenterY}" text-anchor="${textAnchor}" dominant-baseline="central" font-family="${escapeXml(font)}" font-size="${row.fontSize}" fill="${escapeXml(textColor)}"${opacityAttr}>${tspans}</text>`,
      )
    }

    cursorY += row.height
  }

  return parts.join("")
}

async function urlToDataUrl(url: string): Promise<string | null> {
  if (!url) return null
  if (url.startsWith("data:")) return url
  try {
    const response = await fetch(url, { mode: "cors" })
    if (!response.ok) return null
    const blob = await response.blob()
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(typeof reader.result === "string" ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}

async function resolveCardImages(cards: Card[]): Promise<Map<number, string>> {
  const map = new Map<number, string>()
  const jobs = cards
    .filter((c) => c.card_type === "image" || c.card_type === "image_text")
    .map(async (c) => {
      const src = c.image || c.image_url || ""
      if (!src) return
      const dataUrl = await urlToDataUrl(src)
      if (dataUrl) {
        map.set(c.id, dataUrl)
      }
    })
  await Promise.all(jobs)
  return map
}

function getAnchor(card: Card, side: Side) {
  switch (side) {
    case "n":
      return { x: card.x, y: card.y - card.height / 2 }
    case "s":
      return { x: card.x, y: card.y + card.height / 2 }
    case "w":
      return { x: card.x - card.width / 2, y: card.y }
    case "e":
      return { x: card.x + card.width / 2, y: card.y }
  }
}

function getControl(side: Side, dist: number) {
  switch (side) {
    case "n":
      return { dx: 0, dy: -dist }
    case "s":
      return { dx: 0, dy: dist }
    case "w":
      return { dx: -dist, dy: 0 }
    case "e":
      return { dx: dist, dy: 0 }
  }
}

function wirePath(
  start: { x: number; y: number },
  end: { x: number; y: number },
  fromSide: Side,
  toSide: Side,
  style: WireStyle,
): string {
  if (style === "straight" || style === "dashed") {
    return `M ${start.x} ${start.y} L ${end.x} ${end.y}`
  }
  const dist = Math.max(40, Math.min(180, Math.hypot(end.x - start.x, end.y - start.y) * 0.45))
  const c1 = getControl(fromSide, dist)
  const c2 = getControl(toSide, dist)
  return `M ${start.x} ${start.y} C ${start.x + c1.dx} ${start.y + c1.dy}, ${end.x + c2.dx} ${end.y + c2.dy}, ${end.x} ${end.y}`
}

function buildShadowFilterDefs(): string {
  return `
    <filter id="exp-shadow-sm" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="1" stdDeviation="1.5" flood-color="#0f172a" flood-opacity="0.08" />
    </filter>
    <filter id="exp-shadow-md" x="-25%" y="-25%" width="150%" height="150%">
      <feDropShadow dx="0" dy="4" stdDeviation="4" flood-color="#0f172a" flood-opacity="0.12" />
    </filter>
    <filter id="exp-shadow-lg" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#0f172a" flood-opacity="0.16" />
    </filter>
    <filter id="exp-shadow-xl" x="-35%" y="-35%" width="170%" height="170%">
      <feDropShadow dx="0" dy="18" stdDeviation="14" flood-color="#0f172a" flood-opacity="0.22" />
    </filter>`
}

function renderStickerSvg(card: Card, renderStatic?: RenderStaticFn): string {
  const sticker = getStickerById(card.sticker_name)
  if (!sticker || !renderStatic) return ""
  const iconSize = Math.max(16, Math.min(card.width, card.height) * 0.8)
  const color = card.background_color || sticker.defaultColor
  const rawSvg = renderStatic(
    createElement(sticker.icon, {
      size: iconSize,
      color,
      strokeWidth: 2,
    }),
  )
  const x = card.x - iconSize / 2
  const y = card.y - iconSize / 2
  // Inject x and y positioning on the nested <svg> tag
  return rawSvg.replace("<svg ", `<svg x="${x}" y="${y}" `)
}

export function buildBoardSvg(
  project: Projet,
  cards: Card[],
  wires: Wire[],
  imageDataUrls?: Map<number, string>,
  renderStatic?: RenderStaticFn,
): {
  svg: string
  width: number
  height: number
} {
  const palette = resolveThemePalette(project.theme)
  const pad = 72
  let minX = -300
  let maxX = 300
  let minY = -200
  let maxY = 200

  if (cards.length > 0) {
    minX = Infinity
    maxX = -Infinity
    minY = Infinity
    maxY = -Infinity
    for (const c of cards) {
      minX = Math.min(minX, c.x - c.width / 2)
      maxX = Math.max(maxX, c.x + c.width / 2)
      minY = Math.min(minY, c.y - c.height / 2)
      maxY = Math.max(maxY, c.y + c.height / 2)
    }
  }

  const vx = minX - pad
  const vy = minY - pad
  const vw = Math.max(240, maxX - minX + pad * 2)
  const vh = Math.max(240, maxY - minY + pad * 2)

  const bgColor = project.background_color || palette.base100
  const bgPattern = project.background_pattern || "dots"
  const dotColor = cssColorToRgba(palette.baseContent, "rgba(15, 23, 42, 0.18)", 0.18)
  const gridColor = cssColorToRgba(palette.baseContent, "rgba(15, 23, 42, 0.09)", 0.09)
  const defaultWireColor = project.wire_color || palette.primary
  const defaultWireStyle: WireStyle = project.wire_style || "curved"
  const cardsById = new globalThis.Map(cards.map((c) => [c.id, c]))

  const patternDef =
    bgPattern === "dots"
      ? `<pattern id="exp-bg-pattern" width="24" height="24" patternUnits="userSpaceOnUse">
          <circle cx="12" cy="12" r="1.2" fill="${escapeXml(dotColor)}" />
        </pattern>`
      : bgPattern === "grid"
        ? `<pattern id="exp-bg-pattern" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="${escapeXml(gridColor)}" stroke-width="1" />
          </pattern>`
        : ""

  const markerDefs = wires
    .map((w) => {
      const color = escapeXml(w.color || defaultWireColor)
      return `
      <marker id="exp-end-${w.id}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 0 1 L 10 5 L 0 9 z" fill="${color}" />
      </marker>
      <marker id="exp-start-${w.id}" viewBox="0 0 10 10" refX="1.5" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 10 1 L 0 5 L 10 9 z" fill="${color}" />
      </marker>`
    })
    .join("")

  const clipDefs: string[] = []

  const wireMarkup = wires
    .map((w) => {
      const fromCard = cardsById.get(w.fromId)
      const toCard = cardsById.get(w.toId)
      if (!fromCard || !toCard) return ""
      const start = getAnchor(fromCard, w.fromSide)
      const end = getAnchor(toCard, w.toSide)
      const style: WireStyle = (w.style || defaultWireStyle) as WireStyle
      const arrowMode: ArrowMode = w.arrow_mode || "end"
      const color = escapeXml(w.color || defaultWireColor)
      const strokeW = w.stroke_width ?? 3
      const d = wirePath(start, end, w.fromSide, w.toSide, style)
      const dash = style === "dashed" ? ' stroke-dasharray="8 6"' : ""
      const mEnd =
        arrowMode === "end" || arrowMode === "both" ? ` marker-end="url(#exp-end-${w.id})"` : ""
      const mStart = arrowMode === "both" ? ` marker-start="url(#exp-start-${w.id})"` : ""
      const label = (w.label || "").trim()
      const midX = (start.x + end.x) / 2
      const midY = (start.y + end.y) / 2
      const labelSvg = label
        ? `<g transform="translate(${midX}, ${midY})">
            <rect x="${-(label.length * 4 + 12)}" y="-12" width="${label.length * 8 + 24}" height="24" rx="12" fill="${escapeXml(palette.base100)}" stroke="${escapeXml(palette.base300)}" stroke-width="1.5" />
            <text text-anchor="middle" dominant-baseline="central" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="600" fill="${escapeXml(palette.baseContent)}">${escapeXml(label)}</text>
          </g>`
        : ""
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round"${dash}${mEnd}${mStart} />${labelSvg}`
    })
    .join("\n")

  const sortedAll = [...cards].sort((a, b) => a.index - b.index)
  const frameMarkup = sortedAll
    .filter((c) => c.card_type === "frame")
    .map((c) => {
      const left = c.x - c.width / 2
      const top = c.y - c.height / 2
      const stroke = escapeXml(c.border_color || palette.neutralBorder)
      const fill = escapeXml(c.background_color || palette.base200)
      const title = escapeXml(((c.text || "").split("\n")[0] || "").slice(0, 60))
      const radius = Math.min(c.border_radius ?? 16, 24)
      return `<g opacity="${c.opacity ?? 1}">
        <rect x="${left}" y="${top}" width="${c.width}" height="${c.height}" rx="${radius}" fill="${fill}" fill-opacity="0.35" stroke="${stroke}" stroke-width="2" stroke-dasharray="10 6" />
        <rect x="${left}" y="${top}" width="${c.width}" height="36" rx="${radius}" fill="${stroke}" fill-opacity="0.18" />
        <text x="${left + 14}" y="${top + 18}" dominant-baseline="central" font-family="${escapeXml(getFontCss(c.font_family))}" font-size="15" font-weight="700" fill="${escapeXml(c.text_color || palette.secondaryContent)}">${title}</text>
      </g>`
    })
    .join("\n")
  const sortedCards = sortedAll.filter((c) => c.card_type !== "frame")
  const cardMarkup = sortedCards
    .map((c) => {
      const opacity = c.opacity ?? 1
      const cardType = c.card_type || "text"

      // Stickers: transparent background, crisp Lucide SVG icon only
      if (cardType === "sticker") {
        const stickerSvg = renderStickerSvg(c, renderStatic)
        return `<g opacity="${opacity}">${stickerSvg}</g>`
      }

      const left = c.x - c.width / 2
      const top = c.y - c.height / 2
      const radius = Math.min(c.border_radius ?? 12, Math.min(c.width, c.height) / 2)
      const fill = escapeXml(c.background_color || palette.secondary)
      const stroke = escapeXml(c.border_color || palette.neutralBorder)
      const strokeW = c.border_width ?? 2
      const shadow = c.shadow || "md"
      const shadowAttr = shadow !== "none" ? ` filter="url(#exp-shadow-${shadow})"` : ""

      const clipId = `exp-card-clip-${c.id}`
      const shape = c.shape || "rect"
      const shapeAttrs = (extra: string) => {
        if (shape === "diamond") {
          const pts = `${c.x},${top} ${left + c.width},${c.y} ${c.x},${top + c.height} ${left},${c.y}`
          return `<polygon points="${pts}" ${extra} />`
        }
        if (shape === "circle") {
          return `<ellipse cx="${c.x}" cy="${c.y}" rx="${c.width / 2}" ry="${c.height / 2}" ${extra} />`
        }
        const rx = shape === "pill" ? Math.min(c.width, c.height) / 2 : radius
        return `<rect x="${left}" y="${top}" width="${c.width}" height="${c.height}" rx="${rx}" ${extra} />`
      }
      const insetX = shape === "diamond" ? c.width * 0.25 : shape === "circle" ? c.width * 0.146 : shape === "pill" ? Math.min(c.width, c.height) * 0.25 : 0
      const insetY = shape === "diamond" ? c.height * 0.25 : shape === "circle" ? c.height * 0.146 : 0
      clipDefs.push(`<clipPath id="${clipId}">${shapeAttrs("")}</clipPath>`)

      const padInner = 8
      const hasImage = cardType === "image" || cardType === "image_text"
      const hasText = cardType === "text" || cardType === "image_text"

      let imageMarkup = ""
      if (hasImage) {
        const imgBoxX = left + padInner
        const imgBoxY = top + padInner
        const imgBoxW = Math.max(10, c.width - padInner * 2)
        const imgBoxH =
          cardType === "image"
            ? Math.max(10, c.height - padInner * 2)
            : Math.max(10, (c.height - padInner * 2) * 0.6 - 4)
        const imgClipId = `exp-img-clip-${c.id}`
        clipDefs.push(
          `<clipPath id="${imgClipId}"><rect x="${imgBoxX}" y="${imgBoxY}" width="${imgBoxW}" height="${imgBoxH}" rx="4" /></clipPath>`,
        )
        const resolvedDataUrl = imageDataUrls?.get(c.id) || c.image || c.image_url || ""
        imageMarkup = `<rect x="${imgBoxX}" y="${imgBoxY}" width="${imgBoxW}" height="${imgBoxH}" rx="4" fill="${escapeXml(palette.base200)}" />`
        if (resolvedDataUrl) {
          imageMarkup += `<image href="${escapeXml(resolvedDataUrl)}" x="${imgBoxX}" y="${imgBoxY}" width="${imgBoxW}" height="${imgBoxH}" preserveAspectRatio="xMidYMid slice" clip-path="url(#${imgClipId})" />`
        }
      }

      let textMarkup = ""
      if (hasText && (c.text || "").trim()) {
        const font = getFontCss(c.font_family)
        const fontSize = c.font_size ?? 16
        const textColor = c.text_color || palette.secondaryContent
        const align: TextAlign = c.text_align || "center"

        const textAreaTop =
          cardType === "image_text"
            ? top + padInner + (c.height - padInner * 2) * 0.6
            : top + padInner + insetY
        const textAreaH =
          cardType === "image_text"
            ? (c.height - padInner * 2) * 0.4
            : c.height - padInner * 2 - insetY * 2

        textMarkup = renderCardMarkdownSvg({
          text: (c.text || "").trim(),
          left: left + insetX,
          width: c.width - insetX * 2,
          centerX: c.x,
          textAreaTop,
          textAreaH,
          font,
          fontSize,
          baseBold: Boolean(c.font_bold),
          baseItalic: Boolean(c.font_italic),
          baseUnderline: Boolean(c.font_underline),
          textColor,
          linkColor: palette.primary,
          align,
        })
      }

      return `<g opacity="${opacity}">
        ${shapeAttrs(`fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}"${shadowAttr}`)}
        <g clip-path="url(#${clipId})">
          ${imageMarkup}
          ${textMarkup}
        </g>
      </g>`
    })
    .join("\n")

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(vw)}" height="${Math.round(vh)}" viewBox="${vx} ${vy} ${vw} ${vh}">
  <defs>
    ${buildShadowFilterDefs()}
    ${patternDef}
    ${markerDefs}
    ${clipDefs.join("\n")}
  </defs>
  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${escapeXml(bgColor)}" />
  ${patternDef ? `<rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="url(#exp-bg-pattern)" />` : ""}
  ${frameMarkup}
  ${wireMarkup}
  ${cardMarkup}
</svg>`

  return { svg, width: Math.round(vw), height: Math.round(vh) }
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

async function loadStaticRendererIfNeeded(cards: Card[]): Promise<RenderStaticFn | undefined> {
  if (!cards.some((c) => c.card_type === "sticker")) return undefined
  const mod = await import("react-dom/server")
  return mod.renderToStaticMarkup
}

export async function exportBoardAsSvg(project: Projet, cards: Card[], wires: Wire[]) {
  const [imageDataUrls, renderStatic] = await Promise.all([
    resolveCardImages(cards),
    loadStaticRendererIfNeeded(cards),
  ])
  const { svg } = buildBoardSvg(project, cards, wires, imageDataUrls, renderStatic)
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
  triggerDownload(blob, `${slugifyTitle(project.title)}.svg`)
}

export async function exportBoardAsPng(project: Projet, cards: Card[], wires: Wire[]) {
  const [imageDataUrls, renderStatic] = await Promise.all([
    resolveCardImages(cards),
    loadStaticRendererIfNeeded(cards),
  ])
  const { svg, width, height } = buildBoardSvg(project, cards, wires, imageDataUrls, renderStatic)
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error(translate("export.pngConvertError")))
      img.src = url
    })
    const scale = 2
    const canvas = document.createElement("canvas")
    canvas.width = width * scale
    canvas.height = height * scale
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error(translate("export.canvasContextError"))
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = "high"
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, 0, width, height)
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/png"),
    )
    if (!pngBlob) throw new Error(translate("export.pngGenerateError"))
    triggerDownload(pngBlob, `${slugifyTitle(project.title)}.png`)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function exportBoardAsJson(project: Projet, cards: Card[], wires: Wire[]) {
  const payload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    project: {
      title: project.title,
      description: project.description,
      theme: project.theme,
      background_color: project.background_color,
      background_pattern: project.background_pattern,
      wire_color: project.wire_color,
      wire_style: project.wire_style,
    },
    cards,
    wires,
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json;charset=utf-8",
  })
  triggerDownload(blob, `${slugifyTitle(project.title)}.junie.json`)
}

export function parseImportedBoardJson(rawText: string): {
  cards: Partial<Card>[]
  wires: Partial<Wire>[]
} {
  const parsed = JSON.parse(rawText) as { cards?: unknown; wires?: unknown }
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.cards)) {
    throw new Error(translate("export.invalidJsonError"))
  }
  return {
    cards: parsed.cards as Partial<Card>[],
    wires: Array.isArray(parsed.wires) ? (parsed.wires as Partial<Wire>[]) : [],
  }
}
