import { useState, useEffect, useCallback } from "react"
import type { CardType, Mode } from "./types"
import type { ConnectionStatus, RemoteParticipant } from "./useCollabSocket"
import TopBar from "./TopBar"
import ToolDock from "./ToolDock"

type ActivePopover = "file" | "share" | "stickers" | null

type Props = {
  readOnly?: boolean
  projectTitle: string
  onRenameProject?: (nextTitle: string) => void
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
  onOpenShortcuts: () => void
  onToggleHistory?: () => void
  historyOpen?: boolean
  onOpenSearch: () => void
  onExportPng: () => void
  onExportSvg: () => void
  onExportJson: () => void
  onImportJson: (file: File) => void
  isImportingJson?: boolean
  onRetourMenu: () => void
  theme: string
  onChangeTheme: (theme: string) => void
  stylePanelOpen: boolean
  onToggleStylePanel: () => void
  undoCount: number
  redoCount: number
  onUndo: () => void
  onRedo: () => void
  shareToken?: string
  collabToken?: string
  collabParticipants?: string[]
  remoteParticipants?: RemoteParticipant[]
  followingChannel?: string | null
  onToggleFollow?: (channel: string) => void
  collabConnected?: boolean
  collabStatus?: ConnectionStatus
  onSelectParticipant?: (name: string) => void
}

const ToolBar = ({
  readOnly = false,
  projectTitle,
  onRenameProject,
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
  onOpenShortcuts,
  onToggleHistory,
  historyOpen,
  onOpenSearch,
  onExportPng,
  onExportSvg,
  onExportJson,
  onImportJson,
  isImportingJson = false,
  onRetourMenu,
  theme,
  onChangeTheme,
  stylePanelOpen,
  onToggleStylePanel,
  undoCount,
  redoCount,
  onUndo,
  onRedo,
  shareToken,
  collabToken,
  collabParticipants = [],
  remoteParticipants = [],
  followingChannel = null,
  onToggleFollow,
  collabConnected = false,
  collabStatus = "disconnected",
  onSelectParticipant,
}: Props) => {
  const [activePopover, setActivePopover] = useState<ActivePopover>(null)

  const closePopovers = useCallback(() => {
    setActivePopover(null)
  }, [])

  const togglePopover = useCallback((target: Exclude<ActivePopover, null>) => {
    setActivePopover((prev) => (prev === target ? null : target))
  }, [])

  // Close open popovers on outside pointerdown or Escape key
  useEffect(() => {
    if (!activePopover) return

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (
        target instanceof Element &&
        target.closest(`[data-toolbar-popover="${activePopover}"]`)
      ) {
        return
      }
      setActivePopover(null)
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation()
        setActivePopover(null)
      }
    }

    window.addEventListener("pointerdown", handlePointerDown, true)
    window.addEventListener("keydown", handleKeyDown, true)
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true)
      window.removeEventListener("keydown", handleKeyDown, true)
    }
  }, [activePopover])

  return (
    <>
      <TopBar
        readOnly={readOnly}
        projectTitle={projectTitle}
        onRenameProject={onRenameProject}
        onRetourMenu={onRetourMenu}
        theme={theme}
        onChangeTheme={onChangeTheme}
        stylePanelOpen={stylePanelOpen}
        onToggleStylePanel={onToggleStylePanel}
        collapsed={collapsed}
        onToggleCollapsed={onToggleCollapsed}
        onOpenShortcuts={onOpenShortcuts}
        onToggleHistory={onToggleHistory}
        historyOpen={historyOpen}
        onExportPng={onExportPng}
        onExportSvg={onExportSvg}
        onExportJson={onExportJson}
        onImportJson={onImportJson}
        isImportingJson={isImportingJson}
        shareToken={shareToken}
        collabToken={collabToken}
        collabParticipants={collabParticipants}
        remoteParticipants={remoteParticipants}
        followingChannel={followingChannel}
        onToggleFollow={onToggleFollow}
        collabConnected={collabConnected}
        collabStatus={collabStatus}
        onSelectParticipant={onSelectParticipant}
        fileMenuOpen={activePopover === "file"}
        shareMenuOpen={activePopover === "share"}
        onToggleFileMenu={() => togglePopover("file")}
        onToggleShareMenu={() => togglePopover("share")}
        onClosePopovers={closePopovers}
      />

      <ToolDock
        readOnly={readOnly}
        addCard={addCard}
        onAddSticker={onAddSticker}
        mode={mode}
        setMode={setMode}
        clearSelection={clearSelection}
        selectedCount={selectedCount}
        onDuplicateSelected={onDuplicateSelected}
        snapToGrid={snapToGrid}
        onToggleSnapToGrid={onToggleSnapToGrid}
        collapsed={collapsed}
        onToggleCollapsed={onToggleCollapsed}
        stickersOpen={activePopover === "stickers"}
        onToggleStickers={() => togglePopover("stickers")}
        onCloseStickers={closePopovers}
        undoCount={undoCount}
        redoCount={redoCount}
        onUndo={onUndo}
        onRedo={onRedo}
        onOpenSearch={onOpenSearch}
        onOpenShortcuts={onOpenShortcuts}
      />
    </>
  )
}

export { TopBar, ToolDock }
export default ToolBar
