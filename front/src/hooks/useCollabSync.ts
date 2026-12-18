import { useCallback, useEffect, type Dispatch, type SetStateAction } from "react"
import { setActiveCollabToken } from "../fetch"
import { useCollabSocket, type CollabEvent } from "../useCollabSocket"
import type { Card, Projet, Wire } from "../types"

type UseCollabSyncOptions = {
  modeMenu: "menu" | "canevas"
  collabToken: string | null
  isLocalOnly: boolean
  projects: Projet[]
  activeProjectId: number | null
  displayName: string
  setCards: Dispatch<SetStateAction<Card[]>>
  setWires: Dispatch<SetStateAction<Wire[]>>
  setProjects: Dispatch<SetStateAction<Projet[]>>
  setCollabProject: Dispatch<SetStateAction<Projet | null>>
}

export function useCollabSync({
  modeMenu,
  collabToken,
  isLocalOnly,
  projects,
  activeProjectId,
  displayName,
  setCards,
  setWires,
  setProjects,
  setCollabProject,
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
            prev.map((c) => (c.id === event.payload.id ? event.payload : c)),
          )
          break
        case "card_deleted":
          setCards((prev) => prev.filter((c) => c.id !== event.payload.id))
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
      }
    },
    [setCards, setWires, setCollabProject, setProjects],
  )

  const liveSocketToken =
    modeMenu === "canevas"
      ? collabToken ||
        (!isLocalOnly
          ? (projects.find((p) => p.id === activeProjectId)?.collab_token ?? null)
          : null)
      : null

  const {
    participants: collabParticipants,
    cursorStore,
    connected: collabConnected,
    sendCursor,
  } = useCollabSocket(liveSocketToken, displayName, handleCollabEvent)

  return {
    collabParticipants,
    cursorStore,
    collabConnected,
    sendCursor,
    liveSocketToken,
  }
}
