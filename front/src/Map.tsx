import { useState, useRef, useEffect, useCallback, useMemo } from "react"
import CardItem, { type RemoteCardSelector } from "./CardItem"
import ContextMenu, { type ContextMenuState } from "./ContextMenu"
import Minimap from "./Minimap"
import RemoteCursors from "./RemoteCursors"
import type { CursorStore, RemoteSelection } from "./useCollabSocket"
import type {
  ArrowMode,
  BackgroundPattern,
  Card,
  CardType,
  Side,
  Mode,
  Wire,
  WireStyle,
} from "./types"
import { attachWindowPointerDrag } from "./utils/pointerDrag"
import { hasStickerDragData, parseStickerDragData } from "./utils/stickerDrag"
import type { AlignAction, DistributeAction } from "./utils/alignCards"
import { useI18n } from "./i18nContext"

type CardPositionSnapshot = { id: number; x: number; y: number }

type Props = {
  cards: Card[]
  selectedIds: number[]
  setSelectedIds: (ids: number[]) => void
  toggleCardSelection: (id: number, shiftKey: boolean) => void
  readOnly?: boolean
  snapToGrid: boolean
  addCardAt: (cardType: CardType, x: number, y: number) => void
  onAddStickerAt?: (stickerId: string, defaultColor: string, x: number, y: number) => void
  onDropImageFiles?: (files: File[], coords: { x: number; y: number }) => void
  onQuickConnectCreateCard?: (fromId: number, fromSide: Side, x: number, y: number) => void
  onAlignCards: (action: AlignAction) => void
  onDistributeCards: (action: DistributeAction) => void
  viewportCenterRef?: React.MutableRefObject<(() => { x: number; y: number }) | null>
  mouseWorldPosRef?: React.MutableRefObject<{ x: number; y: number } | null>
  autoEditCardId?: number | null
  onAutoEditConsumed?: () => void
  updateCardsPositions: (positions: CardPositionSnapshot[]) => void
  saveCardsPositions: (
    nextPositions: CardPositionSnapshot[],
    previousPositions: CardPositionSnapshot[],
  ) => void
  updateCardText: (id: number, text: string) => void
  saveCardText: (id: number, text: string, previousText?: string) => void
  uploadCardImage: (id: number, file: File) => void
  saveCardImageUrl: (id: number, imageUrl: string) => void
  updateCardPositionAndSize: (id: number, x: number, y: number, width: number, height: number) => void
  saveCardPositionAndSize: (
    id: number,
    x: number,
    y: number,
    width: number,
    height: number,
    previous?: { x: number; y: number; width: number; height: number },
  ) => void
  changeCardZIndex: (id: number, delta: number) => void
  openCardCustomization: (id: number) => void
  removeCard: (id: number) => void
  mode: Mode
  wires: Wire[]
  addWire: (fromId: number, fromSide: Side, toId: number, toSide: Side) => void
  selectedWire: number | null
  setSelectedWire: (id: number | null) => void
  backgroundColor?: string
  backgroundPattern?: BackgroundPattern
  defaultWireColor?: string
  defaultWireStyle?: WireStyle
  focusTarget?: { x: number; y: number; seq: number } | null
  cameraCommand?: { kind: "zoom_in" | "zoom_out" | "zoom_reset" | "fit"; seq: number } | null
  cursorStore?: CursorStore
  remoteSelections?: Record<string, RemoteSelection>
  followedViewport?: { x: number; y: number; zoom: number } | null
  onStopFollowing?: () => void
  onViewportChange?: (x: number, y: number, zoom: number) => void
  onPointerMoveWorld?: (x: number, y: number) => void
  onRequestImageUrl?: (cardId: number, currentUrl: string) => void
  onEditingCardChange?: (cardId: number | null) => void
  onOpenComments?: (cardId: number) => void
  onToggleReaction?: (cardId: number, emoji: string) => void
}

type LassoRect = {
  startX: number
  startY: number
  currentX: number
  currentY: number
} | null

const GRID_STEP = 20
const LONG_PRESS_DELAY_MS = 500
const LONG_PRESS_MOVE_THRESHOLD_PX = 8
const snapCoord = (value: number, enabled: boolean) =>
  enabled ? Math.round(value / GRID_STEP) * GRID_STEP : value

let labelMeasureCtx: CanvasRenderingContext2D | null | undefined

function measureWireLabelWidth(text: string): number {
  if (labelMeasureCtx === undefined && typeof document !== "undefined") {
    const canvas = document.createElement("canvas")
    labelMeasureCtx = canvas.getContext("2d")
    if (labelMeasureCtx) {
      labelMeasureCtx.font = "600 12px system-ui, -apple-system, sans-serif"
    }
  }
  const textWidth = labelMeasureCtx
    ? labelMeasureCtx.measureText(text).width
    : text.length * 8.5
  return Math.max(36, Math.ceil(textWidth) + 24)
}

type DraftWire = {
  fromId: number
  fromSide: Side
  currentX: number
  currentY: number
} | null

const getAnchorPosition = (card: Card, side: Side) => {
  switch (side) {
    case "n":
      return { x: card.x, y: card.y - card.height / 2 }
    case "s":
      return { x: card.x, y: card.y + card.height / 2 }
    case "w":
      return { x: card.x - card.width / 2, y: card.y }
    case "e":
      return { x: card.x + card.width / 2, y: card.y }
  }
}

const getControlOffset = (side: Side, distance: number) => {
  switch (side) {
    case "n":
      return { dx: 0, dy: -distance }
    case "s":
      return { dx: 0, dy: distance }
    case "w":
      return { dx: -distance, dy: 0 }
    case "e":
      return { dx: distance, dy: 0 }
  }
}

const buildWirePath = (
  start: { x: number; y: number },
  end: { x: number; y: number },
  fromSide: Side,
  toSide: Side,
  style: WireStyle,
) => {
  if (style === "straight" || style === "dashed") {
    return `M ${start.x} ${start.y} L ${end.x} ${end.y}`
  }
  const dist = Math.max(40, Math.min(180, Math.hypot(end.x - start.x, end.y - start.y) * 0.45))
  const c1 = getControlOffset(fromSide, dist)
  const c2 = getControlOffset(toSide, dist)
  return `M ${start.x} ${start.y} C ${start.x + c1.dx} ${start.y + c1.dy}, ${end.x + c2.dx} ${end.y + c2.dy}, ${end.x} ${end.y}`
}

const Map = ({
  cards,
  selectedIds,
  setSelectedIds,
  toggleCardSelection,
  readOnly = false,
  snapToGrid,
  addCardAt,
  onAddStickerAt,
  onDropImageFiles,
  onQuickConnectCreateCard,
  onAlignCards,
  onDistributeCards,
  viewportCenterRef,
  mouseWorldPosRef,
  autoEditCardId,
  onAutoEditConsumed,
  updateCardsPositions,
  saveCardsPositions,
  updateCardText,
  saveCardText,
  uploadCardImage,
  saveCardImageUrl,
  updateCardPositionAndSize,
  saveCardPositionAndSize,
  changeCardZIndex,
  openCardCustomization,
  removeCard,
  mode,
  wires,
  addWire,
  selectedWire,
  setSelectedWire,
  backgroundColor,
  backgroundPattern = "dots",
  defaultWireColor,
  defaultWireStyle = "curved",
  focusTarget,
  cameraCommand,
  cursorStore,
  remoteSelections,
  followedViewport = null,
  onStopFollowing,
  onViewportChange,
  onPointerMoveWorld,
  onRequestImageUrl,
  onEditingCardChange,
  onOpenComments,
  onToggleReaction,
}: Props) => {
  const { t } = useI18n()
  const [camera, setCamera] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [draftWire, setDraftWire] = useState<DraftWire>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)
  const [lasso, setLasso] = useState<LassoRect>(null)
  const [isStickerDragOver, setIsStickerDragOver] = useState(false)
  const [isImageDragOver, setIsImageDragOver] = useState(false)
  const suppressNextCardClickRef = useRef(false)
  const suppressNextCanvasClickRef = useRef(false)
  const activeDragCleanupRef = useRef<(() => void) | null>(null)
  const touchPointersRef = useRef(new globalThis.Map<number, { x: number; y: number }>())
  const pinchStateRef = useRef<{ dist: number; midX: number; midY: number } | null>(null)
  const isPinchingRef = useRef(false)
  const longPressRef = useRef<{
    timerId: number
    pointerId: number
    startX: number
    startY: number
  } | null>(null)

  const cancelActiveDrag = useCallback(() => {
    if (activeDragCleanupRef.current) {
      activeDragCleanupRef.current()
      activeDragCleanupRef.current = null
    }
  }, [])

  const cancelLongPress = useCallback(() => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current.timerId)
      longPressRef.current = null
    }
  }, [])

  const startTrackedDrag = useCallback(
    (onMove: (event: PointerEvent) => void, onUp?: (event: PointerEvent) => void) => {
      cancelActiveDrag()
      const cleanup = attachWindowPointerDrag(onMove, (upEvent) => {
        if (activeDragCleanupRef.current === cleanup) {
          activeDragCleanupRef.current = null
        }
        onUp?.(upEvent)
      })
      activeDragCleanupRef.current = cleanup
      return cleanup
    },
    [cancelActiveDrag],
  )

  const scheduleLongPress = useCallback(
    (pointerId: number, clientX: number, clientY: number, onTrigger: () => void) => {
      cancelLongPress()
      const timerId = window.setTimeout(() => {
        longPressRef.current = null
        cancelActiveDrag()
        suppressNextCanvasClickRef.current = true
        suppressNextCardClickRef.current = true
        onTrigger()
      }, LONG_PRESS_DELAY_MS)
      longPressRef.current = {
        timerId,
        pointerId,
        startX: clientX,
        startY: clientY,
      }
    },
    [cancelLongPress, cancelActiveDrag],
  )

  useEffect(() => {
    return () => {
      cancelLongPress()
      cancelActiveDrag()
    }
  }, [cancelLongPress, cancelActiveDrag])

  // Références miroir pour accéder aux valeurs à jour dans les écouteurs fenêtre
  const cameraRef = useRef(camera)
  const zoomRef = useRef(zoom)
  const readOnlyRef = useRef(readOnly)
  const onStopFollowingRef = useRef(onStopFollowing)

  useEffect(() => {
    cameraRef.current = camera
  }, [camera])

  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  useEffect(() => {
    readOnlyRef.current = readOnly
  }, [readOnly])

  useEffect(() => {
    onStopFollowingRef.current = onStopFollowing
  }, [onStopFollowing])

  useEffect(() => {
    onViewportChange?.(camera.x, camera.y, zoom)
  }, [camera.x, camera.y, zoom, onViewportChange])

  // Smooth camera sync while following a remote collaborator
  useEffect(() => {
    if (!followedViewport) return
    let frameId = 0
    const targetX = followedViewport.x
    const targetY = followedViewport.y
    const targetZoom = Math.min(Math.max(followedViewport.zoom, 0.1), 5)

    const step = () => {
      const curCam = cameraRef.current
      const curZoom = zoomRef.current
      const dx = targetX - curCam.x
      const dy = targetY - curCam.y
      const dz = targetZoom - curZoom

      if (Math.hypot(dx, dy) < 0.5 && Math.abs(dz) < 0.002) {
        cameraRef.current = { x: targetX, y: targetY }
        zoomRef.current = targetZoom
        setCamera({ x: targetX, y: targetY })
        setZoom(targetZoom)
        return
      }

      const nextCam = {
        x: curCam.x + dx * 0.22,
        y: curCam.y + dy * 0.22,
      }
      const nextZoom = curZoom + dz * 0.22
      cameraRef.current = nextCam
      zoomRef.current = nextZoom
      setCamera(nextCam)
      setZoom(nextZoom)
      frameId = window.requestAnimationFrame(step)
    }

    frameId = window.requestAnimationFrame(step)
    return () => {
      window.cancelAnimationFrame(frameId)
    }
  }, [followedViewport])

  useEffect(() => {
    if (!focusTarget) return
    onStopFollowingRef.current?.()
    const nextCamera = {
      x: -focusTarget.x * zoomRef.current,
      y: -focusTarget.y * zoomRef.current,
    }
    cameraRef.current = nextCamera
    setCamera(nextCamera)
  }, [focusTarget])

  const cardsRef = useRef(cards)
  const selectedIdsRef = useRef(selectedIds)
  const modeRef = useRef(mode)
  const snapToGridRef = useRef(snapToGrid)

  useEffect(() => {
    cardsRef.current = cards
  }, [cards])

  useEffect(() => {
    selectedIdsRef.current = selectedIds
  }, [selectedIds])

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  useEffect(() => {
    snapToGridRef.current = snapToGrid
  }, [snapToGrid])

  useEffect(() => {
    if (!cameraCommand) return
    onStopFollowingRef.current?.()
    if (cameraCommand.kind === "zoom_in") {
      const nextZoom = Math.min(Math.max(zoomRef.current * 1.2, 0.1), 5)
      zoomRef.current = nextZoom
      setZoom(nextZoom)
    } else if (cameraCommand.kind === "zoom_out") {
      const nextZoom = Math.min(Math.max(zoomRef.current / 1.2, 0.1), 5)
      zoomRef.current = nextZoom
      setZoom(nextZoom)
    } else if (cameraCommand.kind === "zoom_reset") {
      zoomRef.current = 1
      setZoom(1)
    } else if (cameraCommand.kind === "fit") {
      const currentCards = cardsRef.current
      if (currentCards.length === 0) {
        zoomRef.current = 1
        cameraRef.current = { x: 0, y: 0 }
        setZoom(1)
        setCamera({ x: 0, y: 0 })
        return
      }
      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity
      for (const card of currentCards) {
        minX = Math.min(minX, card.x - card.width / 2)
        maxX = Math.max(maxX, card.x + card.width / 2)
        minY = Math.min(minY, card.y - card.height / 2)
        maxY = Math.max(maxY, card.y + card.height / 2)
      }
      const contentW = Math.max(120, maxX - minX + 160)
      const contentH = Math.max(120, maxY - minY + 160)
      const nextZoom = Math.min(
        1.5,
        Math.max(0.15, Math.min(window.innerWidth / contentW, window.innerHeight / contentH)),
      )
      const nextCamera = {
        x: -((minX + maxX) / 2) * nextZoom,
        y: -((minY + maxY) / 2) * nextZoom,
      }
      zoomRef.current = nextZoom
      cameraRef.current = nextCamera
      setZoom(nextZoom)
      setCamera(nextCamera)
    }
  }, [cameraCommand])

  // Gestion du zoom (Ctrl+molette ou pincement trackpad)
  useEffect(() => {
    const surMolette = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      onStopFollowingRef.current?.()

      const facteur = Math.exp(-e.deltaY * 0.0015)
      const zoomActuel = zoomRef.current
      const nouveauZoom = Math.min(Math.max(zoomActuel * facteur, 0.1), 5)
      const ratio = nouveauZoom / zoomActuel

      const sourisX = e.clientX - window.innerWidth / 2
      const sourisY = e.clientY - window.innerHeight / 2

      const cameraActuelle = cameraRef.current
      const nouvelleCameraX = sourisX - (sourisX - cameraActuelle.x) * ratio
      const nouvelleCameraY = sourisY - (sourisY - cameraActuelle.y) * ratio

      zoomRef.current = nouveauZoom
      cameraRef.current = { x: nouvelleCameraX, y: nouvelleCameraY }

      setZoom(nouveauZoom)
      setCamera({ x: nouvelleCameraX, y: nouvelleCameraY })
    }

    window.addEventListener("wheel", surMolette, { passive: false })
    return () => window.removeEventListener("wheel", surMolette)
  }, [])

  // Pinch-to-zoom, 2-finger pan, and long-press cancellation for touch pointers
  useEffect(() => {
    const handleWindowPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return

      const lp = longPressRef.current
      if (lp && lp.pointerId === e.pointerId) {
        if (Math.hypot(e.clientX - lp.startX, e.clientY - lp.startY) > LONG_PRESS_MOVE_THRESHOLD_PX) {
          cancelLongPress()
        }
      }

      if (!touchPointersRef.current.has(e.pointerId)) return
      touchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

      if (touchPointersRef.current.size >= 2) {
        const pts = Array.from(touchPointersRef.current.values())
        const p1 = pts[0]
        const p2 = pts[1]
        const newDist = Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y))
        const newMidX = (p1.x + p2.x) / 2
        const newMidY = (p1.y + p2.y) / 2

        const prev = pinchStateRef.current
        if (prev) {
          const distRatio = newDist / prev.dist
          const currentZoom = zoomRef.current
          const nextZoom = Math.min(Math.max(currentZoom * distRatio, 0.1), 5)
          const actualRatio = nextZoom / currentZoom

          const halfW = window.innerWidth / 2
          const halfH = window.innerHeight / 2
          const prevRelX = prev.midX - halfW
          const prevRelY = prev.midY - halfH
          const newRelX = newMidX - halfW
          const newRelY = newMidY - halfH

          const currentCam = cameraRef.current
          const nextCameraX = newRelX - (prevRelX - currentCam.x) * actualRatio
          const nextCameraY = newRelY - (prevRelY - currentCam.y) * actualRatio

          zoomRef.current = nextZoom
          cameraRef.current = { x: nextCameraX, y: nextCameraY }
          setZoom(nextZoom)
          setCamera({ x: nextCameraX, y: nextCameraY })
        }

        pinchStateRef.current = { dist: newDist, midX: newMidX, midY: newMidY }
      }
    }

    const handleWindowPointerEnd = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return

      if (longPressRef.current && longPressRef.current.pointerId === e.pointerId) {
        cancelLongPress()
      }

      touchPointersRef.current.delete(e.pointerId)

      if (touchPointersRef.current.size < 2) {
        pinchStateRef.current = null
      }

      if (touchPointersRef.current.size === 0) {
        if (isPinchingRef.current) {
          isPinchingRef.current = false
        }
        if (suppressNextCanvasClickRef.current || suppressNextCardClickRef.current) {
          window.setTimeout(() => {
            suppressNextCanvasClickRef.current = false
            suppressNextCardClickRef.current = false
          }, 50)
        }
      }
    }

    window.addEventListener("pointermove", handleWindowPointerMove)
    window.addEventListener("pointerup", handleWindowPointerEnd)
    window.addEventListener("pointercancel", handleWindowPointerEnd)
    return () => {
      window.removeEventListener("pointermove", handleWindowPointerMove)
      window.removeEventListener("pointerup", handleWindowPointerEnd)
      window.removeEventListener("pointercancel", handleWindowPointerEnd)
    }
  }, [cancelLongPress])

  const screenToWorld = useCallback(
    (screenX: number, screenY: number) => ({
      x: (screenX - window.innerWidth / 2 - cameraRef.current.x) / zoomRef.current,
      y: (screenY - window.innerHeight / 2 - cameraRef.current.y) / zoomRef.current,
    }),
    [],
  )

  useEffect(() => {
    if (!viewportCenterRef) return
    viewportCenterRef.current = () => {
      const world = screenToWorld(window.innerWidth / 2, window.innerHeight / 2)
      return {
        x: snapCoord(world.x, snapToGridRef.current),
        y: snapCoord(world.y, snapToGridRef.current),
      }
    }
    return () => {
      viewportCenterRef.current = null
    }
  }, [viewportCenterRef, screenToWorld])

  const hasFileDragData = (dataTransfer: DataTransfer | null) => {
    if (!dataTransfer || hasStickerDragData(dataTransfer)) return false
    return Array.from(dataTransfer.types).includes("Files")
  }

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (readOnly) return
    if (onAddStickerAt && hasStickerDragData(e.dataTransfer)) {
      e.preventDefault()
      e.dataTransfer.dropEffect = "copy"
      if (!isStickerDragOver) {
        setIsStickerDragOver(true)
      }
      return
    }
    if (onDropImageFiles && hasFileDragData(e.dataTransfer)) {
      e.preventDefault()
      e.dataTransfer.dropEffect = "copy"
      if (!isImageDragOver) {
        setIsImageDragOver(true)
      }
    }
  }

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsStickerDragOver(false)
      setIsImageDragOver(false)
    }
  }

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setIsStickerDragOver(false)
    setIsImageDragOver(false)
    if (readOnly) return

    if (onAddStickerAt) {
      const payload = parseStickerDragData(e.dataTransfer)
      if (payload) {
        e.preventDefault()
        const world = screenToWorld(e.clientX, e.clientY)
        const x = snapCoord(world.x, snapToGridRef.current)
        const y = snapCoord(world.y, snapToGridRef.current)
        onAddStickerAt(payload.stickerId, payload.defaultColor, x, y)
        return
      }
    }

    if (onDropImageFiles && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      e.preventDefault()
      const world = screenToWorld(e.clientX, e.clientY)
      const x = snapCoord(world.x, snapToGridRef.current)
      const y = snapCoord(world.y, snapToGridRef.current)
      onDropImageFiles(Array.from(e.dataTransfer.files), { x, y })
    }
  }

  const blurActiveTextInput = useCallback(() => {
    const active = document.activeElement
    if (
      active instanceof HTMLElement &&
      (active.tagName === "TEXTAREA" || active.tagName === "INPUT")
    ) {
      active.blur()
    }
  }, [])

  const handleCardSelect = useCallback(
    (id: number, shiftKey: boolean) => {
      if (suppressNextCardClickRef.current) {
        suppressNextCardClickRef.current = false
        return
      }
      toggleCardSelection(id, shiftKey)
    },
    [toggleCardSelection],
  )

  const handleRootPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return
    const target = e.target as HTMLElement | null
    if (target?.closest("[data-map-overlay]")) return

    touchPointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

    if (touchPointersRef.current.size >= 2) {
      cancelLongPress()
      cancelActiveDrag()
      setDraftWire(null)
      setLasso(null)
      isPinchingRef.current = true
      suppressNextCanvasClickRef.current = true
      suppressNextCardClickRef.current = true
      onStopFollowingRef.current?.()

      const pts = Array.from(touchPointersRef.current.values())
      const p1 = pts[0]
      const p2 = pts[1]
      pinchStateRef.current = {
        dist: Math.max(1, Math.hypot(p2.x - p1.x, p2.y - p1.y)),
        midX: (p1.x + p2.x) / 2,
        midY: (p1.y + p2.y) / 2,
      }
    }
  }

  const handlePointerDown = useCallback(
    (cardId: number, e: React.PointerEvent) => {
      e.stopPropagation()
      if (isPinchingRef.current || touchPointersRef.current.size >= 2) return
      if (e.button !== 0) return

      if (e.pointerType === "touch" && !readOnlyRef.current) {
        const lpX = e.clientX
        const lpY = e.clientY
        scheduleLongPress(e.pointerId, lpX, lpY, () => {
          if (readOnlyRef.current) return
          if (!selectedIdsRef.current.includes(cardId)) {
            setSelectedIds([cardId])
          }
          setSelectedWire(null)
          setContextMenu({
            kind: "card",
            clientX: lpX,
            clientY: lpY,
            cardId,
          })
        })
      }

      if (modeRef.current === "connect") return
      blurActiveTextInput()
      e.preventDefault()

      if (readOnlyRef.current) {
        if (!e.shiftKey) {
          setSelectedIds([cardId])
          setSelectedWire(null)
        }
        return
      }

      const currentSelected = selectedIdsRef.current
      let dragIds: number[]
      if (e.shiftKey) {
        return
      } else if (currentSelected.includes(cardId)) {
        dragIds = currentSelected
      } else {
        dragIds = [cardId]
        setSelectedIds([cardId])
      }
      setSelectedWire(null)

      // Frames : embarquer les cartes dont le centre est dans le cadre
      const dragIdSet = new Set(dragIds)
      const draggedFrames = cardsRef.current.filter(
        (card) => dragIdSet.has(card.id) && card.card_type === "frame",
      )
      if (draggedFrames.length > 0) {
        for (const child of cardsRef.current) {
          if (child.card_type === "frame" || dragIdSet.has(child.id)) continue
          const inside = draggedFrames.some(
            (f) =>
              Math.abs(child.x - f.x) <= f.width / 2 && Math.abs(child.y - f.y) <= f.height / 2,
          )
          if (inside) dragIdSet.add(child.id)
        }
      }

      const movingCards = cardsRef.current.filter((card) => dragIdSet.has(card.id))
      if (movingCards.length === 0) return

      const startSourisX = e.clientX
      const startSourisY = e.clientY
      const isTouch = e.pointerType === "touch"
      const startPositions: CardPositionSnapshot[] = movingCards.map((c) => ({
        id: c.id,
        x: c.x,
        y: c.y,
      }))
      let latestPositions = startPositions
      let moved = false

      startTrackedDrag(
        (moveEvent) => {
          if (
            isTouch &&
            !moved &&
            Math.hypot(moveEvent.clientX - startSourisX, moveEvent.clientY - startSourisY) <= 4
          ) {
            return
          }
          const dx = (moveEvent.clientX - startSourisX) / zoomRef.current
          const dy = (moveEvent.clientY - startSourisY) / zoomRef.current
          const snap = snapToGridRef.current
          latestPositions = startPositions.map((pos) => ({
            id: pos.id,
            x: snapCoord(pos.x + dx, snap),
            y: snapCoord(pos.y + dy, snap),
          }))
          moved = true
          updateCardsPositions(latestPositions)
        },
        () => {
          if (moved) {
            suppressNextCardClickRef.current = true
            window.setTimeout(() => {
              suppressNextCardClickRef.current = false
            }, 0)
            saveCardsPositions(latestPositions, startPositions)
          }
        },
      )
    },
    [
      blurActiveTextInput,
      scheduleLongPress,
      startTrackedDrag,
      setSelectedIds,
      setSelectedWire,
      updateCardsPositions,
      saveCardsPositions,
    ],
  )

  const quandPointeurEnfonceSurFond = (e: React.PointerEvent) => {
    if (isPinchingRef.current || touchPointersRef.current.size >= 2) return
    if (e.button !== 0) return
    blurActiveTextInput()
    e.preventDefault()

    setSelectedWire(null)

    if (e.pointerType === "touch") {
      const lpX = e.clientX
      const lpY = e.clientY
      scheduleLongPress(e.pointerId, lpX, lpY, () => {
        const worldPos = screenToWorld(lpX, lpY)
        setContextMenu({
          kind: "map",
          clientX: lpX,
          clientY: lpY,
          worldX: worldPos.x,
          worldY: worldPos.y,
        })
      })
    }

    // Shift + drag sur le fond : sélection au lasso
    if (e.shiftKey) {
      const startX = e.clientX
      const startY = e.clientY
      let endX = startX
      let endY = startY
      setLasso({ startX, startY, currentX: startX, currentY: startY })

      startTrackedDrag(
        (moveEv) => {
          endX = moveEv.clientX
          endY = moveEv.clientY
          setLasso({ startX, startY, currentX: endX, currentY: endY })
        },
        () => {
          const p1 = screenToWorld(Math.min(startX, endX), Math.min(startY, endY))
          const p2 = screenToWorld(Math.max(startX, endX), Math.max(startY, endY))
          const hitIds = cards
            .filter((card) => {
              const left = card.x - card.width / 2
              const right = card.x + card.width / 2
              const top = card.y - card.height / 2
              const bottom = card.y + card.height / 2
              return right >= p1.x && left <= p2.x && bottom >= p1.y && top <= p2.y
            })
            .map((card) => card.id)
          setSelectedIds(hitIds)
          setLasso(null)
          suppressNextCanvasClickRef.current = true
          window.setTimeout(() => {
            suppressNextCanvasClickRef.current = false
          }, 0)
        },
      )
      return
    }

    setSelectedIds([])

    const sourisDepartX = e.clientX
    const sourisDepartY = e.clientY
    const cameraDepartX = camera.x
    const cameraDepartY = camera.y
    let stoppedFollow = false

    startTrackedDrag((evenementMouvement) => {
      const dx = evenementMouvement.clientX - sourisDepartX
      const dy = evenementMouvement.clientY - sourisDepartY
      if (!stoppedFollow && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
        stoppedFollow = true
        onStopFollowingRef.current?.()
      }
      setCamera({
        x: cameraDepartX + dx,
        y: cameraDepartY + dy,
      })
    })
  }

  const handleStartConnect = useCallback(
    (cardId: number, side: Side, e: React.PointerEvent) => {
      e.stopPropagation()
      if (isPinchingRef.current || touchPointersRef.current.size >= 2) return
      if (readOnlyRef.current || e.button !== 0) return
      e.preventDefault()

      const worldPos = screenToWorld(e.clientX, e.clientY)
      setDraftWire({
        fromId: cardId,
        fromSide: side,
        currentX: worldPos.x,
        currentY: worldPos.y,
      })

      startTrackedDrag(
        (moveEv) => {
          const pos = screenToWorld(moveEv.clientX, moveEv.clientY)
          setDraftWire((prev) => (prev ? { ...prev, currentX: pos.x, currentY: pos.y } : null))
        },
        (upEv) => {
          const target = document.elementFromPoint(upEv.clientX, upEv.clientY) as HTMLElement | null

          if (target && target.dataset.isanchor === "true") {
            const toId = Number(target.dataset.cardid)
            const toSide = target.dataset.side as Side

            if (toId !== cardId) {
              addWire(cardId, side, toId, toSide)
            }
          }

          setDraftWire(null)
        },
      )
    },
    [screenToWorld, startTrackedDrag, addWire],
  )

  const handleStartQuickConnect = useCallback(
    (cardId: number, side: Side, e: React.PointerEvent) => {
      e.stopPropagation()
      if (isPinchingRef.current || touchPointersRef.current.size >= 2) return
      if (readOnlyRef.current || e.button !== 0) return
      e.preventDefault()

      const startClientX = e.clientX
      const startClientY = e.clientY
      const worldPos = screenToWorld(e.clientX, e.clientY)
      setDraftWire({
        fromId: cardId,
        fromSide: side,
        currentX: worldPos.x,
        currentY: worldPos.y,
      })

      startTrackedDrag(
        (moveEv) => {
          const pos = screenToWorld(moveEv.clientX, moveEv.clientY)
          setDraftWire((prev) => (prev ? { ...prev, currentX: pos.x, currentY: pos.y } : null))
        },
        (upEv) => {
          const target = document.elementFromPoint(upEv.clientX, upEv.clientY) as HTMLElement | null
          setDraftWire(null)

          if (target && target.dataset.isanchor === "true") {
            const toId = Number(target.dataset.cardid)
            const toSide = target.dataset.side as Side
            if (toId && toId !== cardId) {
              addWire(cardId, side, toId, toSide)
            }
            return
          }

          const cardEl = target?.closest("[data-cardid]") as HTMLElement | null
          if (cardEl && cardEl.dataset.cardid) {
            const toId = Number(cardEl.dataset.cardid)
            if (toId && toId !== cardId) {
              const targetCard = cardsRef.current.find((c) => c.id === toId)
              const dropWorld = screenToWorld(upEv.clientX, upEv.clientY)
              let bestSide: Side = "w"
              if (targetCard) {
                const sides: Side[] = ["n", "s", "e", "w"]
                let bestDist = Infinity
                for (const candidate of sides) {
                  const anchor = getAnchorPosition(targetCard, candidate)
                  const dist = Math.hypot(anchor.x - dropWorld.x, anchor.y - dropWorld.y)
                  if (dist < bestDist) {
                    bestDist = dist
                    bestSide = candidate
                  }
                }
              }
              addWire(cardId, side, toId, bestSide)
            }
            return
          }

          const dragDist = Math.hypot(upEv.clientX - startClientX, upEv.clientY - startClientY)
          if (dragDist >= 24 && onQuickConnectCreateCard) {
            const dropWorld = screenToWorld(upEv.clientX, upEv.clientY)
            const x = snapCoord(dropWorld.x, snapToGridRef.current)
            const y = snapCoord(dropWorld.y, snapToGridRef.current)
            onQuickConnectCreateCard(cardId, side, x, y)
          }
        },
      )
    },
    [screenToWorld, startTrackedDrag, addWire, onQuickConnectCreateCard],
  )

  const handleMapContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    const worldPos = screenToWorld(e.clientX, e.clientY)
    setContextMenu({
      kind: "map",
      clientX: e.clientX,
      clientY: e.clientY,
      worldX: worldPos.x,
      worldY: worldPos.y,
    })
  }

  const handleCardContextMenu = useCallback(
    (cardId: number, e: React.MouseEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (readOnlyRef.current) return
      if (!selectedIdsRef.current.includes(cardId)) {
        setSelectedIds([cardId])
      }
      setSelectedWire(null)
      setContextMenu({
        kind: "card",
        clientX: e.clientX,
        clientY: e.clientY,
        cardId,
      })
    },
    [setSelectedIds, setSelectedWire],
  )

  const adjustZoom = (factor: number) => {
    onStopFollowingRef.current?.()
    const nextZoom = Math.min(Math.max(zoomRef.current * factor, 0.1), 5)
    zoomRef.current = nextZoom
    setZoom(nextZoom)
  }

  const resetZoom = () => {
    onStopFollowingRef.current?.()
    zoomRef.current = 1
    setZoom(1)
  }

  const navigateToWorld = (worldX: number, worldY: number) => {
    onStopFollowingRef.current?.()
    const nextCamera = { x: -worldX * zoomRef.current, y: -worldY * zoomRef.current }
    cameraRef.current = nextCamera
    setCamera(nextCamera)
  }

  const fitToView = () => {
    onStopFollowingRef.current?.()
    if (cards.length === 0) {
      zoomRef.current = 1
      cameraRef.current = { x: 0, y: 0 }
      setZoom(1)
      setCamera({ x: 0, y: 0 })
      return
    }
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    let maxY = -Infinity
    for (const card of cards) {
      minX = Math.min(minX, card.x - card.width / 2)
      maxX = Math.max(maxX, card.x + card.width / 2)
      minY = Math.min(minY, card.y - card.height / 2)
      maxY = Math.max(maxY, card.y + card.height / 2)
    }
    const contentW = Math.max(120, maxX - minX + 160)
    const contentH = Math.max(120, maxY - minY + 160)
    const nextZoom = Math.min(
      1.5,
      Math.max(0.15, Math.min(window.innerWidth / contentW, window.innerHeight / contentH)),
    )
    const centerX = (minX + maxX) / 2
    const centerY = (minY + maxY) / 2
    const nextCamera = { x: -centerX * nextZoom, y: -centerY * nextZoom }
    zoomRef.current = nextZoom
    cameraRef.current = nextCamera
    setZoom(nextZoom)
    setCamera(nextCamera)
  }

  const cardsById = useMemo(
    () => new globalThis.Map(cards.map((card) => [card.id, card])),
    [cards],
  )

  const remoteSelectorsByCardId = useMemo(() => {
    const map = new globalThis.Map<number, RemoteCardSelector[]>()
    if (!remoteSelections) return map
    for (const sel of Object.values(remoteSelections)) {
      const ids = new Set<number>(sel.cardIds)
      if (sel.editingCardId !== null) {
        ids.add(sel.editingCardId)
      }
      for (const cardId of ids) {
        const list = map.get(cardId)
        const item: RemoteCardSelector = {
          channel: sel.channel,
          name: sel.name,
          color: sel.color,
          isEditing: sel.editingCardId === cardId,
        }
        if (list) {
          list.push(item)
        } else {
          map.set(cardId, [item])
        }
      }
    }
    return map
  }, [remoteSelections])

  const wireMarkers = useMemo(() => {
    const entries: { key: string; fill: string; className: string }[] = [
      { key: "selected", fill: "currentColor", className: "text-accent" },
      { key: "default", fill: "currentColor", className: "text-primary" },
    ]
    const colorToKey = new globalThis.Map<string, string>()
    let idx = 0
    for (const wire of wires) {
      const resolvedColor = wire.color || defaultWireColor || ""
      if (resolvedColor && !colorToKey.has(resolvedColor)) {
        const key = `color-${idx++}`
        colorToKey.set(resolvedColor, key)
        entries.push({ key, fill: resolvedColor, className: "" })
      }
    }
    return { entries, colorToKey }
  }, [wires, defaultWireColor])

  const patternSize = Math.max(10, GRID_STEP * zoom)
  const bgStyle: React.CSSProperties = {
    backgroundColor: backgroundColor || undefined,
    backgroundPosition: `${camera.x}px ${camera.y}px`,
    backgroundSize: `${patternSize}px ${patternSize}px`,
    backgroundImage:
      backgroundPattern === "dots"
        ? "radial-gradient(circle, color-mix(in srgb, currentColor 22%, transparent) 1.25px, transparent 1.25px)"
        : backgroundPattern === "grid"
          ? "linear-gradient(to right, color-mix(in srgb, currentColor 12%, transparent) 1px, transparent 1px), linear-gradient(to bottom, color-mix(in srgb, currentColor 12%, transparent) 1px, transparent 1px)"
          : undefined,
  }

  return (
    <div
      onDragStart={(e) => e.preventDefault()}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPointerDownCapture={handleRootPointerDownCapture}
      onPointerDown={(e) => {
        setContextMenu(null)
        quandPointeurEnfonceSurFond(e)
      }}
      onPointerMove={(e) => {
        const pos = screenToWorld(e.clientX, e.clientY)
        if (mouseWorldPosRef) {
          mouseWorldPosRef.current = pos
        }
        if (onPointerMoveWorld) {
          onPointerMoveWorld(pos.x, pos.y)
        }
      }}
      onPointerLeave={() => {
        if (mouseWorldPosRef) {
          mouseWorldPosRef.current = null
        }
      }}
      onContextMenu={handleMapContextMenu}
      onClick={(e) => {
        if (suppressNextCanvasClickRef.current) {
          suppressNextCanvasClickRef.current = false
          return
        }
        setContextMenu(null)
        if (!e.shiftKey) {
          setSelectedIds([])
        }
        setSelectedWire(null)
      }}
      style={bgStyle}
      className={`relative w-screen h-screen overflow-hidden bg-base-100 text-base-content touch-none ${
        isStickerDragOver || isImageDragOver ? "ring-4 ring-inset ring-primary/50" : ""
      }`}
    >
      <div
        style={{
          transform: `translate(${camera.x}px, ${camera.y}px) scale(${zoom})`,
          transformOrigin: "0 0",
        }}
        className="absolute top-1/2 left-1/2"
      >
        {/* Calque des fils (placé en premier pour être en dessous des cartes) */}
        <svg className="absolute top-0 left-0 overflow-visible pointer-events-none z-0">
          <defs>
            {wireMarkers.entries.map(({ key, fill, className }) => (
              <g key={`markers-${key}`} className={className}>
                <marker
                  id={`arrow-end-${key}`}
                  viewBox="0 0 10 10"
                  refX="8.5"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M 0 1 L 10 5 L 0 9 z" fill={fill} />
                </marker>
                <marker
                  id={`arrow-start-${key}`}
                  viewBox="0 0 10 10"
                  refX="1.5"
                  refY="5"
                  markerWidth="6"
                  markerHeight="6"
                  orient="auto"
                >
                  <path d="M 10 1 L 0 5 L 10 9 z" fill={fill} />
                </marker>
              </g>
            ))}
          </defs>
          {wires.map((wire) => {
            const fromCard = cardsById.get(wire.fromId)
            const toCard = cardsById.get(wire.toId)
            if (!fromCard || !toCard) return null

            const start = getAnchorPosition(fromCard, wire.fromSide)
            const end = getAnchorPosition(toCard, wire.toSide)
            const isSelected = selectedWire === wire.id
            const resolvedColor = wire.color || defaultWireColor || ""
            const markerKey = isSelected
              ? "selected"
              : resolvedColor
                ? (wireMarkers.colorToKey.get(resolvedColor) ?? "default")
                : "default"
            const resolvedStyle: WireStyle = (wire.style || defaultWireStyle) as WireStyle
            const arrowMode: ArrowMode = wire.arrow_mode || "end"
            const strokeWidth = wire.stroke_width ?? 3
            const pathD = buildWirePath(start, end, wire.fromSide, wire.toSide, resolvedStyle)
            const midX = (start.x + end.x) / 2
            const midY = (start.y + end.y) / 2
            const labelText = (wire.label || "").trim()

            return (
              <g
                key={wire.id}
                style={{ cursor: "pointer" }}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  setSelectedIds([])
                  setSelectedWire(wire.id)
                }}
              >
                <path
                  d={pathD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={Math.max(15, strokeWidth + 10) / zoom}
                  pointerEvents="stroke"
                />
                <path
                  d={pathD}
                  fill="none"
                  stroke={isSelected ? "currentColor" : resolvedColor || "currentColor"}
                  strokeWidth={isSelected ? strokeWidth + 2 : strokeWidth}
                  strokeDasharray={resolvedStyle === "dashed" ? "8 6" : undefined}
                  strokeLinecap="round"
                  markerEnd={
                    arrowMode === "end" || arrowMode === "both"
                      ? `url(#arrow-end-${markerKey})`
                      : undefined
                  }
                  markerStart={
                    arrowMode === "both" ? `url(#arrow-start-${markerKey})` : undefined
                  }
                  className={isSelected ? "text-accent" : resolvedColor ? "" : "text-primary"}
                  pointerEvents="none"
                />
                {labelText && (() => {
                  const pillWidth = measureWireLabelWidth(labelText)
                  return (
                    <g transform={`translate(${midX}, ${midY})`} pointerEvents="none">
                      <rect
                        x={-pillWidth / 2}
                        y={-12}
                        width={pillWidth}
                        height={24}
                        rx={12}
                        className="fill-base-100 stroke-base-300"
                        strokeWidth={1.5}
                      />
                      <text
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize={12}
                        fontWeight={600}
                        className="fill-base-content select-none"
                      >
                        {labelText}
                      </text>
                    </g>
                  )
                })()}
              </g>
            )
          })}

          {draftWire && (() => {
            const fromCard = cardsById.get(draftWire.fromId)
            if (!fromCard) return null

            const start = getAnchorPosition(fromCard, draftWire.fromSide)

            return (
              <line
                x1={start.x}
                y1={start.y}
                x2={draftWire.currentX}
                y2={draftWire.currentY}
                stroke="currentColor"
                strokeWidth={3}
                strokeDasharray="6 4"
                className="text-accent"
              />
            )
          })()}
        </svg>

        {cards.map((card) => (
          <CardItem
            key={card.id}
            card={card}
            zoom={zoom}
            snapToGrid={snapToGrid}
            readOnly={readOnly}
            remoteSelectors={remoteSelectorsByCardId.get(card.id)}
            isSelected={selectedIds.includes(card.id)}
            onSelect={handleCardSelect}
            onPointerDown={handlePointerDown}
            updateCardText={updateCardText}
            saveCardText={saveCardText}
            uploadCardImage={uploadCardImage}
            saveCardImageUrl={saveCardImageUrl}
            onRequestImageUrl={onRequestImageUrl}
            updateCardPositionAndSize={updateCardPositionAndSize}
            saveCardPositionAndSize={saveCardPositionAndSize}
            mode={mode}
            onStartConnect={handleStartConnect}
            onStartQuickConnect={handleStartQuickConnect}
            onContextMenu={handleCardContextMenu}
            onEditingCardChange={onEditingCardChange}
            onOpenComments={onOpenComments}
            onToggleReaction={onToggleReaction}
            autoEdit={autoEditCardId === card.id}
            onAutoEditConsumed={onAutoEditConsumed}
          />
        ))}

        {/* Curseurs temps réel des collaborateurs */}
        <RemoteCursors store={cursorStore} zoom={zoom} />
      </div>

      {lasso && (
        <div
          style={{
            left: `${Math.min(lasso.startX, lasso.currentX)}px`,
            top: `${Math.min(lasso.startY, lasso.currentY)}px`,
            width: `${Math.abs(lasso.currentX - lasso.startX)}px`,
            height: `${Math.abs(lasso.currentY - lasso.startY)}px`,
          }}
          className="fixed z-40 border-2 border-primary bg-primary/15 rounded pointer-events-none"
        />
      )}

      <div data-map-overlay="true">
        <Minimap
          cards={cards}
          selectedIds={selectedIds}
          camera={camera}
          zoom={zoom}
          onNavigateToWorld={navigateToWorld}
          onZoomIn={() => adjustZoom(1.2)}
          onZoomOut={() => adjustZoom(1 / 1.2)}
          onZoomReset={resetZoom}
          onFitToView={fitToView}
        />
      </div>

      {isImageDragOver && (
        <div className="fixed inset-4 z-50 rounded-2xl border-2 border-dashed border-primary bg-primary/10 backdrop-blur-[1px] pointer-events-none flex items-center justify-center">
          <div className="px-5 py-3 rounded-xl bg-base-100/95 shadow-xl border border-primary/40 text-sm font-semibold text-primary">
            {t("canvas.dropImages")}
          </div>
        </div>
      )}

      {contextMenu && (
        <div data-map-overlay="true">
          <ContextMenu
            menu={contextMenu}
            zoom={zoom}
            selectedCount={selectedIds.length}
            readOnly={readOnly}
            onClose={() => setContextMenu(null)}
            onAddCardAt={addCardAt}
            onZoomIn={() => adjustZoom(1.2)}
            onZoomOut={() => adjustZoom(1 / 1.2)}
            onZoomReset={resetZoom}
            onDeleteCard={removeCard}
            onChangeZIndex={changeCardZIndex}
            onCustomizeCard={openCardCustomization}
            onAlignCards={onAlignCards}
            onDistributeCards={onDistributeCards}
          />
        </div>
      )}
    </div>
  )
}

export default Map
