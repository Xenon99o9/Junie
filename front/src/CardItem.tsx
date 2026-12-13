import { useState, useRef } from "react"
import type React from "react"
import type { Card, Mode, Side } from "./types"
import { attachWindowPointerDrag } from "./utils/pointerDrag"

type Direction = "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se"

type Props = {
  card: Card
  selected: number | null
  zoom: number
  setSelected: (id: number | null) => void
  onPointerDown: (id: number, e: React.PointerEvent) => void
  updateCardText: (id: number, text: string) => void
  saveCardText: (id: number, text: string) => void
  updateCardPositionAndSize: (id: number, x: number, y: number, width: number, height: number) => void
  saveCardPositionAndSize: (id: number, x: number, y: number, width: number, height: number) => void
  removeCard: (id: number) => void
  mode: Mode
  onStartConnect: (cardId: number, side: Side, e: React.PointerEvent) => void
}

const RESIZE_HANDLES: { dir: Direction; positionClass: string }[] = [
  { dir: "n", positionClass: "-top-1 left-1/2 -translate-x-1/2 cursor-ns-resize" },
  { dir: "s", positionClass: "-bottom-1 left-1/2 -translate-x-1/2 cursor-ns-resize" },
  { dir: "w", positionClass: "top-1/2 -translate-y-1/2 -left-1 cursor-ew-resize" },
  { dir: "e", positionClass: "top-1/2 -translate-y-1/2 -right-1 cursor-ew-resize" },
  { dir: "nw", positionClass: "-top-1 -left-1 cursor-nwse-resize" },
  { dir: "ne", positionClass: "-top-1 -right-1 cursor-nesw-resize" },
  { dir: "sw", positionClass: "-bottom-1 -left-1 cursor-nesw-resize" },
  { dir: "se", positionClass: "-bottom-1 -right-1 cursor-nwse-resize" },
]

const CONNECT_ANCHORS: { side: Side; positionClass: string }[] = [
  { side: "n", positionClass: "-top-2 left-1/2 -translate-x-1/2" },
  { side: "s", positionClass: "-bottom-2 left-1/2 -translate-x-1/2" },
  { side: "w", positionClass: "top-1/2 -translate-y-1/2 -left-2" },
  { side: "e", positionClass: "top-1/2 -translate-y-1/2 -right-2" },
]

const MIN_CARD_SIZE = 50

const CardItem = ({
  card,
  selected,
  zoom,
  setSelected,
  onPointerDown,
  updateCardText,
  saveCardText,
  updateCardPositionAndSize,
  saveCardPositionAndSize,
  removeCard,
  mode,
  onStartConnect,
}: Props) => {
  const [isEditing, setIsEditing] = useState(false)
  const initialTextRef = useRef(card.text)
  const isSelected = selected === card.id
  const editing = isSelected && isEditing

  const handleResize = (dir: Direction, e: React.PointerEvent) => {
    e.stopPropagation()

    const hasX = dir.includes("w") || dir.includes("e")
    const hasY = dir.includes("n") || dir.includes("s")
    const isWest = dir.includes("w")
    const isNorth = dir.includes("n")

    const startX = card.x
    const startY = card.y
    const startW = card.width
    const startH = card.height
    const startMouseX = e.clientX
    const startMouseY = e.clientY

    const anchorX = isWest ? startX + startW / 2 : startX - startW / 2
    const anchorY = isNorth ? startY + startH / 2 : startY - startH / 2
    let finalX = startX
    let finalY = startY
    let finalWidth = startW
    let finalHeight = startH
    let resized = false

    attachWindowPointerDrag(
      (moveEv) => {
        const dx = (moveEv.clientX - startMouseX) / zoom
        const dy = (moveEv.clientY - startMouseY) / zoom

        let newWidth = startW
        let newX = startX
        if (hasX) {
          newWidth = Math.max(MIN_CARD_SIZE, startW + (isWest ? -dx : dx))
          newX = isWest ? anchorX - newWidth / 2 : anchorX + newWidth / 2
        }

        let newHeight = startH
        let newY = startY
        if (hasY) {
          newHeight = Math.max(MIN_CARD_SIZE, startH + (isNorth ? -dy : dy))
          newY = isNorth ? anchorY - newHeight / 2 : anchorY + newHeight / 2
        }

        finalX = newX
        finalY = newY
        finalWidth = newWidth
        finalHeight = newHeight
        resized = true
        updateCardPositionAndSize(card.id, newX, newY, newWidth, newHeight)
      },
      () => {
        if (resized) {
          saveCardPositionAndSize(card.id, finalX, finalY, finalWidth, finalHeight)
        }
      },
    )
  }

  const selectCard = (id: number) => {
    if (mode === "select") {
      setSelected(id)
    }
  }

  return (
    <div
      onClick={(e) => {
        e.stopPropagation()
        selectCard(card.id)
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        initialTextRef.current = card.text
        setIsEditing(true)
      }}
      onPointerDown={(e) => onPointerDown(card.id, e)}
      style={{
        left: `${card.x}px`,
        top: `${card.y}px`,
        width: `${card.width}px`,
        height: `${card.height}px`,
        zIndex: isSelected ? 1000 : card.index,
      }}
      className="absolute -translate-x-1/2 -translate-y-1/2 bg-secondary rounded-lg cursor-grab active:cursor-grabbing"
    >
      <div
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Delete" && isSelected && !editing) {
            e.preventDefault()
            removeCard(card.id)
          }
        }}
        className={`h-full w-full flex items-center justify-center p-2 rounded-lg ${
          isSelected ? "border-4 border-primary" : "border-3 border-neutral"
        }`}
      >
        {editing ? (
          <textarea
            value={card.text}
            onChange={(e) => updateCardText(card.id, e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
            onBlur={(e) => {
              if (e.currentTarget.value !== initialTextRef.current) {
                saveCardText(card.id, e.currentTarget.value)
              }
              setIsEditing(false)
            }}
            className="w-full h-full bg-transparent text-secondary-content text-center outline-none resize-none overflow-hidden cursor-text"
            autoFocus
          />
        ) : (
          <p className="text-secondary-content text-center w-full break-words select-none">
            {card.text}
          </p>
        )}

        {isSelected &&
          RESIZE_HANDLES.map(({ dir, positionClass }) => (
            <div
              key={dir}
              onPointerDown={(e) => handleResize(dir, e)}
              className={`absolute w-3 h-3 bg-base-100 border-2 border-primary rounded-full ${positionClass}`}
            />
          ))}
      </div>

      {/* Pastilles de connexion (visibles uniquement en mode "connect") */}
      {mode === "connect" &&
        CONNECT_ANCHORS.map(({ side, positionClass }) => (
          <div
            key={side}
            data-side={side}
            data-cardid={card.id}
            data-isanchor="true"
            onPointerDown={(e) => onStartConnect(card.id, side, e)}
            className={`absolute w-4 h-4 bg-accent border-2 border-base-100 rounded-full cursor-crosshair z-30 hover:scale-125 transition-transform ${positionClass}`}
          />
        ))}
    </div>
  )
}

export default CardItem
