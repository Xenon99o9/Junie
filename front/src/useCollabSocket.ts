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

export type CursorStore = {
  getSnapshot: () => RemoteCursor[]
  subscribe: (listener: () => void) => () => void
}

type MutableCursorStore = CursorStore & {
  set: (cursor: RemoteCursor) => void
  remove: (id: string) => void
  clear: () => void
}

const EMPTY_CURSORS: RemoteCursor[] = []

function createCursorStore(): MutableCursorStore {
  const cursors = new Map<string, RemoteCursor>()
  const listeners = new Set<() => void>()
  let snapshot: RemoteCursor[] = EMPTY_CURSORS

  const notify = () => {
    for (const listener of listeners) {
      listener()
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    set: (cursor) => {
      cursors.set(cursor.id, cursor)
      snapshot = Array.from(cursors.values())
      notify()
    },
    remove: (id) => {
      if (!cursors.delete(id)) return
      snapshot = cursors.size > 0 ? Array.from(cursors.values()) : EMPTY_CURSORS
      notify()
    },
    clear: () => {
      if (cursors.size === 0) return
      cursors.clear()
      snapshot = EMPTY_CURSORS
      notify()
    },
  }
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
  const [connected, setConnected] = useState(false)
  const [cursorStore] = useState<MutableCursorStore>(() => createCursorStore())
  const onEventRef = useRef(onEvent)
  const socketRef = useRef<WebSocket | null>(null)
  const lastCursorSentRef = useRef(0)

  useEffect(() => {
    onEventRef.current = onEvent
  }, [onEvent])

  useEffect(() => {
    if (!collabToken) {
      socketRef.current = null
      cursorStore.clear()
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
          cursorStore.set(parsed.payload)
          return
        }
        if (parsed.type === "cursor_leave") {
          cursorStore.remove(parsed.payload.id)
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
      cursorStore.clear()
      if (socketRef.current === socket) {
        socketRef.current = null
      }
    }

    socket.onerror = () => {
      setConnected(false)
    }

    return () => {
      cursorStore.clear()
      socket.close()
    }
  }, [collabToken, displayName, cursorStore])

  const sendCursor = useCallback((x: number, y: number) => {
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    const now = performance.now()
    if (now - lastCursorSentRef.current < 50) return
    lastCursorSentRef.current = now
    socket.send(JSON.stringify({ type: "cursor_move", x, y }))
  }, [])

  return { participants, cursorStore: cursorStore as CursorStore, connected, sendCursor }
}
