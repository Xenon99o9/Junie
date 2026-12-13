import { useCallback, useEffect, useRef, useState } from "react"
import { WS_BASE_URL } from "./fetch"
import type { Card, Projet, Wire } from "./types"

export type RemoteCursor = {
  id: string
  name: string
  color: string
  x: number
  y: number
}

export type CollabEvent =
  | { type: "presence"; payload: { participants: string[] } }
  | { type: "cursor_move"; payload: RemoteCursor }
  | { type: "cursor_leave"; payload: { id: string } }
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
  const [remoteCursors, setRemoteCursors] = useState<Record<string, RemoteCursor>>({})
  const [connected, setConnected] = useState(false)
  const onEventRef = useRef(onEvent)
  const socketRef = useRef<WebSocket | null>(null)
  const lastCursorSentRef = useRef(0)

  useEffect(() => {
    onEventRef.current = onEvent
  }, [onEvent])

  useEffect(() => {
    if (!collabToken) {
      socketRef.current = null
      return
    }

    const url = `${WS_BASE_URL}collab/${collabToken}/?name=${encodeURIComponent(
      displayName || "Invité",
    )}`
    const socket = new WebSocket(url)
    socketRef.current = socket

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
        if (parsed.type === "cursor_move") {
          setRemoteCursors((prev) => ({
            ...prev,
            [parsed.payload.id]: parsed.payload,
          }))
          return
        }
        if (parsed.type === "cursor_leave") {
          setRemoteCursors((prev) => {
            if (!(parsed.payload.id in prev)) return prev
            const next = { ...prev }
            delete next[parsed.payload.id]
            return next
          })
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
      setRemoteCursors({})
      if (socketRef.current === socket) {
        socketRef.current = null
      }
    }

    socket.onerror = () => {
      setConnected(false)
    }

    return () => {
      socket.close()
    }
  }, [collabToken, displayName])

  const sendCursor = useCallback((x: number, y: number) => {
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    const now = performance.now()
    if (now - lastCursorSentRef.current < 50) return
    lastCursorSentRef.current = now
    socket.send(JSON.stringify({ type: "cursor_move", x, y }))
  }, [])

  return { participants, remoteCursors, connected, sendCursor }
}
