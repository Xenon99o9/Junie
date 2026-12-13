import type { ArrowMode, Card, Projet, Side, Wire, WireStyle } from "../types"
import { getFontCss } from "../stickers"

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

export function buildBoardSvg(project: Projet, cards: Card[], wires: Wire[]): {
  svg: string
  width: number
  height: number
} {
  const pad = 64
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
  const vw = Math.max(200, maxX - minX + pad * 2)
  const vh = Math.max(200, maxY - minY + pad * 2)

  const bgColor = project.background_color || "#eceff4"
  const defaultWireColor = project.wire_color || "#5e81ac"
  const defaultWireStyle: WireStyle = project.wire_style || "curved"
  const cardsById = new globalThis.Map(cards.map((c) => [c.id, c]))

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
            <rect x="${-(label.length * 4 + 12)}" y="-12" width="${label.length * 8 + 24}" height="24" rx="12" fill="#ffffff" stroke="#cbd5e1" stroke-width="1.5" />
            <text text-anchor="middle" dominant-baseline="central" font-family="ui-sans-serif, system-ui, sans-serif" font-size="12" font-weight="600" fill="#1e293b">${escapeXml(label)}</text>
          </g>`
        : ""
      return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${strokeW}" stroke-linecap="round"${dash}${mEnd}${mStart} />${labelSvg}`
    })
    .join("\n")

  const sortedCards = [...cards].sort((a, b) => a.index - b.index)
  const cardMarkup = sortedCards
    .map((c) => {
      const left = c.x - c.width / 2
      const top = c.y - c.height / 2
      const radius = c.border_radius ?? 12
      const fill = escapeXml(c.background_color || "#e5e9f0")
      const stroke = escapeXml(c.border_color || "#94a3b8")
      const strokeW = c.border_width ?? 2
      const opacity = c.opacity ?? 1
      const font = escapeXml(getFontCss(c.font_family))
      const fontSize = c.font_size ?? 16
      const fontWeight = c.font_bold ? "700" : "400"
      const fontStyle = c.font_italic ? "italic" : "normal"
      const textDeco = c.font_underline ? "underline" : "none"
      const textColor = escapeXml(c.text_color || "#1e293b")
      const align = c.text_align || "center"
      const textAnchor = align === "left" ? "start" : align === "right" ? "end" : "middle"
      const textX = align === "left" ? left + 12 : align === "right" ? left + c.width - 12 : c.x

      const bodyText =
        c.card_type === "sticker"
          ? `[${c.sticker_name || "sticker"}]`
          : (c.text || "").trim()

      const lines = bodyText.split("\n")
      const lineHeight = fontSize * 1.25
      const startY = c.y - ((lines.length - 1) * lineHeight) / 2
      const tspans = lines
        .map(
          (line, idx) =>
            `<tspan x="${textX}" y="${startY + idx * lineHeight}">${escapeXml(line)}</tspan>`,
        )
        .join("")

      return `<g opacity="${opacity}">
        <rect x="${left}" y="${top}" width="${c.width}" height="${c.height}" rx="${radius}" fill="${fill}" stroke="${stroke}" stroke-width="${strokeW}" />
        ${
          bodyText
            ? `<text text-anchor="${textAnchor}" dominant-baseline="central" font-family="${font}" font-size="${fontSize}" font-weight="${fontWeight}" font-style="${fontStyle}" text-decoration="${textDeco}" fill="${textColor}">${tspans}</text>`
            : ""
        }
      </g>`
    })
    .join("\n")

  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(vw)}" height="${Math.round(vh)}" viewBox="${vx} ${vy} ${vw} ${vh}">
  <defs>${markerDefs}</defs>
  <rect x="${vx}" y="${vy}" width="${vw}" height="${vh}" fill="${escapeXml(bgColor)}" />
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

export function exportBoardAsSvg(project: Projet, cards: Card[], wires: Wire[]) {
  const { svg } = buildBoardSvg(project, cards, wires)
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
  triggerDownload(blob, `${slugifyTitle(project.title)}.svg`)
}

export async function exportBoardAsPng(project: Projet, cards: Card[], wires: Wire[]) {
  const { svg, width, height } = buildBoardSvg(project, cards, wires)
  const svgBlob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
  const url = URL.createObjectURL(svgBlob)
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error("Impossible de convertir le canevas en PNG."))
      img.src = url
    })
    const scale = 2
    const canvas = document.createElement("canvas")
    canvas.width = width * scale
    canvas.height = height * scale
    const ctx = canvas.getContext("2d")
    if (!ctx) throw new Error("Contexte canvas indisponible.")
    ctx.scale(scale, scale)
    ctx.drawImage(img, 0, 0, width, height)
    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), "image/png"),
    )
    if (!pngBlob) throw new Error("Échec de génération du PNG.")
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
    throw new Error("Fichier JSON Junie invalide (tableau 'cards' manquant).")
  }
  return {
    cards: parsed.cards as Partial<Card>[],
    wires: Array.isArray(parsed.wires) ? (parsed.wires as Partial<Wire>[]) : [],
  }
}
