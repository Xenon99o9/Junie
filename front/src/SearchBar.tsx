import { useState, useEffect, useRef } from "react"
import { Search, X } from "lucide-react"
import type { Card, CardType } from "./types"
import { useI18n, type TranslationKey } from "./i18nContext"
import { getStickerLabel } from "./stickers"

interface SearchBarProps {
  cards: Card[]
  onSelectCard: (card: Card) => void
  onClose: () => void
}

const CARD_TYPE_LABEL_KEYS: Record<CardType, TranslationKey> = {
  text: "card.typeText",
  image: "card.typeImage",
  image_text: "card.typeImageText",
  sticker: "card.typeSticker",
  frame: "card.typeFrame",
}

export default function SearchBar({ cards, onSelectCard, onClose }: SearchBarProps) {
  const { t, locale } = useI18n()
  const [query, setQuery] = useState("")
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const trimmed = query.trim().toLowerCase()
  const matches = trimmed
    ? cards.filter(
        (c) =>
          (c.text || "").toLowerCase().includes(trimmed) ||
          (c.sticker_name || "").toLowerCase().includes(trimmed) ||
          (c.sticker_name ? getStickerLabel(c.sticker_name, locale).toLowerCase().includes(trimmed) : false),
      )
    : cards.slice(0, 8)

  return (
    <div
      className="fixed top-16 left-1/2 -translate-x-1/2 z-50 w-96 max-w-[90vw] rounded-xl bg-base-100 text-base-content shadow-2xl border border-base-300 overflow-hidden"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center gap-2 px-3 py-2.5 border-b border-base-300">
        <Search className="w-4 h-4 opacity-60 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose()
            if (e.key === "Enter" && matches.length > 0) {
              onSelectCard(matches[0])
              onClose()
            }
          }}
          placeholder={t("search.placeholder")}
          className="flex-1 bg-transparent text-sm outline-none"
        />
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="btn btn-ghost btn-xs btn-circle"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="max-h-64 overflow-y-auto divide-y divide-base-200">
        {matches.length === 0 ? (
          <div className="px-4 py-3 text-xs opacity-60">{t("search.empty")}</div>
        ) : (
          matches.map((card) => {
            const cardTypeKey = CARD_TYPE_LABEL_KEYS[card.card_type || "text"]
            return (
              <button
                key={card.id}
                type="button"
                onClick={() => {
                  onSelectCard(card)
                  onClose()
                }}
                className="w-full px-4 py-2.5 text-left hover:bg-base-200 transition-colors flex items-center justify-between gap-2"
              >
                <span className="text-sm truncate">
                  {card.text?.trim() ||
                    (card.card_type === "sticker"
                      ? `${t("search.stickerPrefix")} ${getStickerLabel(card.sticker_name, locale)}`
                      : t("search.cardTypeFallback", { type: t(cardTypeKey) }))}
                </span>
                <span className="text-[11px] opacity-50 shrink-0">
                  ({Math.round(card.x)}, {Math.round(card.y)})
                </span>
              </button>
            )
          })
        )}
      </div>
    </div>
  )
}
