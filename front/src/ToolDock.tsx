import { useState, type ReactNode } from "react"
import {
  Copy,
  Frame,
  HelpCircle,
  Image as ImageIcon,
  ImagePlus,
  Magnet,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Redo2,
  Search,
  Sparkles,
  Type,
  Undo2,
  Waypoints,
  X,
} from "lucide-react"
import type { CardType, Mode } from "./types"
import { useI18n } from "./i18nContext"
import StickerGrid from "./StickerGrid"

export type ToolDockProps = {
  readOnly?: boolean
  addCard: (cardType?: CardType) => void
  onAddSticker: (stickerId: string, defaultColor: string) => void
  mode: Mode
  setMode: (mode: Mode) => void
  clearSelection: () => void
  selectedCount: number
  onDuplicateSelected: () => void
  snapToGrid: boolean
  onToggleSnapToGrid: () => void
  collapsed: boolean
  onToggleCollapsed: () => void
  stickersOpen: boolean
  onToggleStickers: () => void
  onCloseStickers: () => void
  undoCount: number
  redoCount: number
  onUndo: () => void
  onRedo: () => void
  onOpenSearch: () => void
  onOpenShortcuts: () => void
}

function DockButton({
  icon,
  label,
  shortcut,
  active = false,
  activeTone = "primary",
  badge,
  disabled = false,
  onClick,
  ariaExpanded,
}: {
  icon: ReactNode
  label: string
  shortcut?: string
  active?: boolean
  activeTone?: "primary" | "accent"
  badge?: number
  disabled?: boolean
  onClick: () => void
  ariaExpanded?: boolean
}) {
  const activeClass =
    activeTone === "accent"
      ? "btn-accent shadow-sm"
      : "btn-primary shadow-sm"

  return (
    <div className="relative group shrink-0">
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        aria-label={shortcut ? `${label} (${shortcut})` : label}
        aria-pressed={active}
        aria-expanded={ariaExpanded}
        className={`relative btn btn-sm btn-square rounded-xl transition-all disabled:opacity-35 disabled:cursor-not-allowed ${
          active ? activeClass : "btn-ghost text-base-content"
        }`}
      >
        {icon}
        {badge !== undefined && badge > 0 && (
          <span className="absolute -top-1 -right-1 min-w-4 h-4 px-1 rounded-full bg-primary text-primary-content text-[10px] font-bold flex items-center justify-center leading-none shadow-xs">
            {badge}
          </span>
        )}
      </button>

      <div
        role="tooltip"
        className="pointer-events-none hidden md:flex opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute left-full ml-3 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-lg bg-base-content text-base-100 px-2.5 py-1 text-xs font-medium shadow-xl items-center gap-1.5 z-50"
      >
        <span>{label}</span>
        {shortcut && (
          <kbd className="px-1.5 py-0.5 rounded bg-base-100/20 text-[10px] font-mono leading-none">
            {shortcut}
          </kbd>
        )}
      </div>
    </div>
  )
}

export default function ToolDock({
  readOnly = false,
  addCard,
  onAddSticker,
  mode,
  setMode,
  clearSelection,
  selectedCount,
  onDuplicateSelected,
  snapToGrid,
  onToggleSnapToGrid,
  collapsed,
  onToggleCollapsed,
  stickersOpen,
  onToggleStickers,
  onCloseStickers,
  undoCount,
  redoCount,
  onUndo,
  onRedo,
  onOpenSearch,
  onOpenShortcuts,
}: ToolDockProps) {
  const { t } = useI18n()
  const [draggingSticker, setDraggingSticker] = useState(false)

  const toggleConnectMode = () => {
    if (mode === "connect") {
      setMode("select")
    } else {
      setMode("connect")
      clearSelection()
    }
  }

  return (
    <>
      {/* Floating Left-Center Tool Dock (desktop) / Compact Bottom Horizontal Bar (mobile) */}
      {collapsed ? (
        <div
          className="fixed bottom-3 left-3 md:top-1/2 md:bottom-auto md:-translate-y-1/2 z-30 rounded-2xl bg-base-100/95 backdrop-blur-md border border-base-300/80 shadow-lg p-1 select-none"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <DockButton
            icon={<PanelLeftOpen className="w-4 h-4" />}
            label={t("toolbar.showDock")}
            shortcut="H"
            onClick={onToggleCollapsed}
          />
        </div>
      ) : (
        <aside
          aria-label={t("toolbar.tools")}
          className="fixed bottom-3 left-1/2 -translate-x-1/2 max-w-[calc(100vw-1rem)] z-30 flex flex-row items-center gap-1 overflow-x-auto rounded-2xl bg-base-100/95 backdrop-blur-md border border-base-300/80 text-base-content shadow-xl p-1.5 select-none md:left-3 md:translate-x-0 md:top-1/2 md:bottom-auto md:-translate-y-1/2 md:flex-col md:overflow-visible md:max-w-none"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {/* Mode tools */}
          <DockButton
            icon={<MousePointer2 className="w-4 h-4" />}
            label={t("toolbar.select")}
            shortcut="V"
            active={mode === "select"}
            onClick={() => setMode("select")}
          />

          <div className="w-px h-6 mx-0.5 shrink-0 bg-base-300 md:w-6 md:h-px md:mx-0 md:my-0.5" />

          {/* Creation tools */}
          <DockButton
            icon={<Type className="w-4 h-4" />}
            label={t("toolbar.addText")}
            shortcut="N"
            disabled={readOnly}
            onClick={() => addCard("text")}
          />
          <DockButton
            icon={<ImageIcon className="w-4 h-4" />}
            label={t("toolbar.addImage")}
            shortcut="I"
            disabled={readOnly}
            onClick={() => addCard("image")}
          />
          <DockButton
            icon={<ImagePlus className="w-4 h-4" />}
            label={t("toolbar.addImageText")}
            disabled={readOnly}
            onClick={() => addCard("image_text")}
          />

          {/* Stickers popover trigger */}
          <DockButton
            icon={<Frame className="w-4 h-4" />}
            label={t("toolbar.addFrame")}
            disabled={readOnly}
            onClick={() => addCard("frame")}
          />

          <div className="relative shrink-0" data-toolbar-popover="stickers">
            <DockButton
              icon={<Sparkles className="w-4 h-4" />}
              label={t("toolbar.stickers")}
              active={!readOnly && stickersOpen}
              activeTone="accent"
              ariaExpanded={!readOnly && stickersOpen}
              disabled={readOnly}
              onClick={onToggleStickers}
            />
          </div>

          <div className="w-px h-6 mx-0.5 shrink-0 bg-base-300 md:w-6 md:h-px md:mx-0 md:my-0.5" />

          {/* Connect & Grid */}
          <DockButton
            icon={<Waypoints className="w-4 h-4" />}
            label={mode === "connect" ? t("toolbar.connectActive") : t("toolbar.connect")}
            shortcut="C"
            active={!readOnly && mode === "connect"}
            activeTone="accent"
            disabled={readOnly}
            onClick={toggleConnectMode}
          />
          <DockButton
            icon={<Magnet className="w-4 h-4" />}
            label={`${t("toolbar.grid")} (20px)`}
            shortcut="G"
            active={!readOnly && snapToGrid}
            disabled={readOnly}
            onClick={onToggleSnapToGrid}
          />

          {!readOnly && selectedCount > 0 && (
            <>
              <div className="w-px h-6 mx-0.5 shrink-0 bg-base-300 md:w-6 md:h-px md:mx-0 md:my-0.5" />
              <DockButton
                icon={<Copy className="w-4 h-4" />}
                label={t("toolbar.duplicate")}
                shortcut="Ctrl+D"
                badge={selectedCount}
                onClick={onDuplicateSelected}
              />
            </>
          )}

          {/* Mobile-only inline secondary controls & collapse toggle */}
          <div className="flex md:hidden items-center gap-1 shrink-0">
            <div className="w-px h-6 mx-0.5 bg-base-300 shrink-0" />
            <DockButton
              icon={<Undo2 className="w-4 h-4" />}
              label={t("toolbar.undo")}
              disabled={readOnly || undoCount === 0}
              onClick={onUndo}
            />
            <DockButton
              icon={<Redo2 className="w-4 h-4" />}
              label={t("toolbar.redo")}
              disabled={readOnly || redoCount === 0}
              onClick={onRedo}
            />
            <DockButton
              icon={<Search className="w-4 h-4" />}
              label={t("toolbar.search")}
              onClick={onOpenSearch}
            />
            <DockButton
              icon={<HelpCircle className="w-4 h-4" />}
              label={t("toolbar.shortcuts")}
              onClick={onOpenShortcuts}
            />
            <DockButton
              icon={<PanelLeftClose className="w-4 h-4" />}
              label={t("toolbar.hideDock")}
              onClick={onToggleCollapsed}
            />
          </div>
        </aside>
      )}

      {/* Stickers popover rendered outside the scrollable dock to avoid clipping on mobile */}
      {!collapsed && !readOnly && stickersOpen && (
        <div
          role="dialog"
          aria-label={t("toolbar.stickers")}
          data-toolbar-popover="stickers"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={`fixed inset-x-3 bottom-16 max-h-[50vh] overflow-y-auto md:inset-x-auto md:bottom-auto md:left-16 md:top-1/2 md:-translate-y-1/2 md:w-72 md:max-h-none md:overflow-visible rounded-2xl bg-base-100 text-base-content border border-base-300 shadow-2xl p-3 space-y-2.5 z-50 transition-opacity ${
            draggingSticker ? "opacity-35 pointer-events-none" : "opacity-100"
          }`}
        >
          <div className="flex items-center justify-between border-b border-base-300 pb-2">
            <span className="text-xs font-bold uppercase tracking-wide flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-accent" />
              {t("toolbar.stickers")}
            </span>
            <button
              type="button"
              onClick={onCloseStickers}
              aria-label={t("common.close")}
              className="btn btn-ghost btn-xs btn-circle"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <StickerGrid
            hint={t("toolbar.stickerHint")}
            onAddSticker={(stickerId, defaultColor) => {
              onAddSticker(stickerId, defaultColor)
              onCloseStickers()
            }}
            onStickerDragStart={() => setDraggingSticker(true)}
            onStickerDragEnd={() => {
              setDraggingSticker(false)
              onCloseStickers()
            }}
          />
        </div>
      )}

      {/* Discreet Bottom-Left Secondary Controls (desktop): Undo / Redo / Search / Help */}
      <div
        className="hidden md:flex fixed bottom-3 left-3 z-30 items-center gap-0.5 rounded-xl bg-base-100/95 backdrop-blur-md border border-base-300/80 text-base-content shadow-lg p-1 select-none"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          disabled={readOnly || undoCount === 0}
          onClick={onUndo}
          title={`${t("toolbar.undo")} (Ctrl+Z)`}
          aria-label={`${t("toolbar.undo")} (Ctrl+Z)`}
          className="btn btn-ghost btn-xs btn-square rounded-lg disabled:opacity-35"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          disabled={readOnly || redoCount === 0}
          onClick={onRedo}
          title={`${t("toolbar.redo")} (Ctrl+Y)`}
          aria-label={`${t("toolbar.redo")} (Ctrl+Y)`}
          className="btn btn-ghost btn-xs btn-square rounded-lg disabled:opacity-35"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>

        <div className="w-px h-4 bg-base-300 mx-0.5" />

        <button
          type="button"
          onClick={onOpenSearch}
          title={t("toolbar.search")}
          aria-label={t("toolbar.search")}
          className="btn btn-ghost btn-xs btn-square rounded-lg"
        >
          <Search className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onOpenShortcuts}
          title={`${t("toolbar.shortcuts")} (?)`}
          aria-label={`${t("toolbar.shortcuts")} (?)`}
          className="btn btn-ghost btn-xs btn-square rounded-lg"
        >
          <HelpCircle className="w-3.5 h-3.5" />
        </button>
      </div>
    </>
  )
}
