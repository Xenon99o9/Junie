import { useEffect } from "react"
import { X, Keyboard } from "lucide-react"
import { useI18n, type TranslationKey } from "./i18nContext"

interface ShortcutsModalProps {
  onClose: () => void
}

type KeyToken = string | { key: TranslationKey }

interface ShortcutGroupSpec {
  titleKey: TranslationKey
  items: { keys: KeyToken[]; labelKey: TranslationKey }[]
}

const SHORTCUT_GROUPS: ShortcutGroupSpec[] = [
  {
    titleKey: "shortcuts.groupModes",
    items: [
      { keys: ["C"], labelKey: "shortcuts.toggleConnect" },
      { keys: ["V"], labelKey: "shortcuts.selectMode" },
      { keys: [{ key: "shortcuts.keyEsc" }], labelKey: "shortcuts.escape" },
      { keys: ["N"], labelKey: "shortcuts.newText" },
      { keys: ["I"], labelKey: "shortcuts.newImage" },
      { keys: ["G"], labelKey: "shortcuts.gridSnap" },
      { keys: ["P"], labelKey: "shortcuts.stylePanel" },
      { keys: ["H"], labelKey: "shortcuts.toggleToolbar" },
      { keys: ["?"], labelKey: "shortcuts.openHelp" },
    ],
  },
  {
    titleKey: "shortcuts.groupEdit",
    items: [
      { keys: ["Shift", { key: "shortcuts.keyClick" }], labelKey: "shortcuts.shiftClick" },
      { keys: ["Shift", { key: "shortcuts.keyDrag" }], labelKey: "shortcuts.lasso" },
      { keys: ["Ctrl", "A"], labelKey: "shortcuts.selectAll" },
      { keys: ["Ctrl", "C"], labelKey: "shortcuts.copy" },
      { keys: ["Ctrl", "V"], labelKey: "shortcuts.paste" },
      { keys: ["Ctrl", "D"], labelKey: "shortcuts.duplicate" },
      { keys: [{ key: "shortcuts.keyArrows" }], labelKey: "shortcuts.nudge" },
      { keys: [{ key: "shortcuts.keyDel" }], labelKey: "shortcuts.delete" },
      { keys: ["Ctrl", "Z"], labelKey: "shortcuts.undo" },
      { keys: ["Ctrl", "Y"], labelKey: "shortcuts.redo" },
    ],
  },
  {
    titleKey: "shortcuts.groupMindmap",
    items: [
      { keys: ["Tab"], labelKey: "shortcuts.mindmapChild" },
      { keys: [{ key: "shortcuts.keyEnter" }], labelKey: "shortcuts.mindmapSibling" },
      { keys: [{ key: "shortcuts.keyDragHandle" }], labelKey: "shortcuts.quickConnect" },
    ],
  },
  {
    titleKey: "shortcuts.groupNav",
    items: [
      { keys: ["Ctrl", "F"], labelKey: "shortcuts.search" },
      { keys: ["F"], labelKey: "shortcuts.fitView" },
      { keys: ["+"], labelKey: "shortcuts.zoomIn" },
      { keys: ["-"], labelKey: "shortcuts.zoomOut" },
      { keys: ["0"], labelKey: "shortcuts.zoomReset" },
      { keys: ["Ctrl", { key: "shortcuts.keyWheel" }], labelKey: "shortcuts.wheelZoom" },
      { keys: [{ key: "shortcuts.keyRightClick" }], labelKey: "shortcuts.contextMenu" },
    ],
  },
]

export default function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  const { t } = useI18n()

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [onClose])

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-base-100 text-base-content rounded-2xl shadow-2xl border border-base-300 w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-base-300 pb-3">
          <div className="flex items-center gap-2">
            <Keyboard className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-bold">{t("toolbar.shortcuts")}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="btn btn-ghost btn-xs btn-circle"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {SHORTCUT_GROUPS.map((group) => (
            <section key={group.titleKey} className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide opacity-60">
                {t(group.titleKey)}
              </h3>
              <div className="space-y-1.5">
                {group.items.map(({ keys, labelKey }) => (
                  <div
                    key={labelKey}
                    className="flex items-center justify-between gap-2 text-xs py-1 border-b border-base-200 last:border-0"
                  >
                    <span className="opacity-85">{t(labelKey)}</span>
                    <span className="flex items-center gap-1 shrink-0">
                      {keys.map((token, idx) => {
                        const text = typeof token === "string" ? token : t(token.key)
                        return (
                          <kbd
                            key={`${labelKey}-${idx}`}
                            className="kbd kbd-xs bg-base-200 border border-base-300 font-mono"
                          >
                            {text}
                          </kbd>
                        )
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
