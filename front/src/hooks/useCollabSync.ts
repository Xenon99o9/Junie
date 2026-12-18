import {
  useCallback,
  useEffect,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react"
import { API_BASE_URL, apiFetchGet, fetchCardComments, setActiveCollabToken } from "../fetch"
import { useCollabSocket, type CollabEvent } from "../useCollabSocket"
import type { Card, CardReactionSummary, ProjectRestoredPayload, Projet, Wire } from "../types"

function mergeReactions(
  prev: CardReactionSummary[] | undefined,
  next: CardReactionSummary[] | undefined,
): CardReactionSummary[] | undefined {
  if (!next) return prev
  const mine = new Set((prev ?? []).filter((r) => r.reacted_by_me).map((r) => r.emoji))
  return next.map((r) => ({ ...r, reacted_by_me: mine.has(r.emoji) }))
}

/** Broadcast payloads are user-agnostic: keep the local reacted_by_me flags. */
function mergeCardMeta(prev: Card | undefined, next: Card): Card {
  if (!prev) return next
  return { ...next, reactions: mergeReactions(prev.reactions, next.reactions) }
}


type UseCollabSyncOptions = {
  modeMenu: "menu" | "canevas"
  collabToken: string | null
  isLocalOnly: boolean
  projects: Projet[]
  activeProjectId: number | null
  displayName: string
  editingCardIdRef: MutableRefObject<number | null>
  selectedIds: number[]
  editingCardId: number | null
  setCards: Dispatch<SetStateAction<Card[]>>
  setWires: Dispatch<SetStateAction<Wire[]>>
  setProjects: Dispatch<SetStateAction<Projet[]>>
  setCollabProject: Dispatch<SetStateAction<Projet | null>>
  onProjectDeleted?: (projectId: number) => void
  onCollabRevoked?: () => void
  onProjectRestored?: (payload: ProjectRestoredPayload) => void
  onCardCommentsChanged?: (cardId: number) => void
}

export function useCollabSync({
  modeMenu,
  collabToken,
  isLocalOnly,
  projects,
  activeProjectId,
  displayName,
  editingCardIdRef,
  selectedIds,
  editingCardId,
  setCards,
  setWires,
  setProjects,
  setCollabProject,
  onProjectDeleted,
  onCollabRevoked,
  onProjectRestored,
  onCardCommentsChanged,
}: UseCollabSyncOptions) {
  useEffect(() => {
    setActiveCollabToken(collabToken)
    return () => setActiveCollabToken(null)
  }, [collabToken])

  const handleCollabEvent = useCallback(
    (event: CollabEvent) => {
      switch (event.type) {
        case "card_created":
          setCards((prev) =>
            prev.some((c) => c.id === event.payload.id) ? prev : [event.payload, ...prev],
          )
          break
        case "card_updated":
          setCards((prev) =>
            prev.map((c) => {
              if (c.id !== event.payload.id) return c
              const merged = mergeCardMeta(c, event.payload)
              if (editingCardIdRef.current === c.id) {
                return { ...merged, text: c.text }
              }
              return merged
            }),
          )
          break
        case "cards_bulk_updated": {
          const updatedList = Array.isArray(event.payload)
            ? event.payload
            : event.payload.cards
          if (!Array.isArray(updatedList) || updatedList.length === 0) break
          const byId = new globalThis.Map(updatedList.map((c) => [c.id, c]))
          setCards((prev) =>
            prev.map((c) => {
              const updated = byId.get(c.id)
              if (!updated) return c
              const merged = mergeCardMeta(c, updated)
              if (editingCardIdRef.current === c.id) {
                return { ...merged, text: c.text }
              }
              return merged
            }),
          )
          break
        }
        case "card_deleted":
          setCards((prev) => prev.filter((c) => c.id !== event.payload.id))
          setWires((prev) =>
            prev.filter((w) => w.fromId !== event.payload.id && w.toId !== event.payload.id),
          )
          break
        case "wire_created":
          setWires((prev) =>
            prev.some((w) => w.id === event.payload.id) ? prev : [...prev, event.payload],
          )
          break
        case "wire_updated":
          setWires((prev) =>
            prev.map((w) => (w.id === event.payload.id ? event.payload : w)),
          )
          break
        case "wire_deleted":
          setWires((prev) => prev.filter((w) => w.id !== event.payload.id))
          break
        case "project_updated":
          setCollabProject((prev) =>
            prev && prev.id === event.payload.id ? event.payload : prev,
          )
          setProjects((prev) =>
            prev.map((p) => (p.id === event.payload.id ? event.payload : p)),
          )
          break
        case "project_deleted":
          onProjectDeleted?.(event.payload.id)
          break
        case "collab_revoked":
          onCollabRevoked?.()
          break
        case "project_restored": {
          const restored = event.payload
          setCards((prev) => {
            const prevById = new globalThis.Map(prev.map((c) => [c.id, c]))
            return restored.cards.map((c) => mergeCardMeta(prevById.get(c.id), c))
          })
          onProjectRestored?.(restored)
          break
        }
        case "comment_created":
        case "comment_resolved":
        case "comment_deleted": {
          const cardId =
            event.type === "comment_deleted"
              ? (event.payload.card_id ?? event.payload.card)
              : event.payload.card
          if (typeof cardId !== "number") break
          onCardCommentsChanged?.(cardId)
          fetchCardComments(cardId)
            .then((comments) => {
              const unresolved = comments.filter((c) => !c.resolved).length
              setCards((prev) =>
                prev.map((c) =>
                  c.id === cardId ? { ...c, unresolved_comments_count: unresolved } : c,
                ),
              )
            })
            .catch(() => {
              // Ignore transient failure
            })
          break
        }
        case "reaction_toggled": {
          const cardId = event.payload.card_id ?? event.payload.card
          if (typeof cardId !== "number") break
          setCards((prev) =>
            prev.map((c) => {
              if (c.id !== cardId) return c
              const mine = new Set(
                (c.reactions ?? []).filter((r) => r.reacted_by_me).map((r) => r.emoji),
              )
              return {
                ...c,
                reactions: event.payload.reactions.map((r) => ({
                  emoji: r.emoji,
                  count: r.count,
                  reacted_by_me: mine.has(r.emoji),
                })),
              }
            }),
          )
          break
        }
      }
    },
    [
      editingCardIdRef,
      setCards,
      setWires,
      setCollabProject,
      setProjects,
      onProjectDeleted,
      onCollabRevoked,
      onProjectRestored,
      onCardCommentsChanged,
    ],
  )

  const handleReconnect = useCallback(() => {
    const mergeCards = (incoming: Card[]) => {
      setCards((prev) => {
        const editingId = editingCardIdRef.current
        if (editingId === null) return incoming
        const localEditing = prev.find((c) => c.id === editingId)
        if (!localEditing) return incoming
        return incoming.map((c) => (c.id === editingId ? { ...c, text: localEditing.text } : c))
      })
    }

    if (collabToken) {
      fetch(`${API_BASE_URL}collab/${collabToken}/`)
        .then(async (res) => {
          if (!res.ok) return
          const data = (await res.json()) as { project: Projet; cards: Card[]; wires: Wire[] }
          setCollabProject(data.project)
          mergeCards(data.cards)
          setWires(data.wires)
        })
        .catch(() => {
          // Ignore transient resync failure
        })
      return
    }

    if (activeProjectId !== null && !isLocalOnly) {
      Promise.all([
        apiFetchGet(`wires/?project=${activeProjectId}`),
        apiFetchGet(`cards/?project=${activeProjectId}`),
      ])
        .then(([wiresData, cardsData]: [Wire[], Card[]]) => {
          setWires(wiresData)
          mergeCards(cardsData)
        })
        .catch(() => {
          // Ignore transient resync failure
        })
    }
  }, [collabToken, activeProjectId, isLocalOnly, editingCardIdRef, setCollabProject, setCards, setWires])

  const liveSocketToken =
    modeMenu === "canevas"
      ? collabToken ||
        (!isLocalOnly
          ? (projects.find((p) => p.id === activeProjectId)?.collab_token ?? null)
          : null)
      : null

  const {
    participants: collabParticipants,
    remoteParticipants,
    remoteSelections,
    remoteViewports,
    cursorStore,
    connected: collabConnected,
    status: collabStatus,
    sendCursor,
    sendSelection,
    sendViewport,
  } = useCollabSocket(liveSocketToken, displayName, handleCollabEvent, handleReconnect)

  useEffect(() => {
    if (!liveSocketToken) return
    sendSelection(selectedIds, editingCardId)
  }, [liveSocketToken, selectedIds, editingCardId, sendSelection])

  return {
    collabParticipants,
    remoteParticipants,
    remoteSelections,
    remoteViewports,
    cursorStore,
    collabConnected,
    collabStatus,
    sendCursor,
    sendSelection,
    sendViewport,
    liveSocketToken,
  }
}
