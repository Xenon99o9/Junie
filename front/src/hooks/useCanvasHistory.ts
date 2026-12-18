import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react"
import { apiFetchUpdate } from "../fetch"
import type { Card, Projet, Wire } from "../types"

const MAX_UNDO_HISTORY = 30

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback

export type HistoryAction =
  | { target: "card"; id: number; previous: Partial<Card>; next: Partial<Card> }
  | {
      target: "cards_move"
      previous: { id: number; x: number; y: number }[]
      next: { id: number; x: number; y: number }[]
    }
  | { target: "project"; id: number; previous: Partial<Projet>; next: Partial<Projet> }
  | { target: "wire"; id: number; previous: Partial<Wire>; next: Partial<Wire> }

export function pickPreviousFields<T extends Record<string, unknown>>(
  current: T,
  patch: Partial<T>,
): Partial<T> {
  const previous: Partial<T> = {}
  for (const key of Object.keys(patch) as (keyof T)[]) {
    previous[key] = current[key]
  }
  return previous
}

type UseCanvasHistoryOptions = {
  isLocalOnly: boolean
  isSharedView: boolean
  isCollabView: boolean
  setCards: Dispatch<SetStateAction<Card[]>>
  setWires: Dispatch<SetStateAction<Wire[]>>
  setProjects: Dispatch<SetStateAction<Projet[]>>
  setGuestProject: Dispatch<SetStateAction<Projet>>
  setSharedProject: Dispatch<SetStateAction<Projet | null>>
  setCollabProject: Dispatch<SetStateAction<Projet | null>>
  setCardError: Dispatch<SetStateAction<string | null>>
  setWireError: Dispatch<SetStateAction<string | null>>
  setProjectError: Dispatch<SetStateAction<string | null>>
}

export function useCanvasHistory({
  isLocalOnly,
  isSharedView,
  isCollabView,
  setCards,
  setWires,
  setProjects,
  setGuestProject,
  setSharedProject,
  setCollabProject,
  setCardError,
  setWireError,
  setProjectError,
}: UseCanvasHistoryOptions) {
  const [undoStack, setUndoStack] = useState<HistoryAction[]>([])
  const [redoStack, setRedoStack] = useState<HistoryAction[]>([])
  const undoStackRef = useRef<HistoryAction[]>(undoStack)
  const redoStackRef = useRef<HistoryAction[]>(redoStack)

  const pushHistory = useCallback((action: HistoryAction) => {
    const nextUndo = [...undoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)), action]
    undoStackRef.current = nextUndo
    redoStackRef.current = []
    setUndoStack(nextUndo)
    setRedoStack([])
  }, [])

  const clearHistory = useCallback(() => {
    undoStackRef.current = []
    redoStackRef.current = []
    setUndoStack([])
    setRedoStack([])
  }, [])

  const applyHistoryAction = useCallback(
    (action: HistoryAction, direction: "undo" | "redo") => {
      if (action.target === "card") {
        const patch = direction === "undo" ? action.previous : action.next
        setCards((currentCards) =>
          currentCards.map((card) => (card.id === action.id ? { ...card, ...patch } : card)),
        )
        if (!isLocalOnly) {
          apiFetchUpdate("cards", action.id, patch)
            .then(() => setCardError(null))
            .catch((error: unknown) => {
              setCardError(getErrorMessage(error, "Erreur lors de la synchronisation"))
            })
        }
      } else if (action.target === "cards_move") {
        const list = direction === "undo" ? action.previous : action.next
        const byId = new globalThis.Map(list.map((p) => [p.id, p]))
        setCards((currentCards) =>
          currentCards.map((card) => {
            const next = byId.get(card.id)
            return next ? { ...card, x: next.x, y: next.y } : card
          }),
        )
        if (!isLocalOnly) {
          for (const pos of list) {
            apiFetchUpdate("cards", pos.id, { x: pos.x, y: pos.y }).catch(() => {})
          }
        }
      } else if (action.target === "project") {
        const patch = direction === "undo" ? action.previous : action.next
        if (isSharedView) {
          setSharedProject((current) => (current ? { ...current, ...patch } : current))
        } else if (isLocalOnly) {
          setGuestProject((current) => ({ ...current, ...patch }))
        } else {
          if (isCollabView) {
            setCollabProject((current) => (current ? { ...current, ...patch } : current))
          } else {
            setProjects((currentProjects) =>
              currentProjects.map((project) =>
                project.id === action.id ? { ...project, ...patch } : project,
              ),
            )
          }
          apiFetchUpdate("projects", action.id, patch)
            .then(() => setProjectError(null))
            .catch((error: unknown) => {
              setProjectError(getErrorMessage(error, "Erreur lors de la synchronisation"))
            })
        }
      } else if (action.target === "wire") {
        const patch = direction === "undo" ? action.previous : action.next
        setWires((currentWires) =>
          currentWires.map((wire) => (wire.id === action.id ? { ...wire, ...patch } : wire)),
        )
        if (!isLocalOnly) {
          apiFetchUpdate("wires", action.id, patch)
            .then(() => setWireError(null))
            .catch((error: unknown) => {
              setWireError(getErrorMessage(error, "Erreur lors de la synchronisation"))
            })
        }
      }
    },
    [
      isLocalOnly,
      isSharedView,
      isCollabView,
      setCards,
      setWires,
      setProjects,
      setGuestProject,
      setSharedProject,
      setCollabProject,
      setCardError,
      setWireError,
      setProjectError,
    ],
  )

  const handleUndo = useCallback(() => {
    const prev = undoStackRef.current
    if (prev.length === 0) return
    const action = prev[prev.length - 1]
    const nextUndo = prev.slice(0, -1)
    const nextRedo = [...redoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)), action]
    undoStackRef.current = nextUndo
    redoStackRef.current = nextRedo
    setUndoStack(nextUndo)
    setRedoStack(nextRedo)
    applyHistoryAction(action, "undo")
  }, [applyHistoryAction])

  const handleRedo = useCallback(() => {
    const prev = redoStackRef.current
    if (prev.length === 0) return
    const action = prev[prev.length - 1]
    const nextRedo = prev.slice(0, -1)
    const nextUndo = [...undoStackRef.current.slice(-(MAX_UNDO_HISTORY - 1)), action]
    redoStackRef.current = nextRedo
    undoStackRef.current = nextUndo
    setRedoStack(nextRedo)
    setUndoStack(nextUndo)
    applyHistoryAction(action, "redo")
  }, [applyHistoryAction])

  return {
    undoCount: undoStack.length,
    redoCount: redoStack.length,
    pushHistory,
    clearHistory,
    handleUndo,
    handleRedo,
  }
}
