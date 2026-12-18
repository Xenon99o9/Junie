import { createElement, type ReactElement } from "react"
import type { ArrowMode, Card, Projet, Side, Wire, WireStyle } from "../types"
import { DEFAULT_THEME, getFontCss, getStickerById } from "../stickers"
import { translate } from "../i18nContext"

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

function wrapTextLines(
  text: string,
  maxWidth: number,
  fontFamily: string,
  fontSize: number,
  fontWeight: string,
  fontStyle: string,
): string[] {
  const safeMaxWidth = Math.max(24, maxWidth)
  let measure: (s: string) => number

  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d")
    if (ctx) {
      ctx.font = `${fontStyle} ${fontWeight} ${fontSize}px ${fontFamily}`
      measure = (s) => ctx.measureText(s).width
    } else {
      measure = (s) => s.length * fontSize * 0.56
    }
  } else {
    measure = (s) => s.length * fontSize * 0.56
  }

  const result: string[] = []
  const paragraphs = text.split("\n")

  for (const para of paragraphs) {
    if (!para.trim()) {
      result.push("")
      continue
    }
    const words = para.split(/\s+/)
    let current = ""

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word
      if (measure(candidate) <= safeMaxWidth) {
        current = candidate
        continue
      }

      if (current) {
        result.push(current)
        current = ""
      }

      if (measure(word) <= safeMaxWidth) {
        current = word
      } else {
        // Break overly long words character by character
        let chunk = ""
        for (const ch of word) {
          if (chunk && measure(chunk + ch) > safeMaxWidth) {
            result.push(chunk)
            chunk = ch
          } else {
            chunk += ch
          }
        }
        current = chunk
      }
    }

    if (current) {
      result.push(current)
    }
  }

  return result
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

  const sortedCards = [...cards].sort((a, b) => a.index - b.index)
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
      clipDefs.push(
        `<clipPath id="${clipId}"><rect x="${left}" y="${top}" width="${c.width}" height="${c.height}" rx="${radius}" /></clipPath>`,
      )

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
        const fontWeight = c.font_bold ? "700" : "400"
        const fontStyle = c.font_italic ? "italic" : "normal"
        const textDeco = c.font_underline ? "underline" : "none"
        const textColor = escapeXml(c.text_color || palette.secondaryContent)
        const align = c.text_align || "center"
        const textAnchor = align === "left" ? "start" : align === "right" ? "end" : "middle"
        const textPadX = 12
        const textX =
          align === "left"
            ? left + textPadX
            : align === "right"
              ? left + c.width - textPadX
              : c.x

        const textAreaTop =
          cardType === "image_text" ? top + padInner + (c.height - padInner * 2) * 0.6 : top + padInner
        const textAreaH =
          cardType === "image_text"
            ? (c.height - padInner * 2) * 0.4
            : c.height - padInner * 2
        const textCenterY = textAreaTop + textAreaH / 2

        const lines = wrapTextLines(
          (c.text || "").trim(),
          c.width - textPadX * 2,
          font,
          fontSize,
          fontWeight,
          fontStyle,
        )
        const lineHeight = fontSize * 1.28
        const startY = textCenterY - ((lines.length - 1) * lineHeight) / 2
        const tspans = lines
          .map(
            (line, idx) =>
              `<tspan x="${textX}" y="${startY + idx * lineHeight}">${escapeXml(line)}</tspan>`,
          )
          .join("")

        textMarkup = `<text text-anchor="${textAnchor}" dominant-baseline="central" font-family="${escapeXml(font)}" font-size="${fontSize}" font-weight="${fontWeight}" font-style="${fontStyle}" text-decoration="${textDeco}" fill="${textColor}">${tspans}</text>`
      }

      return `<g opacity="${opacity}">
        <rect x="${left}" y="${top}" width="${c.width}" height="${c.height}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}"${shadowAttr} />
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
