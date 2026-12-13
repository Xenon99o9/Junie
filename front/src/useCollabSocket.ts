import { useEffect, useRef, useState } from "react"
import { WS_BASE_URL } from "./fetch"
import type { Card, Projet, Wire } from "./types"

export type CollabEvent =
  | { type: "presence"; payload: { participants: string[] } }
  | { type: "card_created"; payload: Card }
  | { type: "card_updated"; payload: Card }
  | { type: "card_deleted"; payload: { id: number } }
  | { type: "wire_created"; payload: Wire }
  | { type: "wire_updated"; payload: Wire }
  | { type: "wire_deleted"; payload: { id: number } }
  | { type: "project_updated"; payload: Projet }

export function useCollabSocket(
  collabToken: string | null | undefined,
  displayName: string,
  onEvent: (event: CollabEvent) => void,
) {
  const [participants, setParticipants] = useState<string[]>([])
  const [connected, setConnected] = useState(false)
  const onEventRef = useRef(onEvent)

  useEffect(() => {
    onEventRef.current = onEvent
  }, [onEvent])

  useEffect(() => {
    if (!collabToken) {
      return
    }

    const url = `${WS_BASE_URL}collab/${collabToken}/?name=${encodeURIComponent(
      displayName || "Invité",
    )}`
    const socket = new WebSocket(url)

    socket.onopen = () => {
      setConnected(true)
    }

    socket.onmessage = (messageEvent) => {
      try {
        const parsed = JSON.parse(String(messageEvent.data)) as CollabEvent
        if (parsed.type === "presence") {
          setParticipants(parsed.payload.participants)
          return
        }
        onEventRef.current(parsed)
      } catch {
        // Ignore malformed websocket frames
      }
    }

    socket.onclose = () => {
      setConnected(false)
      setParticipants([])
    }

    socket.onerror = () => {
      setConnected(false)
    }

    return () => {
      socket.close()
    }
  }, [collabToken, displayName])

  return { participants, connected }
}
