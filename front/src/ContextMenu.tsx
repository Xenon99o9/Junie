import { useEffect } from "react"
import {
  Plus,
  Image as ImageIcon,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Trash2,
  ArrowUp,
  ArrowDown,
  Palette,
} from "lucide-react"
import type { CardType } from "./types"
import { useI18n } from "./i18nContext"

export type ContextMenuState =
  | {
      kind: "map"
      clientX: number
      clientY: number
      worldX: number
      worldY: number
    }
  | {
      kind: "card"
      clientX: number
      clientY: number
      cardId: number
    }

interface ContextMenuProps {
  menu: ContextMenuState
  zoom: number
  onClose: () => void
  onAddCardAt: (cardType: CardType, x: number, y: number) => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onDeleteCard: (cardId: number) => void
  onChangeZIndex: (cardId: number, delta: number) => void
  onCustomizeCard: (cardId: number) => void
}

const MENU_WIDTH = 220
const MENU_HEIGHT = 230

export default function ContextMenu({
  menu,
  zoom,
  onClose,
  onAddCardAt,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onDeleteCard,
  onChangeZIndex,
  onCustomizeCard,
}: ContextMenuProps) {
  const { t } = useI18n()

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose()
      }
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onClose])

  const left = Math.min(menu.clientX, window.innerWidth - MENU_WIDTH - 8)
  const top = Math.min(menu.clientY, window.innerHeight - MENU_HEIGHT - 8)

  const itemClass =
    "flex items-center gap-2.5 w-full px-3 py-2 text-sm text-left rounded-lg hover:bg-base-200 transition-colors"

  return (
    <div
      style={{ left: `${Math.max(8, left)}px`, top: `${Math.max(8, top)}px` }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 w-56 rounded-xl bg-base-100 text-base-content shadow-2xl border border-base-300 p-1.5 space-y-0.5"
    >
      {menu.kind === "map" ? (
        <>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onAddCardAt("text", menu.worldX, menu.worldY)
              onClose()
            }}
          >
            <Plus className="w-4 h-4 text-primary" />
            {t("ctx.newText")}
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onAddCardAt("image", menu.worldX, menu.worldY)
              onClose()
            }}
          >
            <ImageIcon className="w-4 h-4 text-primary" />
            {t("ctx.newImage")}
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onAddCardAt("image_text", menu.worldX, menu.worldY)
              onClose()
            }}
          >
            <ImageIcon className="w-4 h-4 text-secondary" />
            {t("ctx.newImageText")}
          </button>

          <div className="my-1 border-t border-base-300" />

          <div className="px-3 py-1 text-xs font-semibold opacity-60">
            Zoom ({Math.round(zoom * 100)}%)
          </div>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onZoomIn()
              onClose()
            }}
          >
            <ZoomIn className="w-4 h-4" />
            {t("ctx.zoomIn")}
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onZoomOut()
              onClose()
            }}
          >
            <ZoomOut className="w-4 h-4" />
            {t("ctx.zoomOut")}
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onZoomReset()
              onClose()
            }}
          >
            <RotateCcw className="w-4 h-4" />
            {t("ctx.zoomReset")}
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onCustomizeCard(menu.cardId)
              onClose()
            }}
          >
            <Palette className="w-4 h-4 text-primary" />
            {t("ctx.customize")}
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onChangeZIndex(menu.cardId, 1)
              onClose()
            }}
          >
            <ArrowUp className="w-4 h-4" />
            {t("ctx.zUp")}
          </button>
          <button
            type="button"
            className={itemClass}
            onClick={() => {
              onChangeZIndex(menu.cardId, -1)
              onClose()
            }}
          >
            <ArrowDown className="w-4 h-4" />
            {t("ctx.zDown")}
          </button>

          <div className="my-1 border-t border-base-300" />

          <button
            type="button"
            className={`${itemClass} text-error hover:bg-error/10`}
            onClick={() => {
              onDeleteCard(menu.cardId)
              onClose()
            }}
          >
            <Trash2 className="w-4 h-4" />
            {t("ctx.deleteCard")}
          </button>
        </>
      )}
    </div>
  )
}
