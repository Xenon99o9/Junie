import { useState, useRef, useEffect } from "react"
import CardItem from "./CardItem"
import ContextMenu, { type ContextMenuState } from "./ContextMenu"
import type { BackgroundPattern, Card, CardType, Side, Mode, Wire, WireStyle } from "./types"
import { attachWindowPointerDrag } from "./utils/pointerDrag"

type Props = {
  cards: Card[]
  selected: number | null
  setSelected: (id: number | null) => void
  addCardAt: (cardType: CardType, x: number, y: number) => void
  updateCardPosition: (id: number, x: number, y: number) => void
  saveCardPosition: (id: number, x: number, y: number, previous?: { x: number; y: number }) => void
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
  selected,
  setSelected,
  addCardAt,
  updateCardPosition,
  saveCardPosition,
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
}: Props) => {
  const [camera, setCamera] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [draftWire, setDraftWire] = useState<DraftWire>(null)
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null)

  // Références miroir pour accéder aux valeurs à jour dans les écouteurs fenêtre
  const cameraRef = useRef(camera)
  const zoomRef = useRef(zoom)

  useEffect(() => {
    cameraRef.current = camera
  }, [camera])

  useEffect(() => {
    zoomRef.current = zoom
  }, [zoom])

  // Gestion du zoom (Ctrl+molette ou pincement trackpad)
  useEffect(() => {
    const surMolette = (e: WheelEvent) => {
      if (!e.ctrlKey) return
      e.preventDefault()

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

  const screenToWorld = (screenX: number, screenY: number) => ({
    x: (screenX - window.innerWidth / 2 - cameraRef.current.x) / zoomRef.current,
    y: (screenY - window.innerHeight / 2 - cameraRef.current.y) / zoomRef.current,
  })

  const handlePointerDown = (cardId: number, e: React.PointerEvent) => {
    e.stopPropagation()
    if (e.button !== 0 || mode === "connect") return

    if (selected !== cardId) {
      setSelected(cardId)
    }

    const currentCard = cards.find((card) => card.id === cardId)
    if (!currentCard) return

    const startSourisX = e.clientX
    const startSourisY = e.clientY
    const startObjetX = currentCard.x
    const startObjetY = currentCard.y
    let finalX = startObjetX
    let finalY = startObjetY
    let moved = false

    attachWindowPointerDrag(
      (moveEvent) => {
        finalX = startObjetX + (moveEvent.clientX - startSourisX) / zoomRef.current
        finalY = startObjetY + (moveEvent.clientY - startSourisY) / zoomRef.current
        moved = true
        updateCardPosition(cardId, finalX, finalY)
      },
      () => {
        if (moved) {
          saveCardPosition(cardId, finalX, finalY, { x: startObjetX, y: startObjetY })
        }
      },
    )
  }

  const quandPointeurEnfonceSurFond = (e: React.PointerEvent) => {
    if (e.button !== 0) return

    setSelected(null)
    setSelectedWire(null)

    const sourisDepartX = e.clientX
    const sourisDepartY = e.clientY
    const cameraDepartX = camera.x
    const cameraDepartY = camera.y

    attachWindowPointerDrag((evenementMouvement) => {
      setCamera({
        x: cameraDepartX + (evenementMouvement.clientX - sourisDepartX),
        y: cameraDepartY + (evenementMouvement.clientY - sourisDepartY),
      })
    })
  }

  const handleStartConnect = (cardId: number, side: Side, e: React.PointerEvent) => {
    e.stopPropagation()
    if (e.button !== 0) return

    const worldPos = screenToWorld(e.clientX, e.clientY)
    setDraftWire({
      fromId: cardId,
      fromSide: side,
      currentX: worldPos.x,
      currentY: worldPos.y,
    })

    attachWindowPointerDrag(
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
  }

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

  const handleCardContextMenu = (cardId: number, e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    setSelected(cardId)
    setSelectedWire(null)
    setContextMenu({
      kind: "card",
      clientX: e.clientX,
      clientY: e.clientY,
      cardId,
    })
  }

  const adjustZoom = (factor: number) => {
    const nextZoom = Math.min(Math.max(zoomRef.current * factor, 0.1), 5)
    zoomRef.current = nextZoom
    setZoom(nextZoom)
  }

  const resetZoom = () => {
    zoomRef.current = 1
    setZoom(1)
  }

  const cardsById = new globalThis.Map(cards.map((card) => [card.id, card]))

  const patternSize = Math.max(12, 24 * zoom)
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
      onPointerDown={(e) => {
        setContextMenu(null)
        quandPointeurEnfonceSurFond(e)
      }}
      onContextMenu={handleMapContextMenu}
      onClick={() => {
        setContextMenu(null)
        setSelected(null)
        setSelectedWire(null)
      }}
      onClickCapture={() => setSelectedWire(null)}
      style={bgStyle}
      className="relative w-screen h-screen overflow-hidden bg-base-100 text-base-content touch-none"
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
          {wires.map((wire) => {
            const fromCard = cardsById.get(wire.fromId)
            const toCard = cardsById.get(wire.toId)
            if (!fromCard || !toCard) return null

            const start = getAnchorPosition(fromCard, wire.fromSide)
            const end = getAnchorPosition(toCard, wire.toSide)
            const isSelected = selectedWire === wire.id
            const resolvedColor = wire.color || defaultWireColor || ""
            const resolvedStyle: WireStyle = (wire.style || defaultWireStyle) as WireStyle
            const strokeWidth = wire.stroke_width ?? 3
            const pathD = buildWirePath(start, end, wire.fromSide, wire.toSide, resolvedStyle)

            return (
              <g
                key={wire.id}
                style={{ cursor: "pointer" }}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  setSelected(null)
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
                  className={isSelected ? "text-accent" : resolvedColor ? "" : "text-primary"}
                  pointerEvents="none"
                />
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
            selected={selected}
            setSelected={setSelected}
            onPointerDown={handlePointerDown}
            updateCardText={updateCardText}
            saveCardText={saveCardText}
            uploadCardImage={uploadCardImage}
            saveCardImageUrl={saveCardImageUrl}
            updateCardPositionAndSize={updateCardPositionAndSize}
            saveCardPositionAndSize={saveCardPositionAndSize}
            removeCard={removeCard}
            mode={mode}
            onStartConnect={handleStartConnect}
            onContextMenu={handleCardContextMenu}
          />
        ))}
      </div>

      {contextMenu && (
        <ContextMenu
          menu={contextMenu}
          zoom={zoom}
          onClose={() => setContextMenu(null)}
          onAddCardAt={addCardAt}
          onZoomIn={() => adjustZoom(1.2)}
          onZoomOut={() => adjustZoom(1 / 1.2)}
          onZoomReset={resetZoom}
          onDeleteCard={removeCard}
          onChangeZIndex={changeCardZIndex}
          onCustomizeCard={openCardCustomization}
        />
      )}
    </div>
  )
}

export default Map
