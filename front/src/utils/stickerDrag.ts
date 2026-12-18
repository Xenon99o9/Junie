import type React from "react"

export const STICKER_DND_MIME = "application/x-junie-sticker"

export type StickerDragPayload = {
  stickerId: string
  defaultColor: string
}

export function startStickerDrag(
  event: React.DragEvent<HTMLElement>,
  stickerId: string,
  defaultColor: string,
) {
  const payload: StickerDragPayload = { stickerId, defaultColor }
  event.dataTransfer.setData(STICKER_DND_MIME, JSON.stringify(payload))
  event.dataTransfer.setData("text/plain", stickerId)
  event.dataTransfer.effectAllowed = "copy"

  const sourceSvg = event.currentTarget.querySelector("svg")
  if (sourceSvg && typeof document !== "undefined") {
    const ghost = document.createElement("div")
    ghost.style.position = "fixed"
    ghost.style.top = "-9999px"
    ghost.style.left = "-9999px"
    ghost.style.width = "84px"
    ghost.style.height = "84px"
    ghost.style.display = "flex"
    ghost.style.alignItems = "center"
    ghost.style.justifyContent = "center"
    ghost.style.pointerEvents = "none"
    ghost.style.userSelect = "none"

    const svgClone = sourceSvg.cloneNode(true) as SVGSVGElement
    svgClone.setAttribute("width", "68")
    svgClone.setAttribute("height", "68")
    svgClone.style.width = "68px"
    svgClone.style.height = "68px"
    svgClone.style.color = defaultColor
    svgClone.style.filter = "drop-shadow(0 6px 14px rgba(15, 23, 42, 0.28))"

    ghost.appendChild(svgClone)
    document.body.appendChild(ghost)
    event.dataTransfer.setDragImage(ghost, 42, 42)

    window.setTimeout(() => {
      ghost.remove()
    }, 0)
  }
}

export function hasStickerDragData(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false
  return Array.from(dataTransfer.types).includes(STICKER_DND_MIME)
}

export function parseStickerDragData(dataTransfer: DataTransfer | null): StickerDragPayload | null {
  if (!dataTransfer) return null
  const raw = dataTransfer.getData(STICKER_DND_MIME)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<StickerDragPayload>
    if (typeof parsed.stickerId === "string" && typeof parsed.defaultColor === "string") {
      return { stickerId: parsed.stickerId, defaultColor: parsed.defaultColor }
    }
    return null
  } catch {
    return null
  }
}
