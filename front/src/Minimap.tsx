import { useEffect, useState } from "react"
import { ZoomIn, ZoomOut, Maximize2 } from "lucide-react"
import type { Card } from "./types"
import { useI18n } from "./i18nContext"

interface MinimapProps {
  cards: Card[]
  selectedIds: number[]
  camera: { x: number; y: number }
  zoom: number
  onNavigateToWorld: (worldX: number, worldY: number) => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onFitToView: () => void
}

const MAP_W = 176
const MAP_H = 112
const PAD = 160

export default function Minimap({
  cards,
  selectedIds,
  camera,
  zoom,
  onNavigateToWorld,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFitToView,
}: MinimapProps) {
  const { t } = useI18n()
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }))

  useEffect(() => {
    const handleResize = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
    }
    window.addEventListener("resize", handleResize)
    return () => window.removeEventListener("resize", handleResize)
  }, [])

  const viewHalfW = viewport.width / (2 * zoom)
  const viewHalfH = viewport.height / (2 * zoom)
  const viewCenterX = -camera.x / zoom
  const viewCenterY = -camera.y / zoom

  let minX = viewCenterX - viewHalfW
  let maxX = viewCenterX + viewHalfW
  let minY = viewCenterY - viewHalfH
  let maxY = viewCenterY + viewHalfH

  for (const card of cards) {
    minX = Math.min(minX, card.x - card.width / 2)
    maxX = Math.max(maxX, card.x + card.width / 2)
    minY = Math.min(minY, card.y - card.height / 2)
    maxY = Math.max(maxY, card.y + card.height / 2)
  }

  minX -= PAD
  maxX += PAD
  minY -= PAD
  maxY += PAD

  const worldW = Math.max(1, maxX - minX)
  const worldH = Math.max(1, maxY - minY)
  const scale = Math.min(MAP_W / worldW, MAP_H / worldH)
  const offsetX = (MAP_W - worldW * scale) / 2
  const offsetY = (MAP_H - worldH * scale) / 2

  const toMiniX = (wx: number) => (wx - minX) * scale + offsetX
  const toMiniY = (wy: number) => (wy - minY) * scale + offsetY

  const handleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation()
    const rect = e.currentTarget.getBoundingClientRect()
    const clickX = e.clientX - rect.left
    const clickY = e.clientY - rect.top
    const targetWorldX = (clickX - offsetX) / scale + minX
    const targetWorldY = (clickY - offsetY) / scale + minY
    onNavigateToWorld(targetWorldX, targetWorldY)
  }

  const vpLeft = toMiniX(viewCenterX - viewHalfW)
  const vpTop = toMiniY(viewCenterY - viewHalfH)
  const vpWidth = Math.max(8, viewHalfW * 2 * scale)
  const vpHeight = Math.max(6, viewHalfH * 2 * scale)

  return (
    <div
      className="fixed bottom-4 right-4 z-30 flex flex-col gap-1.5 select-none"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        onClick={handleClick}
        title={t("minimap.click")}
        style={{ width: `${MAP_W}px`, height: `${MAP_H}px` }}
        className="relative rounded-xl bg-base-100/90 backdrop-blur border border-base-300 shadow-lg overflow-hidden cursor-crosshair"
      >
        {cards.map((card) => {
          const isSelected = selectedIds.includes(card.id)
          const left = toMiniX(card.x - card.width / 2)
          const top = toMiniY(card.y - card.height / 2)
          const width = Math.max(3, card.width * scale)
          const height = Math.max(3, card.height * scale)
          return (
            <div
              key={card.id}
              style={{
                left: `${left}px`,
                top: `${top}px`,
                width: `${width}px`,
                height: `${height}px`,
                backgroundColor: card.background_color || undefined,
              }}
              className={`absolute rounded-[2px] ${
                isSelected
                  ? "ring-1 ring-primary bg-primary/70"
                  : card.background_color
                    ? ""
                    : "bg-secondary/80"
              }`}
            />
          )
        })}

        <div
          style={{
            left: `${vpLeft}px`,
            top: `${vpTop}px`,
            width: `${vpWidth}px`,
            height: `${vpHeight}px`,
          }}
          className="absolute border-2 border-primary bg-primary/10 rounded-sm pointer-events-none"
        />
      </div>

      <div className="flex items-center justify-between rounded-xl bg-base-100/95 backdrop-blur border border-base-300 shadow-lg px-2 py-1 text-xs">
        <button
          type="button"
          onClick={onZoomOut}
          title={t("minimap.zoomOut")}
          className="btn btn-ghost btn-xs btn-square"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onZoomReset}
          title={t("minimap.zoomReset")}
          className="btn btn-ghost btn-xs font-mono px-1.5"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={onZoomIn}
          title={t("minimap.zoomIn")}
          className="btn btn-ghost btn-xs btn-square"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-4 bg-base-300 mx-0.5" />
        <button
          type="button"
          onClick={onFitToView}
          title={t("minimap.fit")}
          className="btn btn-ghost btn-xs btn-square"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  )
}
