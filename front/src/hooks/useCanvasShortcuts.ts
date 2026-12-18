import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react"
import type { ToastItem } from "../ToastAndDialog"
import type { Card, CardType, Mode, Wire } from "../types"
import { translate } from "../i18nContext"

type CameraCommandKind = "zoom_in" | "zoom_out" | "zoom_reset" | "fit"

type UseCanvasShortcutsOptions = {
  enabled: boolean
  readOnly?: boolean
  cards: Card[]
  wires: Wire[]
  selectedIds: number[]
  selectedWire: number | null
  mode: Mode
  snapToGrid: boolean
  shortcutsOpen: boolean
  searchOpen: boolean
  stylePanelOpen: boolean
  mouseWorldPosRef: MutableRefObject<{ x: number; y: number } | null>
  viewportCenterRef: MutableRefObject<(() => { x: number; y: number }) | null>
  setSelectedIds: Dispatch<SetStateAction<number[]>>
  setSelectedWire: Dispatch<SetStateAction<number | null>>
  setMode: Dispatch<SetStateAction<Mode>>
  setSnapToGrid: Dispatch<SetStateAction<boolean>>
  setShortcutsOpen: Dispatch<SetStateAction<boolean>>
  setSearchOpen: Dispatch<SetStateAction<boolean>>
  setStylePanelOpen: Dispatch<SetStateAction<boolean>>
  setToolbarCollapsed: Dispatch<SetStateAction<boolean>>
  handleUndo: () => void
  handleRedo: () => void
  copySelectedCards: () => void
  hasClipboardCards: () => boolean
  pasteClipboard: (targetWorldPos?: { x: number; y: number } | null) => Promise<void>
  addImageCardsFromFiles: (files: File[], coords?: { x: number; y: number }) => Promise<void>
  onMindmapTab: (cardId: number) => Promise<void>
  onMindmapEnter: (cardId: number) => Promise<void>
  duplicateSelectedCards: () => Promise<void>
  removeCard: (id: number) => Promise<void>
  removeWire: (id: number) => Promise<void>
  addCard: (cardType?: CardType, position?: { x: number; y: number }) => Promise<void>
  updateCardsPositions: (positions: { id: number; x: number; y: number }[]) => void
  saveCardsPositions: (
    nextPositions: { id: number; x: number; y: number }[],
    previousPositions: { id: number; x: number; y: number }[],
  ) => void
  triggerCameraCommand: (kind: CameraCommandKind) => void
  pushToast: (message: string, kind?: ToastItem["kind"]) => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  )
}

export function useCanvasShortcuts({
  enabled,
  readOnly = false,
  cards,
  wires,
  selectedIds,
  selectedWire,
  mode,
  snapToGrid,
  shortcutsOpen,
  searchOpen,
  stylePanelOpen,
  mouseWorldPosRef,
  viewportCenterRef,
  setSelectedIds,
  setSelectedWire,
  setMode,
  setSnapToGrid,
  setShortcutsOpen,
  setSearchOpen,
  setStylePanelOpen,
  setToolbarCollapsed,
  handleUndo,
  handleRedo,
  copySelectedCards,
  hasClipboardCards,
  pasteClipboard,
  addImageCardsFromFiles,
  onMindmapTab,
  onMindmapEnter,
  duplicateSelectedCards,
  removeCard,
  removeWire,
  addCard,
  updateCardsPositions,
  saveCardsPositions,
  triggerCameraCommand,
  pushToast,
}: UseCanvasShortcutsOptions) {
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {})
  const pasteHandlerRef = useRef<(event: ClipboardEvent) => void>(() => {})

  useEffect(() => {
    keyHandlerRef.current = (event: KeyboardEvent) => {
      if (isEditableTarget(event.target)) {
        return
      }

      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()

      if (mod && key === "f") {
        event.preventDefault()
        setSearchOpen(true)
      } else if (mod && key === "a") {
        event.preventDefault()
        setSelectedIds(cards.map((c) => c.id))
        setSelectedWire(null)
      } else if (mod && key === "z" && !event.shiftKey) {
        if (readOnly) return
        event.preventDefault()
        handleUndo()
      } else if ((mod && key === "y") || (mod && key === "z" && event.shiftKey)) {
        if (readOnly) return
        event.preventDefault()
        handleRedo()
      } else if (mod && key === "c" && selectedIds.length > 0) {
        if (readOnly) return
        const nativeSelection = window.getSelection()?.toString()
        if (!nativeSelection) {
          event.preventDefault()
          copySelectedCards()
        }
      } else if (mod && key === "d" && selectedIds.length > 0) {
        if (readOnly) return
        event.preventDefault()
        void duplicateSelectedCards()
      } else if (!mod && !event.altKey && event.key === "Tab" && selectedIds.length === 1) {
        if (readOnly) return
        event.preventDefault()
        void onMindmapTab(selectedIds[0])
      } else if (
        !mod &&
        !event.altKey &&
        !event.shiftKey &&
        event.key === "Enter" &&
        selectedIds.length === 1
      ) {
        if (readOnly) return
        const hasParent = wires.some((w) => w.toId === selectedIds[0])
        if (hasParent) {
          event.preventDefault()
          void onMindmapEnter(selectedIds[0])
        }
      } else if (event.key === "Delete" || event.key === "Backspace") {
        if (readOnly) return
        if (selectedWire !== null) {
          event.preventDefault()
          void removeWire(selectedWire)
        } else if (selectedIds.length > 0) {
          event.preventDefault()
          const toDelete = [...selectedIds]
          for (const id of toDelete) {
            void removeCard(id)
          }
        }
      } else if (event.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false)
        } else if (searchOpen) {
          setSearchOpen(false)
        } else if (mode === "connect") {
          setMode("select")
        } else if (selectedIds.length > 0 || selectedWire !== null) {
          setSelectedIds([])
          setSelectedWire(null)
        } else if (stylePanelOpen) {
          setStylePanelOpen(false)
        }
      } else if (!mod && !event.altKey) {
        if (key === "c") {
          if (readOnly) return
          event.preventDefault()
          const next = mode === "connect" ? "select" : "connect"
          setMode(next)
          if (next === "connect") {
            setSelectedIds([])
          }
        } else if (key === "v") {
          event.preventDefault()
          if (mode !== "select") {
            setMode("select")
          }
        } else if (key === "n") {
          if (readOnly) return
          event.preventDefault()
          void addCard("text")
        } else if (key === "i") {
          if (readOnly) return
          event.preventDefault()
          void addCard("image")
        } else if (key === "g") {
          if (readOnly) return
          event.preventDefault()
          const next = !snapToGrid
          setSnapToGrid(next)
          pushToast(
            translate(next ? "toast.gridSnapOn" : "toast.gridSnapOff"),
            "info",
          )
        } else if (key === "p") {
          if (readOnly) return
          event.preventDefault()
          setStylePanelOpen((prev) => !prev)
        } else if (key === "h") {
          event.preventDefault()
          setToolbarCollapsed((prev) => !prev)
        } else if (event.key === "?") {
          event.preventDefault()
          setShortcutsOpen((prev) => !prev)
        } else if (key === "f") {
          event.preventDefault()
          triggerCameraCommand("fit")
        } else if (event.key === "+" || event.key === "=") {
          event.preventDefault()
          triggerCameraCommand("zoom_in")
        } else if (event.key === "-") {
          event.preventDefault()
          triggerCameraCommand("zoom_out")
        } else if (event.key === "0") {
          event.preventDefault()
          triggerCameraCommand("zoom_reset")
        } else if (
          !readOnly &&
          selectedIds.length > 0 &&
          ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)
        ) {
          event.preventDefault()
          const step = snapToGrid ? 20 : event.shiftKey ? 1 : 10
          const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0
          const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0
          const moving = cards.filter((c) => selectedIds.includes(c.id))
          if (moving.length > 0) {
            const prevPositions = moving.map((c) => ({ id: c.id, x: c.x, y: c.y }))
            const nextPositions = moving.map((c) => ({
              id: c.id,
              x: c.x + dx,
              y: c.y + dy,
            }))
            updateCardsPositions(nextPositions)
            saveCardsPositions(nextPositions, prevPositions)
          }
        }
      }
    }
  })

  useEffect(() => {
    pasteHandlerRef.current = (event: ClipboardEvent) => {
      if (readOnly || isEditableTarget(event.target)) {
        return
      }
      const clipboardData = event.clipboardData
      const imageFiles: File[] = []
      if (clipboardData) {
        if (clipboardData.items && clipboardData.items.length > 0) {
          for (const item of Array.from(clipboardData.items)) {
            if (item.kind === "file" && item.type.startsWith("image/")) {
              const file = item.getAsFile()
              if (file) imageFiles.push(file)
            }
          }
        }
        if (imageFiles.length === 0 && clipboardData.files && clipboardData.files.length > 0) {
          for (const file of Array.from(clipboardData.files)) {
            if (file.type.startsWith("image/")) {
              imageFiles.push(file)
            }
          }
        }
      }

      if (imageFiles.length > 0) {
        event.preventDefault()
        const coords = mouseWorldPosRef.current ?? viewportCenterRef.current?.() ?? { x: 0, y: 0 }
        void addImageCardsFromFiles(imageFiles, coords)
        return
      }

      if (hasClipboardCards()) {
        event.preventDefault()
        void pasteClipboard(mouseWorldPosRef.current)
      }
    }
  })

  useEffect(() => {
    if (!enabled) return
    const onKeyDown = (event: KeyboardEvent) => keyHandlerRef.current(event)
    const onPaste = (event: ClipboardEvent) => pasteHandlerRef.current(event)
    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("paste", onPaste)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("paste", onPaste)
    }
  }, [enabled])
}
