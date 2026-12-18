import { STICKERS } from "./stickers"
import { startStickerDrag } from "./utils/stickerDrag"
import { useI18n } from "./i18nContext"

type StickerGridProps = {
  onAddSticker: (stickerId: string, defaultColor: string) => void
  onStickerDragStart?: () => void
  onStickerDragEnd?: () => void
  hint?: string
}

export default function StickerGrid({
  onAddSticker,
  onStickerDragStart,
  onStickerDragEnd,
  hint,
}: StickerGridProps) {
  const { t } = useI18n()

  return (
    <div className="space-y-2 select-none">
      {hint && <p className="text-[11px] opacity-65 leading-snug">{hint}</p>}
      <div className="grid grid-cols-5 gap-1.5">
        {STICKERS.map(({ id, labelKey, icon: Icon, defaultColor }) => {
          const label = t(labelKey)
          return (
            <button
              key={id}
              type="button"
              draggable
              title={label}
              aria-label={label}
              onClick={() => onAddSticker(id, defaultColor)}
              onDragStart={(e) => {
                startStickerDrag(e, id, defaultColor)
                onStickerDragStart?.()
              }}
              onDragEnd={() => onStickerDragEnd?.()}
              className="btn btn-ghost btn-sm h-10 p-1 flex items-center justify-center border border-base-300 hover:border-primary hover:bg-base-200/80 cursor-grab active:cursor-grabbing select-none transition-transform hover:scale-105"
            >
              <Icon className="w-5 h-5 pointer-events-none" style={{ color: defaultColor }} />
            </button>
          )
        })}
      </div>
    </div>
  )
}
