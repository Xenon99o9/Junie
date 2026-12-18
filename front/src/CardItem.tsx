import { memo, useState, useRef, useEffect } from "react"
import type React from "react"
import { ImagePlus, Link as LinkIcon, MessageSquare, Plus } from "lucide-react"
import type { Card, Direction, Mode, Side } from "./types"
import { CARD_SHADOW_CSS, getFontCss, getStickerById } from "./stickers"
import { attachWindowPointerDrag } from "./utils/pointerDrag"
import { useI18n } from "./i18nContext"
import { MarkdownContent } from "./MarkdownContent"

export type RemoteCardSelector = {
  channel: string
  name: string
  color: string
  isEditing: boolean
}

type Props = {
  card: Card
  isSelected: boolean
  readOnly?: boolean
  remoteSelectors?: RemoteCardSelector[]
  zoom: number
  snapToGrid: boolean
  onSelect: (id: number, shiftKey: boolean) => void
  onPointerDown: (id: number, e: React.PointerEvent) => void
  updateCardText: (id: number, text: string) => void
  saveCardText: (id: number, text: string, previousText?: string) => void
  uploadCardImage: (id: number, file: File) => void
  saveCardImageUrl: (id: number, imageUrl: string) => void
  onRequestImageUrl?: (id: number, currentUrl: string) => void
  updateCardPositionAndSize: (id: number, x: number, y: number, width: number, height: number) => void
  saveCardPositionAndSize: (
    id: number,
    x: number,
    y: number,
    width: number,
    height: number,
    previous?: { x: number; y: number; width: number; height: number },
  ) => void
  mode: Mode
  onStartConnect: (cardId: number, side: Side, e: React.PointerEvent) => void
  onStartQuickConnect?: (cardId: number, side: Side, e: React.PointerEvent) => void
  onContextMenu: (cardId: number, e: React.MouseEvent) => void
  onEditingCardChange?: (cardId: number | null) => void
  autoEdit?: boolean
  onAutoEditConsumed?: () => void
  onOpenComments?: (cardId: number) => void
  onToggleReaction?: (cardId: number, emoji: string) => void
}

const QUICK_REACTIONS = ["👍", "❤️", "🎉", "👀", "🔥", "✅"]

const RESIZE_HANDLES: {
  dir: Direction
  cursorClass: string
  posStyle: React.CSSProperties
  translate: string
}[] = [
  { dir: "n", cursorClass: "cursor-ns-resize", posStyle: { top: 0, left: "50%" }, translate: "translate(-50%, -50%)" },
  { dir: "s", cursorClass: "cursor-ns-resize", posStyle: { bottom: 0, left: "50%" }, translate: "translate(-50%, 50%)" },
  { dir: "w", cursorClass: "cursor-ew-resize", posStyle: { top: "50%", left: 0 }, translate: "translate(-50%, -50%)" },
  { dir: "e", cursorClass: "cursor-ew-resize", posStyle: { top: "50%", right: 0 }, translate: "translate(50%, -50%)" },
  { dir: "nw", cursorClass: "cursor-nwse-resize", posStyle: { top: 0, left: 0 }, translate: "translate(-50%, -50%)" },
  { dir: "ne", cursorClass: "cursor-nesw-resize", posStyle: { top: 0, right: 0 }, translate: "translate(50%, -50%)" },
  { dir: "sw", cursorClass: "cursor-nesw-resize", posStyle: { bottom: 0, left: 0 }, translate: "translate(-50%, 50%)" },
  { dir: "se", cursorClass: "cursor-nwse-resize", posStyle: { bottom: 0, right: 0 }, translate: "translate(50%, 50%)" },
]

const CONNECT_ANCHORS: {
  side: Side
  posStyle: React.CSSProperties
  translate: string
}[] = [
  { side: "n", posStyle: { top: 0, left: "50%" }, translate: "translate(-50%, -50%)" },
  { side: "s", posStyle: { bottom: 0, left: "50%" }, translate: "translate(-50%, 50%)" },
  { side: "w", posStyle: { top: "50%", left: 0 }, translate: "translate(-50%, -50%)" },
  { side: "e", posStyle: { top: "50%", right: 0 }, translate: "translate(50%, -50%)" },
]

const QUICK_CONNECT_HANDLES: {
  side: Side
  getPosStyle: (offset: number) => React.CSSProperties
  translate: string
}[] = [
  { side: "n", getPosStyle: (offset) => ({ top: `${-offset}px`, left: "50%" }), translate: "translate(-50%, -50%)" },
  { side: "s", getPosStyle: (offset) => ({ bottom: `${-offset}px`, left: "50%" }), translate: "translate(-50%, 50%)" },
  { side: "w", getPosStyle: (offset) => ({ top: "50%", left: `${-offset}px` }), translate: "translate(-50%, -50%)" },
  { side: "e", getPosStyle: (offset) => ({ top: "50%", right: `${-offset}px` }), translate: "translate(50%, -50%)" },
]

const MIN_CARD_SIZE = 50
const GRID_STEP = 20
const snapValue = (value: number, enabled: boolean) =>
  enabled ? Math.round(value / GRID_STEP) * GRID_STEP : value

const CardItem = memo(({
  card,
  isSelected,
  readOnly = false,
  remoteSelectors,
  zoom,
  snapToGrid,
  onSelect,
  onPointerDown,
  updateCardText,
  saveCardText,
  uploadCardImage,
  saveCardImageUrl,
  onRequestImageUrl,
  updateCardPositionAndSize,
  saveCardPositionAndSize,
  mode,
  onStartConnect,
  onStartQuickConnect,
  onContextMenu,
  onEditingCardChange,
  autoEdit = false,
  onAutoEditConsumed,
  onOpenComments,
  onToggleReaction,
}: Props) => {
  const { t } = useI18n()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [isEditing, setIsEditing] = useState(false)
  const initialTextRef = useRef(card.text)
  const latestTextRef = useRef(card.text)
  const wasEditingRef = useRef(false)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const cardType = card.card_type || "text"
  const isSticker = cardType === "sticker"
  const hasImage = cardType === "image" || cardType === "image_text"
  const isFrame = cardType === "frame"
  const hasText = cardType === "text" || cardType === "image_text"
  const canEditText = hasText || isFrame
  const editing = !readOnly && isSelected && canEditText && (isEditing || autoEdit)
  const primaryRemoteSelector =
    remoteSelectors && remoteSelectors.length > 0
      ? (remoteSelectors.find((s) => s.isEditing) ?? remoteSelectors[0])
      : null

  useEffect(() => {
    latestTextRef.current = card.text
  }, [card.text])

  useEffect(() => {
    if (!editing) {
      wasEditingRef.current = false
      return
    }
    if (!wasEditingRef.current) {
      initialTextRef.current = latestTextRef.current || ""
      wasEditingRef.current = true
    }
    onEditingCardChange?.(card.id)
    const frame = window.requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      el.focus()
      el.select()
    })
    return () => {
      window.cancelAnimationFrame(frame)
      onEditingCardChange?.(null)
    }
  }, [editing, card.id, onEditingCardChange])
  const imgSrc = card.image || card.image_url || ""
  const sticker = isSticker ? getStickerById(card.sticker_name) : null
  const StickerIcon = sticker?.icon

  const textStyle: React.CSSProperties = {
    fontFamily: getFontCss(card.font_family),
    fontSize: `${card.font_size ?? 16}px`,
    fontWeight: card.font_bold ? 700 : 400,
    fontStyle: card.font_italic ? "italic" : "normal",
    textDecoration: card.font_underline ? "underline" : "none",
    textAlign: card.text_align || "center",
    color: card.text_color || undefined,
  }

  const shape = cardType === "text" ? (card.shape ?? "rect") : "rect"
  const isDiamond = shape === "diamond"
  const baseRadius = isSticker ? 12 : (card.border_radius ?? (isFrame ? 16 : 12))
  const borderRadius = shape === "pill" ? 9999 : shape === "circle" ? card.width : baseRadius
  const borderRadiusCss = shape === "circle" ? "50%" : `${borderRadius}px`
  const borderWidth = isSticker ? 1 : (card.border_width ?? 2)
  const shapeShadow = isSticker ? "none" : CARD_SHADOW_CSS[card.shadow || "md"]
  const boxShadow = isDiamond || isFrame ? "none" : shapeShadow
  const diamondFilter =
    isDiamond && (card.shadow || "md") !== "none"
      ? "drop-shadow(0 4px 6px rgba(0,0,0,0.22))"
      : undefined
  const shapePadding: React.CSSProperties | undefined = isDiamond
    ? { padding: `${card.height * 0.25}px ${card.width * 0.25}px` }
    : shape === "circle"
      ? { padding: `${card.height * 0.146}px ${card.width * 0.146}px` }
      : shape === "pill"
        ? { padding: `4px ${Math.min(card.width, card.height) * 0.3}px` }
        : undefined
  const fillColor = card.background_color || "var(--color-secondary)"
  const diamondStroke = isSelected
    ? "var(--color-primary)"
    : card.border_color || "color-mix(in oklab, var(--color-neutral) 40%, transparent)"
  const invScale = 1 / Math.max(zoom, 0.1)
  const quickConnectOffset = 20 * invScale

  const handleResize = (dir: Direction, e: React.PointerEvent) => {
    e.stopPropagation()
    e.preventDefault()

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
          newWidth = Math.max(
            MIN_CARD_SIZE,
            snapValue(startW + (isWest ? -dx : dx), snapToGrid),
          )
          newX = isWest ? anchorX - newWidth / 2 : anchorX + newWidth / 2
        }

        let newHeight = startH
        let newY = startY
        if (hasY) {
          newHeight = Math.max(
            MIN_CARD_SIZE,
            snapValue(startH + (isNorth ? -dy : dy), snapToGrid),
          )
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
          saveCardPositionAndSize(card.id, finalX, finalY, finalWidth, finalHeight, {
            x: startX,
            y: startY,
            width: startW,
            height: startH,
          })
        }
      },
    )
  }

  return (
    <div
      data-cardid={card.id}
      onClick={(e) => {
        e.stopPropagation()
        if (mode === "select") {
          onSelect(card.id, e.shiftKey)
        }
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        if (readOnly || !canEditText) return
        if (!isSelected) {
          onSelect(card.id, false)
        }
        initialTextRef.current = card.text || ""
        setIsEditing(true)
      }}
      draggable={false}
      onDragStart={(e) => e.preventDefault()}
      onPointerDown={(e) => onPointerDown(card.id, e)}
      onContextMenu={(e) => onContextMenu(card.id, e)}
      style={{
        left: `${card.x}px`,
        top: `${card.y}px`,
        width: `${card.width}px`,
        height: `${card.height}px`,
        zIndex: isSelected && !isFrame ? 1000 : card.index,
        opacity: card.opacity ?? 1,
        borderRadius: borderRadiusCss,
        boxShadow,
        filter: diamondFilter,
        backgroundColor: isDiamond
          ? "transparent"
          : isFrame
            ? `color-mix(in oklab, ${card.background_color || "#94a3b8"} 18%, transparent)`
            : !isSticker && card.background_color
              ? card.background_color
              : undefined,
        WebkitTouchCallout: "none",
      }}
      className={`group absolute -translate-x-1/2 -translate-y-1/2 select-none touch-none ${
        readOnly ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"
      } ${
        isSticker || isDiamond || isFrame ? "bg-transparent" : card.background_color ? "" : "bg-secondary"
      }`}
    >
      {isDiamond && (
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          <polygon
            points="50,0 100,50 50,100 0,50"
            style={{
              fill: fillColor,
              stroke: diamondStroke,
              strokeWidth: isSelected ? 3 : borderWidth,
            }}
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
        </svg>
      )}
      <div
        tabIndex={0}
        style={{
          borderRadius: borderRadiusCss,
          borderWidth: isDiamond ? 0 : isSelected ? "3px" : `${isFrame ? Math.max(borderWidth, 1) : borderWidth}px`,
          borderColor: !isSelected && !isSticker && card.border_color ? card.border_color : undefined,
          borderStyle: isFrame && !isSelected ? "dashed" : "solid",
          ...shapePadding,
        }}
        className={`h-full w-full flex flex-col items-center justify-center p-2 overflow-hidden relative ${
          isSelected
            ? "border-primary"
            : isSticker
              ? "border-transparent"
              : card.border_color
                ? ""
                : "border-neutral/40"
        }`}
      >
        {isSticker && StickerIcon && (
          <StickerIcon
            className="w-4/5 h-4/5 select-none pointer-events-none"
            style={{ color: card.background_color || sticker.defaultColor }}
          />
        )}
        {hasImage && (
          <div
            className={`relative w-full ${
              cardType === "image" ? "h-full" : "h-3/5 mb-1.5"
            } flex items-center justify-center rounded overflow-hidden bg-base-200/60`}
          >
            {imgSrc ? (
              <img
                src={imgSrc}
                alt={card.text || t("card.imageAlt")}
                draggable={false}
                onDragStart={(e) => e.preventDefault()}
                className="w-full h-full object-cover select-none pointer-events-none"
              />
            ) : (
              <span className="text-xs text-base-content/60 select-none text-center px-2">
                {t("card.noImage")}
              </span>
            )}
            {isSelected && !readOnly && (
              <div
                className="absolute bottom-1.5 right-1.5 flex gap-1 z-20"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (file) {
                      uploadCardImage(card.id, file)
                    }
                    e.target.value = ""
                  }}
                />
                <button
                  type="button"
                  title={t("card.uploadImage")}
                  onClick={() => fileInputRef.current?.click()}
                  className="p-1.5 rounded bg-base-100/90 text-base-content hover:bg-base-100 shadow"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title={t("card.setImageUrl")}
                  onClick={() => {
                    if (onRequestImageUrl) {
                      onRequestImageUrl(card.id, card.image_url || "")
                    } else {
                      const url = window.prompt(t("card.imageUrlPrompt"), card.image_url || "")
                      if (url !== null) {
                        saveCardImageUrl(card.id, url.trim())
                      }
                    }
                  }}
                  className="p-1.5 rounded bg-base-100/90 text-base-content hover:bg-base-100 shadow"
                >
                  <LinkIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        )}

        {isFrame && (
          <div
            className="absolute inset-x-0 top-0 h-9 px-3 flex items-center"
            style={{
              backgroundColor: `color-mix(in oklab, ${card.border_color || card.background_color || "#64748b"} 18%, transparent)`,
            }}
          >
            {editing ? (
              <input
                value={card.text || ""}
                onChange={(e) => updateCardText(card.id, e.target.value)}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === "Escape") {
                    e.preventDefault()
                    e.currentTarget.blur()
                  }
                }}
                onBlur={(e) => {
                  if (e.currentTarget.value !== initialTextRef.current) {
                    saveCardText(card.id, e.currentTarget.value, initialTextRef.current)
                  }
                  setIsEditing(false)
                  if (autoEdit) {
                    onAutoEditConsumed?.()
                  }
                }}
                style={{ ...textStyle, textAlign: "left", fontSize: "15px" }}
                className="w-full bg-transparent font-bold outline-none cursor-text select-text"
                autoFocus
              />
            ) : (
              <span
                style={{ ...textStyle, textAlign: "left", fontSize: "15px", fontWeight: 700 }}
                className="truncate text-sm opacity-80 select-none"
              >
                {card.text}
              </span>
            )}
          </div>
        )}

        {hasText && (
          <div className={`w-full ${cardType === "image_text" ? "h-2/5" : "h-full"} flex items-center justify-center`}>
            {editing ? (
              <textarea
                ref={textareaRef}
                value={card.text || ""}
                onChange={(e) => updateCardText(card.id, e.target.value)}
                onPointerDown={(e) => e.stopPropagation()}
                onDoubleClick={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" && !e.shiftKey) || e.key === "Escape") {
                    e.preventDefault()
                    e.currentTarget.blur()
                  }
                }}
                onBlur={(e) => {
                  if (e.currentTarget.value !== initialTextRef.current) {
                    saveCardText(card.id, e.currentTarget.value, initialTextRef.current)
                  }
                  setIsEditing(false)
                  if (autoEdit) {
                    onAutoEditConsumed?.()
                  }
                }}
                style={textStyle}
                className="w-full h-full bg-transparent text-secondary-content text-center outline-none resize-none overflow-hidden cursor-text select-text"
                autoFocus
              />
            ) : (
              <MarkdownContent
                text={card.text || ""}
                onToggleChecklist={(nextText) => saveCardText(card.id, nextText, card.text)}
                readOnly={readOnly}
                textAlign={card.text_align}
                fontSize={card.font_size}
                style={textStyle}
                className="text-secondary-content"
              />
            )}
          </div>
        )}

      </div>

      {isSelected &&
        !readOnly &&
        RESIZE_HANDLES.map(({ dir, cursorClass, posStyle, translate }) => (
          <div
            key={dir}
            onPointerDown={(e) => handleResize(dir, e)}
            style={{
              ...posStyle,
              transform: `${translate} scale(${invScale})`,
              transformOrigin: "center",
            }}
            className={`absolute w-3.5 h-3.5 bg-base-100 border-2 border-primary rounded-full z-30 shadow-xs ${cursorClass}`}
          />
        ))}

      {/* Indicateur de sélection / édition distante (Collaboration v2) */}
      {primaryRemoteSelector && (
        <>
          <div
            aria-hidden="true"
            style={{
              borderRadius: shape === "circle" ? "50%" : `${borderRadius + 2}px`,
              boxShadow: `0 0 0 2.5px ${primaryRemoteSelector.color}`,
            }}
            className="pointer-events-none absolute -inset-0.5 z-20"
          />
          <div
            style={{
              backgroundColor: primaryRemoteSelector.color,
              bottom: `calc(100% + ${6 * invScale}px)`,
              left: 0,
              transform: `scale(${invScale})`,
              transformOrigin: "bottom left",
            }}
            className="pointer-events-none absolute z-30 flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white shadow-md whitespace-nowrap"
          >
            {primaryRemoteSelector.isEditing && (
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse shrink-0" />
            )}
            <span>
              {primaryRemoteSelector.isEditing
                ? `${primaryRemoteSelector.name} (${t("collab.editingSuffix")})`
                : primaryRemoteSelector.name}
            </span>
            {remoteSelectors && remoteSelectors.length > 1 && (
              <span className="opacity-85">+{remoteSelectors.length - 1}</span>
            )}
          </div>
        </>
      )}

      {/* Commentaires & réactions (cartes serveur uniquement) */}
      {onOpenComments && (card.unresolved_comments_count ?? 0) > 0 && (
        <button
          type="button"
          data-comments-toggle
          title={t("comments.unreadBadge", { count: card.unresolved_comments_count ?? 0 })}
          aria-label={t("comments.unreadBadge", { count: card.unresolved_comments_count ?? 0 })}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onOpenComments(card.id)
          }}
          style={{
            top: 0,
            right: 0,
            transform: `translate(40%, -40%) scale(${invScale})`,
            transformOrigin: "center",
          }}
          className="absolute z-30 flex items-center gap-0.5 rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-content shadow-md"
        >
          <MessageSquare className="h-2.5 w-2.5" />
          {card.unresolved_comments_count}
        </button>
      )}
      {onOpenComments && isSelected && (card.unresolved_comments_count ?? 0) === 0 && (
        <button
          type="button"
          data-comments-toggle
          title={t("comments.open")}
          aria-label={t("comments.open")}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            onOpenComments(card.id)
          }}
          style={{
            top: 0,
            right: 0,
            transform: `translate(40%, -40%) scale(${invScale})`,
            transformOrigin: "center",
          }}
          className="absolute z-30 rounded-full bg-base-100 p-1 text-base-content/70 shadow-md hover:text-primary"
        >
          <MessageSquare className="h-3 w-3" />
        </button>
      )}
      {onToggleReaction && ((card.reactions?.length ?? 0) > 0 || isSelected) && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{
            top: "100%",
            left: 0,
            transform: `translateY(${4 * invScale}px) scale(${invScale})`,
            transformOrigin: "top left",
          }}
          className="absolute z-30 flex cursor-default items-center gap-1 whitespace-nowrap"
        >
          {(card.reactions ?? []).map((r) => (
            <button
              key={r.emoji}
              type="button"
              aria-pressed={r.reacted_by_me}
              title={t("reactions.toggle", { emoji: r.emoji })}
              onClick={() => onToggleReaction(card.id, r.emoji)}
              className={`rounded-full border px-1.5 py-0.5 text-[11px] leading-none shadow-sm ${
                r.reacted_by_me
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-base-300 bg-base-100 text-base-content/80"
              }`}
            >
              {r.emoji} {r.count}
            </button>
          ))}
          {isSelected && (
            <div className="relative">
              <button
                type="button"
                title={t("reactions.add")}
                aria-label={t("reactions.add")}
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((v) => !v)}
                className="rounded-full border border-base-300 bg-base-100 p-1 text-base-content/70 shadow-sm hover:text-primary"
              >
                <Plus className="h-3 w-3" />
              </button>
              {pickerOpen && (
                <div className="absolute left-0 top-full mt-1 flex gap-0.5 rounded-full border border-base-300 bg-base-100 p-1 shadow-lg">
                  {QUICK_REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        setPickerOpen(false)
                        onToggleReaction(card.id, emoji)
                      }}
                      className="rounded-full px-1 py-0.5 text-sm hover:bg-base-200"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Pastilles de connexion (visibles uniquement en mode "connect") */}
      {!readOnly &&
        mode === "connect" &&
        CONNECT_ANCHORS.map(({ side, posStyle, translate }) => (
          <div
            key={side}
            data-side={side}
            data-cardid={card.id}
            data-isanchor="true"
            onPointerDown={(e) => onStartConnect(card.id, side, e)}
            style={{
              ...posStyle,
              transform: `${translate} scale(${invScale})`,
              transformOrigin: "center",
            }}
            className="absolute w-4 h-4 bg-accent border-2 border-base-100 rounded-full cursor-crosshair z-30 hover:scale-125 transition-transform"
          />
        ))}

      {/* Poignées Quick-Connect subtiles (hors mode "connect", au survol ou sélection) */}
      {!readOnly &&
        mode !== "connect" &&
        !editing &&
        onStartQuickConnect &&
        QUICK_CONNECT_HANDLES.map(({ side, getPosStyle, translate }) => (
          <div
            key={`qc-${side}`}
            data-side={side}
            data-cardid={card.id}
            data-isanchor="true"
            title={t("card.quickConnectHint")}
            onPointerDown={(e) => onStartQuickConnect(card.id, side, e)}
            onClick={(e) => e.stopPropagation()}
            style={{
              ...getPosStyle(quickConnectOffset),
              transform: `${translate} scale(${invScale})`,
              transformOrigin: "center",
            }}
            className={`absolute w-3.5 h-3.5 rounded-full bg-primary/80 hover:bg-primary border-2 border-base-100 shadow-sm cursor-crosshair z-30 flex items-center justify-center transition-all hover:scale-125 ${
              isSelected
                ? "opacity-75 group-hover:opacity-100"
                : "opacity-0 group-hover:opacity-85 hover:!opacity-100"
            }`}
          >
            <span className="w-1 h-1 rounded-full bg-primary-content pointer-events-none" />
          </div>
        ))}
    </div>
  )
})

CardItem.displayName = "CardItem"

export default CardItem
