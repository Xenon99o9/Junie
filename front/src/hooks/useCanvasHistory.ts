import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from "react"
import { apiFetchDelete, apiFetchPost, apiFetchUpdate, bulkUpdateCards } from "../fetch"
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
  | {
      target: "cards_bulk_update"
      previous: Array<{ id: number } & Partial<Card>>
      next: Array<{ id: number } & Partial<Card>>
    }
  | { target: "batch_create"; cards: Card[]; wires: Wire[] }
  | { target: "project"; id: number; previous: Partial<Projet>; next: Partial<Projet> }
  | { target: "wire"; id: number; previous: Partial<Wire>; next: Partial<Wire> }
  | { target: "card_create"; card: Card }
  | { target: "card_delete"; card: Card; wires: Wire[] }
  | { target: "wire_create"; wire: Wire }
  | { target: "wire_delete"; wire: Wire }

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

function buildCardCreatePayload(card: Card) {
  return {
    project: card.project,
    card_type: card.card_type || "text",
    text: card.text || "",
    image_url: card.image_url || null,
    sticker_name: card.sticker_name || "",
    background_color: card.background_color || "",
    text_color: card.text_color || "",
    border_color: card.border_color || "",
    border_width: card.border_width ?? 2,
    border_radius: card.border_radius ?? 12,
    shadow: card.shadow || "md",
    text_align: card.text_align || "center",
    font_family: card.font_family || "sans",
    font_size: card.font_size ?? 16,
    font_bold: Boolean(card.font_bold),
    font_italic: Boolean(card.font_italic),
    font_underline: Boolean(card.font_underline),
    opacity: card.opacity ?? 1,
    x: card.x,
    y: card.y,
    width: card.width,
    height: card.height,
    index: card.index,
  }
}

function buildWireCreatePayload(wire: Wire) {
  return {
    project: wire.project,
    fromId: wire.fromId,
    fromSide: wire.fromSide,
    toId: wire.toId,
    toSide: wire.toSide,
    color: wire.color || "",
    style: wire.style ?? "",
    stroke_width: wire.stroke_width ?? 3,
    label: wire.label || "",
    arrow_mode: wire.arrow_mode || "end",
  }
}

function remapCardIdInAction(action: HistoryAction, oldId: number, newId: number): HistoryAction {
  if (oldId === newId) return action
  switch (action.target) {
    case "card":
      return action.id === oldId ? { ...action, id: newId } : action
    case "cards_move":
      return {
        ...action,
        previous: action.previous.map((p) => (p.id === oldId ? { ...p, id: newId } : p)),
        next: action.next.map((p) => (p.id === oldId ? { ...p, id: newId } : p)),
      }
    case "cards_bulk_update":
      return {
        ...action,
        previous: action.previous.map((p) => (p.id === oldId ? { ...p, id: newId } : p)),
        next: action.next.map((p) => (p.id === oldId ? { ...p, id: newId } : p)),
      }
    case "batch_create":
      return {
        ...action,
        cards: action.cards.map((c) => (c.id === oldId ? { ...c, id: newId } : c)),
        wires: action.wires.map((w) => ({
          ...w,
          fromId: w.fromId === oldId ? newId : w.fromId,
          toId: w.toId === oldId ? newId : w.toId,
        })),
      }
    case "card_create":
      return action.card.id === oldId ? { ...action, card: { ...action.card, id: newId } } : action
    case "card_delete":
      return {
        ...action,
        card: action.card.id === oldId ? { ...action.card, id: newId } : action.card,
        wires: action.wires.map((w) => ({
          ...w,
          fromId: w.fromId === oldId ? newId : w.fromId,
          toId: w.toId === oldId ? newId : w.toId,
        })),
      }
    case "wire_create":
      return {
        ...action,
        wire: {
          ...action.wire,
          fromId: action.wire.fromId === oldId ? newId : action.wire.fromId,
          toId: action.wire.toId === oldId ? newId : action.wire.toId,
        },
      }
    case "wire_delete":
      return {
        ...action,
        wire: {
          ...action.wire,
          fromId: action.wire.fromId === oldId ? newId : action.wire.fromId,
          toId: action.wire.toId === oldId ? newId : action.wire.toId,
        },
      }
    default:
      return action
  }
}

function remapWireIdInAction(action: HistoryAction, oldId: number, newId: number): HistoryAction {
  if (oldId === newId) return action
  switch (action.target) {
    case "wire":
      return action.id === oldId ? { ...action, id: newId } : action
    case "wire_create":
      return action.wire.id === oldId ? { ...action, wire: { ...action.wire, id: newId } } : action
    case "wire_delete":
      return action.wire.id === oldId ? { ...action, wire: { ...action.wire, id: newId } } : action
    case "card_delete":
      return {
        ...action,
        wires: action.wires.map((w) => (w.id === oldId ? { ...w, id: newId } : w)),
      }
    case "batch_create":
      return {
        ...action,
        wires: action.wires.map((w) => (w.id === oldId ? { ...w, id: newId } : w)),
      }
    default:
      return action
  }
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
  setSelectedIds: Dispatch<SetStateAction<number[]>>
  setSelectedWire: Dispatch<SetStateAction<number | null>>
  trackSave: <T>(promise: Promise<T>) => Promise<T>
  onError: (message: string) => void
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
  setSelectedIds,
  setSelectedWire,
  trackSave,
  onError,
}: UseCanvasHistoryOptions) {
  const [undoStack, setUndoStack] = useState<HistoryAction[]>([])
  const [redoStack, setRedoStack] = useState<HistoryAction[]>([])
  const undoStackRef = useRef<HistoryAction[]>(undoStack)
  const redoStackRef = useRef<HistoryAction[]>(redoStack)

  const remapCardIdInStacks = useCallback((oldId: number, newId: number) => {
    if (oldId === newId) return
    const nextUndo = undoStackRef.current.map((a) => remapCardIdInAction(a, oldId, newId))
    const nextRedo = redoStackRef.current.map((a) => remapCardIdInAction(a, oldId, newId))
    undoStackRef.current = nextUndo
    redoStackRef.current = nextRedo
    setUndoStack(nextUndo)
    setRedoStack(nextRedo)
  }, [])

  const remapWireIdInStacks = useCallback((oldId: number, newId: number) => {
    if (oldId === newId) return
    const nextUndo = undoStackRef.current.map((a) => remapWireIdInAction(a, oldId, newId))
    const nextRedo = redoStackRef.current.map((a) => remapWireIdInAction(a, oldId, newId))
    undoStackRef.current = nextUndo
    redoStackRef.current = nextRedo
    setUndoStack(nextUndo)
    setRedoStack(nextRedo)
  }, [])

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

  const restoreCardWithWires = useCallback(
    (card: Card, attachedWires: Wire[]) => {
      if (isLocalOnly) {
        setCards((prev) => (prev.some((c) => c.id === card.id) ? prev : [card, ...prev]))
        if (attachedWires.length > 0) {
          setWires((prev) => {
            const existing = new Set(prev.map((w) => w.id))
            const toAdd = attachedWires.filter((w) => !existing.has(w.id))
            return toAdd.length > 0 ? [...prev, ...toAdd] : prev
          })
        }
        return
      }

      void trackSave(
        (async () => {
          const recreatedCard: Card = await apiFetchPost("cards/", buildCardCreatePayload(card))
          remapCardIdInStacks(card.id, recreatedCard.id)
          setCards((prev) =>
            prev.some((c) => c.id === recreatedCard.id) ? prev : [recreatedCard, ...prev],
          )

          for (const wire of attachedWires) {
            const remappedWire: Wire = {
              ...wire,
              fromId: wire.fromId === card.id ? recreatedCard.id : wire.fromId,
              toId: wire.toId === card.id ? recreatedCard.id : wire.toId,
            }
            const recreatedWire: Wire = await apiFetchPost(
              "wires/",
              buildWireCreatePayload(remappedWire),
            )
            remapWireIdInStacks(wire.id, recreatedWire.id)
            setWires((prev) =>
              prev.some((w) => w.id === recreatedWire.id) ? prev : [...prev, recreatedWire],
            )
          }
        })(),
      ).catch((error: unknown) => {
        onError(getErrorMessage(error, "Erreur lors de la restauration de la card"))
      })
    },
    [isLocalOnly, setCards, setWires, trackSave, remapCardIdInStacks, remapWireIdInStacks, onError],
  )

  const deleteCardInHistory = useCallback(
    (cardId: number) => {
      setCards((prev) => prev.filter((c) => c.id !== cardId))
      setWires((prev) => prev.filter((w) => w.fromId !== cardId && w.toId !== cardId))
      setSelectedIds((prev) => prev.filter((id) => id !== cardId))
      setSelectedWire(null)
      if (!isLocalOnly) {
        void trackSave(apiFetchDelete("cards", cardId)).catch((error: unknown) => {
          onError(getErrorMessage(error, "Erreur lors de la suppression de la card"))
        })
      }
    },
    [isLocalOnly, setCards, setWires, setSelectedIds, setSelectedWire, trackSave, onError],
  )

  const restoreWireInHistory = useCallback(
    (wire: Wire) => {
      if (isLocalOnly) {
        setWires((prev) => (prev.some((w) => w.id === wire.id) ? prev : [...prev, wire]))
        return
      }
      void trackSave(apiFetchPost("wires/", buildWireCreatePayload(wire)))
        .then((recreatedWire: Wire) => {
          remapWireIdInStacks(wire.id, recreatedWire.id)
          setWires((prev) =>
            prev.some((w) => w.id === recreatedWire.id) ? prev : [...prev, recreatedWire],
          )
        })
        .catch((error: unknown) => {
          onError(getErrorMessage(error, "Erreur lors de la restauration du wire"))
        })
    },
    [isLocalOnly, setWires, trackSave, remapWireIdInStacks, onError],
  )

  const deleteWireInHistory = useCallback(
    (wireId: number) => {
      setWires((prev) => prev.filter((w) => w.id !== wireId))
      setSelectedWire((prev) => (prev === wireId ? null : prev))
      if (!isLocalOnly) {
        void trackSave(apiFetchDelete("wires", wireId)).catch((error: unknown) => {
          onError(getErrorMessage(error, "Erreur lors de la suppression du wire"))
        })
      }
    },
    [isLocalOnly, setWires, setSelectedWire, trackSave, onError],
  )

  const restoreBatchInHistory = useCallback(
    (batchCards: Card[], batchWires: Wire[]) => {
      if (isLocalOnly) {
        setCards((prev) => {
          const existing = new Set(prev.map((c) => c.id))
          const toAdd = batchCards.filter((c) => !existing.has(c.id))
          return toAdd.length > 0 ? [...toAdd, ...prev] : prev
        })
        if (batchWires.length > 0) {
          setWires((prev) => {
            const existing = new Set(prev.map((w) => w.id))
            const toAdd = batchWires.filter((w) => !existing.has(w.id))
            return toAdd.length > 0 ? [...prev, ...toAdd] : prev
          })
        }
        return
      }

      void trackSave(
        (async () => {
          const idMap = new globalThis.Map<number, number>()
          for (const card of batchCards) {
            const recreatedCard: Card = await apiFetchPost("cards/", buildCardCreatePayload(card))
            idMap.set(card.id, recreatedCard.id)
            remapCardIdInStacks(card.id, recreatedCard.id)
            setCards((prev) =>
              prev.some((c) => c.id === recreatedCard.id) ? prev : [recreatedCard, ...prev],
            )
          }
          for (const wire of batchWires) {
            const remappedWire: Wire = {
              ...wire,
              fromId: idMap.get(wire.fromId) ?? wire.fromId,
              toId: idMap.get(wire.toId) ?? wire.toId,
            }
            const recreatedWire: Wire = await apiFetchPost(
              "wires/",
              buildWireCreatePayload(remappedWire),
            )
            remapWireIdInStacks(wire.id, recreatedWire.id)
            setWires((prev) =>
              prev.some((w) => w.id === recreatedWire.id) ? prev : [...prev, recreatedWire],
            )
          }
        })(),
      ).catch((error: unknown) => {
        onError(getErrorMessage(error, "Erreur lors de la restauration des éléments"))
      })
    },
    [isLocalOnly, setCards, setWires, trackSave, remapCardIdInStacks, remapWireIdInStacks, onError],
  )

  const deleteBatchInHistory = useCallback(
    (batchCards: Card[], batchWires: Wire[]) => {
      const cardIdSet = new Set(batchCards.map((c) => c.id))
      const wireIdSet = new Set(batchWires.map((w) => w.id))
      setCards((prev) => prev.filter((c) => !cardIdSet.has(c.id)))
      setWires((prev) =>
        prev.filter((w) => !wireIdSet.has(w.id) && !cardIdSet.has(w.fromId) && !cardIdSet.has(w.toId)),
      )
      setSelectedIds((prev) => prev.filter((id) => !cardIdSet.has(id)))
      setSelectedWire((prev) => (prev !== null && wireIdSet.has(prev) ? null : prev))
      if (!isLocalOnly) {
        void trackSave(
          Promise.all(batchCards.map((c) => apiFetchDelete("cards", c.id))),
        ).catch((error: unknown) => {
          onError(getErrorMessage(error, "Erreur lors de la suppression des éléments"))
        })
      }
    },
    [isLocalOnly, setCards, setWires, setSelectedIds, setSelectedWire, trackSave, onError],
  )

  const applyHistoryAction = useCallback(
    (action: HistoryAction, direction: "undo" | "redo") => {
      if (action.target === "card") {
        const patch = direction === "undo" ? action.previous : action.next
        setCards((currentCards) =>
          currentCards.map((card) => (card.id === action.id ? { ...card, ...patch } : card)),
        )
        if (!isLocalOnly) {
          void trackSave(apiFetchUpdate("cards", action.id, patch)).catch((error: unknown) => {
            onError(getErrorMessage(error, "Erreur lors de la synchronisation"))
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
        if (!isLocalOnly && list.length > 0) {
          void trackSave(bulkUpdateCards(list)).catch((error: unknown) => {
            onError(getErrorMessage(error, "Erreur lors de la synchronisation"))
          })
        }
      } else if (action.target === "cards_bulk_update") {
        const updates = direction === "undo" ? action.previous : action.next
        const byId = new globalThis.Map(updates.map((u) => [u.id, u]))
        setCards((currentCards) =>
          currentCards.map((card) => {
            const patch = byId.get(card.id)
            return patch ? { ...card, ...patch } : card
          }),
        )
        if (!isLocalOnly && updates.length > 0) {
          void trackSave(bulkUpdateCards(updates)).catch((error: unknown) => {
            onError(getErrorMessage(error, "Erreur lors de la synchronisation"))
          })
        }
      } else if (action.target === "batch_create") {
        if (direction === "undo") {
          deleteBatchInHistory(action.cards, action.wires)
        } else {
          restoreBatchInHistory(action.cards, action.wires)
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
          void trackSave(apiFetchUpdate("projects", action.id, patch)).catch((error: unknown) => {
            onError(getErrorMessage(error, "Erreur lors de la synchronisation"))
          })
        }
      } else if (action.target === "wire") {
        const patch = direction === "undo" ? action.previous : action.next
        setWires((currentWires) =>
          currentWires.map((wire) => (wire.id === action.id ? { ...wire, ...patch } : wire)),
        )
        if (!isLocalOnly) {
          void trackSave(apiFetchUpdate("wires", action.id, patch)).catch((error: unknown) => {
            onError(getErrorMessage(error, "Erreur lors de la synchronisation"))
          })
        }
      } else if (action.target === "card_create") {
        if (direction === "undo") {
          deleteCardInHistory(action.card.id)
        } else {
          restoreCardWithWires(action.card, [])
        }
      } else if (action.target === "card_delete") {
        if (direction === "undo") {
          restoreCardWithWires(action.card, action.wires)
        } else {
          deleteCardInHistory(action.card.id)
        }
      } else if (action.target === "wire_create") {
        if (direction === "undo") {
          deleteWireInHistory(action.wire.id)
        } else {
          restoreWireInHistory(action.wire)
        }
      } else if (action.target === "wire_delete") {
        if (direction === "undo") {
          restoreWireInHistory(action.wire)
        } else {
          deleteWireInHistory(action.wire.id)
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
      trackSave,
      onError,
      deleteCardInHistory,
      restoreCardWithWires,
      deleteWireInHistory,
      restoreWireInHistory,
      deleteBatchInHistory,
      restoreBatchInHistory,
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
