import { useEffect } from "react"
import {
  Plus,
  Frame,
  Image as ImageIcon,
  ZoomIn,
  ZoomOut,
  RotateCcw,
  Trash2,
  ArrowUp,
  ArrowDown,
  Palette,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
} from "lucide-react"
import type { CardType } from "./types"
import type { AlignAction, DistributeAction } from "./utils/alignCards"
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
  selectedCount: number
  readOnly?: boolean
  onClose: () => void
  onAddCardAt: (cardType: CardType, x: number, y: number) => void
  onZoomIn: () => void
  onZoomOut: () => void
  onZoomReset: () => void
  onDeleteCard: (cardId: number) => void
  onChangeZIndex: (cardId: number, delta: number) => void
  onCustomizeCard: (cardId: number) => void
  onAlignCards: (action: AlignAction) => void
  onDistributeCards: (action: DistributeAction) => void
}

const MENU_WIDTH = 220
const MENU_HEIGHT = 230

export default function ContextMenu({
  menu,
  zoom,
  selectedCount,
  readOnly = false,
  onClose,
  onAddCardAt,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onDeleteCard,
  onChangeZIndex,
  onCustomizeCard,
  onAlignCards,
  onDistributeCards,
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

  const estimatedHeight =
    menu.kind === "card" && selectedCount >= 3
      ? 340
      : menu.kind === "card" && selectedCount >= 2
        ? 290
        : MENU_HEIGHT
  const left = Math.min(menu.clientX, window.innerWidth - MENU_WIDTH - 8)
  const top = Math.min(menu.clientY, window.innerHeight - estimatedHeight - 8)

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
          {!readOnly && (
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
              <button
                type="button"
                className={itemClass}
                onClick={() => {
                  onAddCardAt("frame", menu.worldX, menu.worldY)
                  onClose()
                }}
              >
                <Frame className="w-4 h-4 text-accent" />
                {t("ctx.newFrame")}
              </button>

              <div className="my-1 border-t border-base-300" />
            </>
          )}

          <div className="px-3 py-1 text-xs font-semibold opacity-60">
            {t("ctx.zoomLabel", { percent: Math.round(zoom * 100) })}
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

          {selectedCount >= 2 && (
            <>
              <div className="my-1 border-t border-base-300" />
              <div className="px-2 py-1 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide opacity-60">
                  {t("style.alignTitle")} ({selectedCount})
                </div>
                <div className="grid grid-cols-6 gap-1">
                  {(
                    [
                      { action: "left", icon: AlignStartVertical, label: t("style.alignLeft") },
                      { action: "center-h", icon: AlignCenterVertical, label: t("style.alignCenterH") },
                      { action: "right", icon: AlignEndVertical, label: t("style.alignRight") },
                      { action: "top", icon: AlignStartHorizontal, label: t("style.alignTop") },
                      { action: "center-v", icon: AlignCenterHorizontal, label: t("style.alignCenterV") },
                      { action: "bottom", icon: AlignEndHorizontal, label: t("style.alignBottom") },
                    ] as { action: AlignAction; icon: typeof AlignStartVertical; label: string }[]
                  ).map(({ action, icon: Icon, label }) => (
                    <button
                      key={action}
                      type="button"
                      title={label}
                      aria-label={label}
                      onClick={() => {
                        onAlignCards(action)
                        onClose()
                      }}
                      className="btn btn-xs btn-ghost px-1"
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
                {selectedCount >= 3 && (
                  <div className="grid grid-cols-2 gap-1 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        onDistributeCards("horizontal")
                        onClose()
                      }}
                      className="btn btn-xs btn-ghost gap-1 justify-start"
                    >
                      <AlignHorizontalSpaceAround className="w-3.5 h-3.5" />
                      <span className="truncate text-[11px]">{t("style.distributeH")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDistributeCards("vertical")
                        onClose()
                      }}
                      className="btn btn-xs btn-ghost gap-1 justify-start"
                    >
                      <AlignVerticalSpaceAround className="w-3.5 h-3.5" />
                      <span className="truncate text-[11px]">{t("style.distributeV")}</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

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
