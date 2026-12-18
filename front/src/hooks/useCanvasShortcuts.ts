import { useEffect, useRef, type Dispatch, type SetStateAction } from "react"
import type { ToastItem } from "../ToastAndDialog"
import type { Card, CardType, Mode } from "../types"

type CameraCommandKind = "zoom_in" | "zoom_out" | "zoom_reset" | "fit"

type UseCanvasShortcutsOptions = {
  enabled: boolean
  cards: Card[]
  selectedIds: number[]
  selectedWire: number | null
  mode: Mode
  snapToGrid: boolean
  shortcutsOpen: boolean
  searchOpen: boolean
  stylePanelOpen: boolean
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

export function useCanvasShortcuts({
  enabled,
  cards,
  selectedIds,
  selectedWire,
  mode,
  snapToGrid,
  shortcutsOpen,
  searchOpen,
  stylePanelOpen,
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

  useEffect(() => {
    keyHandlerRef.current = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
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
        event.preventDefault()
        handleUndo()
      } else if ((mod && key === "y") || (mod && key === "z" && event.shiftKey)) {
        event.preventDefault()
        handleRedo()
      } else if (mod && key === "d" && selectedIds.length > 0) {
        event.preventDefault()
        void duplicateSelectedCards()
      } else if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selectedIds.length > 0 &&
        selectedWire === null
      ) {
        event.preventDefault()
        const toDelete = [...selectedIds]
        for (const id of toDelete) {
          void removeCard(id)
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
          event.preventDefault()
          void addCard("text")
        } else if (key === "g") {
          event.preventDefault()
          const next = !snapToGrid
          setSnapToGrid(next)
          pushToast(
            next ? "Aimantation grille activée (20px)." : "Aimantation grille désactivée.",
            "info",
          )
        } else if (key === "p") {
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
    if (!enabled) return
    const listener = (event: KeyboardEvent) => keyHandlerRef.current(event)
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [enabled])

  useEffect(() => {
    if (selectedWire === null) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return

      event.preventDefault()
      event.stopImmediatePropagation()
      void removeWire(selectedWire)
    }

    window.addEventListener("keydown", handleKeyDown, true)
    return () => window.removeEventListener("keydown", handleKeyDown, true)
  }, [selectedWire, removeWire])
}
