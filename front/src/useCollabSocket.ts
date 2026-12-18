import { useCallback, useEffect, useRef, useState } from "react"
import { getAccessToken, WS_BASE_URL } from "./fetch"
import { translate } from "./i18nContext"
import type { Card, CardCommentItem, ProjectRestoredPayload, Projet, Wire } from "./types"

export type RemoteCursor = {
  id: string
  name: string
  color: string
  x: number
  y: number
}

export type RemoteParticipant = {
  channel: string
  name: string
  color: string
}

export type RemoteSelection = {
  channel: string
  name: string
  color: string
  cardIds: number[]
  editingCardId: number | null
}

export type RemoteViewport = {
  channel: string
  name: string
  color: string
  x: number
  y: number
  zoom: number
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

export type ConnectionStatus = "connected" | "reconnecting" | "disconnected" | "revoked"

export type CollabEvent =
  | { type: "presence"; payload: { participants: string[] } }
  | { type: "participants_update"; payload: { participants: string[] } }
  | { type: "cursor_move"; payload: RemoteCursor }
  | { type: "cursor_leave"; payload: { id: string } }
  | {
      type: "selection_change"
      payload: {
        sender_channel: string
        name: string
        color: string
        cardIds: number[]
        editingCardId: number | null
      }
    }
  | {
      type: "viewport_change"
      payload: {
        sender_channel: string
        name: string
        color: string
        x: number
        y: number
        zoom: number
      }
    }
  | { type: "collab_revoked"; payload?: { detail?: string; reason?: string } }
  | { type: "card_created"; payload: Card }
  | { type: "card_updated"; payload: Card }
  | { type: "cards_bulk_updated"; payload: Card[] | { cards: Card[] } }
  | { type: "card_deleted"; payload: { id: number } }
  | { type: "wire_created"; payload: Wire }
  | { type: "wire_updated"; payload: Wire }
  | { type: "wire_deleted"; payload: { id: number } }
  | { type: "project_updated"; payload: Projet }
  | { type: "project_deleted"; payload: { id: number } }
  | { type: "project_restored"; payload: ProjectRestoredPayload }
  | { type: "comment_created"; payload: CardCommentItem }
  | { type: "comment_resolved"; payload: CardCommentItem }
  | { type: "comment_deleted"; payload: { id: number; card?: number; card_id?: number } }
  | {
      type: "reaction_toggled"
      payload: {
        card?: number
        card_id?: number
        emoji: string
        user_id: number
        reacted: boolean
        reactions: Array<{ emoji: string; count: number }>
      }
    }

const INITIAL_RECONNECT_DELAY_MS = 1000
const MAX_RECONNECT_DELAY_MS = 30000
const MAX_RECONNECT_ATTEMPTS = 12
const VIEWPORT_THROTTLE_MS = 80 // ~12.5 Hz

export function useCollabSocket(
  collabToken: string | null | undefined,
  displayName: string,
  onEvent: (event: CollabEvent) => void,
  onReconnect?: () => void,
) {
  const [participants, setParticipants] = useState<string[]>([])
  const [remoteParticipants, setRemoteParticipants] = useState<RemoteParticipant[]>([])
  const [remoteSelections, setRemoteSelections] = useState<Record<string, RemoteSelection>>({})
  const [remoteViewports, setRemoteViewports] = useState<Record<string, RemoteViewport>>({})
  const [status, setStatus] = useState<ConnectionStatus>("disconnected")
  const [cursorStore] = useState<MutableCursorStore>(() => createCursorStore())
  const onEventRef = useRef(onEvent)
  const onReconnectRef = useRef(onReconnect)
  const displayNameRef = useRef(displayName)
  const socketRef = useRef<WebSocket | null>(null)
  const lastCursorSentRef = useRef(0)
  const lastViewportSentRef = useRef(0)
  const viewportThrottleTimerRef = useRef<number | null>(null)
  const pendingViewportRef = useRef<{ x: number; y: number; zoom: number } | null>(null)
  const latestViewportRef = useRef<{ x: number; y: number; zoom: number } | null>(null)
  const latestSelectionRef = useRef<{ cardIds: number[]; editingCardId: number | null }>({
    cardIds: [],
    editingCardId: null,
  })
  const lastSelectionJsonRef = useRef<string>("")
  const remoteParticipantsMapRef = useRef(new Map<string, RemoteParticipant>())

  useEffect(() => {
    onEventRef.current = onEvent
  }, [onEvent])

  useEffect(() => {
    onReconnectRef.current = onReconnect
  }, [onReconnect])

  useEffect(() => {
    displayNameRef.current = displayName
    const socket = socketRef.current
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({ type: "update_name", name: displayName || translate("common.guest") }))
    }
  }, [displayName])

  useEffect(() => {
    const clearRemoteState = () => {
      cursorStore.clear()
      remoteParticipantsMapRef.current.clear()
      setRemoteParticipants([])
      setRemoteSelections({})
      setRemoteViewports({})
      setParticipants([])
      lastSelectionJsonRef.current = ""
    }

    if (!collabToken) {
      socketRef.current = null
      clearRemoteState()
      return
    }

    let disposed = false
    let revoked = false
    let hasConnectedOnce = false
    let reconnectAttempt = 0
    let reconnectTimer: number | null = null

    const clearReconnectTimer = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
    }

    const clearViewportTimer = () => {
      if (viewportThrottleTimerRef.current !== null) {
        window.clearTimeout(viewportThrottleTimerRef.current)
        viewportThrottleTimerRef.current = null
      }
      pendingViewportRef.current = null
    }

    const upsertRemoteParticipant = (channel: string, name: string, color: string) => {
      const existing = remoteParticipantsMapRef.current.get(channel)
      if (existing && existing.name === name && existing.color === color) {
        return
      }
      remoteParticipantsMapRef.current.set(channel, { channel, name, color })
      setRemoteParticipants(Array.from(remoteParticipantsMapRef.current.values()))
    }

    const removeRemoteChannel = (channel: string) => {
      cursorStore.remove(channel)
      if (remoteParticipantsMapRef.current.delete(channel)) {
        setRemoteParticipants(Array.from(remoteParticipantsMapRef.current.values()))
      }
      setRemoteSelections((prev) => {
        if (!(channel in prev)) return prev
        const next = { ...prev }
        delete next[channel]
        return next
      })
      setRemoteViewports((prev) => {
        if (!(channel in prev)) return prev
        const next = { ...prev }
        delete next[channel]
        return next
      })
    }

    const pruneByActiveNames = (activeNames: string[]) => {
      const nameSet = new Set(activeNames)
      let participantsChanged = false
      for (const [channel, participant] of remoteParticipantsMapRef.current.entries()) {
        if (!nameSet.has(participant.name)) {
          remoteParticipantsMapRef.current.delete(channel)
          cursorStore.remove(channel)
          participantsChanged = true
        }
      }
      if (participantsChanged) {
        setRemoteParticipants(Array.from(remoteParticipantsMapRef.current.values()))
      }
      setRemoteSelections((prev) => {
        let changed = false
        const next: Record<string, RemoteSelection> = {}
        for (const [channel, sel] of Object.entries(prev)) {
          if (nameSet.has(sel.name)) {
            next[channel] = sel
          } else {
            changed = true
          }
        }
        return changed ? next : prev
      })
      setRemoteViewports((prev) => {
        let changed = false
        const next: Record<string, RemoteViewport> = {}
        for (const [channel, vp] of Object.entries(prev)) {
          if (nameSet.has(vp.name)) {
            next[channel] = vp
          } else {
            changed = true
          }
        }
        return changed ? next : prev
      })
    }

    const connect = () => {
      if (disposed || revoked) return

      const params = new URLSearchParams()
      params.set("name", displayNameRef.current || translate("common.guest"))
      const accessToken = getAccessToken()
      if (accessToken) {
        params.set("token", accessToken)
      }
      const url = `${WS_BASE_URL}collab/${collabToken}/?${params.toString()}`
      const socket = new WebSocket(url)
      socketRef.current = socket

      socket.onopen = () => {
        if (disposed || revoked) {
          socket.close()
          return
        }
        const wasReconnect = hasConnectedOnce
        hasConnectedOnce = true
        reconnectAttempt = 0
        setStatus("connected")

        // Announce current viewport & selection so peers know our channel & viewport immediately
        const vp = latestViewportRef.current ?? { x: 0, y: 0, zoom: 1 }
        socket.send(
          JSON.stringify({
            type: "viewport_change",
            x: vp.x,
            y: vp.y,
            zoom: vp.zoom,
          }),
        )
        const sel = latestSelectionRef.current
        if (sel.cardIds.length > 0 || sel.editingCardId !== null) {
          const payload = JSON.stringify({
            type: "selection_change",
            cardIds: sel.cardIds,
            editingCardId: sel.editingCardId,
          })
          lastSelectionJsonRef.current = payload
          socket.send(payload)
        }

        if (wasReconnect) {
          onReconnectRef.current?.()
        }
      }

      socket.onmessage = (messageEvent) => {
        try {
          const parsed = JSON.parse(String(messageEvent.data)) as CollabEvent
          if (parsed.type === "presence" || parsed.type === "participants_update") {
            const list = parsed.payload.participants ?? []
            setParticipants(list)
            pruneByActiveNames(list)
            return
          }
          if (parsed.type === "cursor_move") {
            cursorStore.set(parsed.payload)
            upsertRemoteParticipant(parsed.payload.id, parsed.payload.name, parsed.payload.color)
            return
          }
          if (parsed.type === "cursor_leave") {
            removeRemoteChannel(parsed.payload.id)
            return
          }
          if (parsed.type === "selection_change") {
            const { sender_channel, name, color, cardIds, editingCardId } = parsed.payload
            upsertRemoteParticipant(sender_channel, name, color)
            setRemoteSelections((prev) => {
              if (cardIds.length === 0 && editingCardId === null) {
                if (!(sender_channel in prev)) return prev
                const next = { ...prev }
                delete next[sender_channel]
                return next
              }
              return {
                ...prev,
                [sender_channel]: {
                  channel: sender_channel,
                  name,
                  color,
                  cardIds,
                  editingCardId,
                },
              }
            })
            return
          }
          if (parsed.type === "viewport_change") {
            const { sender_channel, name, color, x, y, zoom } = parsed.payload
            upsertRemoteParticipant(sender_channel, name, color)
            setRemoteViewports((prev) => ({
              ...prev,
              [sender_channel]: {
                channel: sender_channel,
                name,
                color,
                x,
                y,
                zoom,
              },
            }))
            return
          }
          if (parsed.type === "collab_revoked") {
            revoked = true
            clearReconnectTimer()
            clearViewportTimer()
            clearRemoteState()
            setStatus("revoked")
            onEventRef.current(parsed)
            socket.close()
            return
          }
          onEventRef.current(parsed)
        } catch {
          // Ignore malformed websocket frames
        }
      }

      socket.onclose = (closeEvent) => {
        clearViewportTimer()
        clearRemoteState()
        if (socketRef.current === socket) {
          socketRef.current = null
        }
        if (revoked || closeEvent.code === 4403) {
          const alreadyRevoked = revoked
          revoked = true
          clearReconnectTimer()
          setStatus("revoked")
          if (!alreadyRevoked) {
            onEventRef.current({ type: "collab_revoked", payload: {} })
          }
          return
        }
        if (disposed) {
          setStatus("disconnected")
          return
        }
        if (reconnectAttempt >= MAX_RECONNECT_ATTEMPTS) {
          setStatus("disconnected")
          return
        }
        setStatus("reconnecting")
        const delay = Math.min(
          MAX_RECONNECT_DELAY_MS,
          INITIAL_RECONNECT_DELAY_MS * 2 ** reconnectAttempt,
        )
        reconnectAttempt += 1
        clearReconnectTimer()
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null
          connect()
        }, delay)
      }

      socket.onerror = () => {
        // onclose will handle state transitions and reconnection scheduling
      }
    }

    connect()

    return () => {
      disposed = true
      clearReconnectTimer()
      clearViewportTimer()
      clearRemoteState()
      const current = socketRef.current
      socketRef.current = null
      if (current) {
        current.close()
      }
      setStatus("disconnected")
    }
  }, [collabToken, cursorStore])

  const sendCursor = useCallback((x: number, y: number) => {
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    const now = performance.now()
    if (now - lastCursorSentRef.current < 50) return
    lastCursorSentRef.current = now
    socket.send(JSON.stringify({ type: "cursor_move", x, y }))
  }, [])

  const sendSelection = useCallback((cardIds: number[], editingCardId: number | null) => {
    latestSelectionRef.current = { cardIds, editingCardId }
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return
    const payload = JSON.stringify({
      type: "selection_change",
      cardIds,
      editingCardId,
    })
    if (payload === lastSelectionJsonRef.current) return
    lastSelectionJsonRef.current = payload
    socket.send(payload)
  }, [])

  const sendViewport = useCallback((x: number, y: number, zoom: number) => {
    latestViewportRef.current = { x, y, zoom }
    const socket = socketRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) return

    const flush = (vp: { x: number; y: number; zoom: number }) => {
      const currentSocket = socketRef.current
      if (!currentSocket || currentSocket.readyState !== WebSocket.OPEN) return
      lastViewportSentRef.current = performance.now()
      currentSocket.send(
        JSON.stringify({
          type: "viewport_change",
          x: vp.x,
          y: vp.y,
          zoom: vp.zoom,
        }),
      )
    }

    const now = performance.now()
    const elapsed = now - lastViewportSentRef.current
    if (elapsed >= VIEWPORT_THROTTLE_MS) {
      if (viewportThrottleTimerRef.current !== null) {
        window.clearTimeout(viewportThrottleTimerRef.current)
        viewportThrottleTimerRef.current = null
      }
      pendingViewportRef.current = null
      flush({ x, y, zoom })
    } else {
      pendingViewportRef.current = { x, y, zoom }
      if (viewportThrottleTimerRef.current === null) {
        viewportThrottleTimerRef.current = window.setTimeout(() => {
          viewportThrottleTimerRef.current = null
          const pending = pendingViewportRef.current
          pendingViewportRef.current = null
          if (pending) {
            flush(pending)
          }
        }, VIEWPORT_THROTTLE_MS - elapsed)
      }
    }
  }, [])

  const effectiveStatus: ConnectionStatus = collabToken ? status : "disconnected"

  return {
    participants,
    remoteParticipants,
    remoteSelections,
    remoteViewports,
    cursorStore: cursorStore as CursorStore,
    connected: effectiveStatus === "connected",
    status: effectiveStatus,
    sendCursor,
    sendSelection,
    sendViewport,
  }
}
