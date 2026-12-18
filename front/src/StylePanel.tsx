import { useRef } from "react"
import {
  X,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  RotateCcw,
} from "lucide-react"
import type {
  ArrowMode,
  BackgroundPattern,
  Card,
  CardShadow,
  FontFamily,
  Projet,
  TextAlign,
  Wire,
  WireStyle,
} from "./types"
import {
  COLOR_SWATCHES,
  DEFAULT_THEME,
  FONT_FAMILIES,
  PROJECT_THEMES,
  STICKERS,
} from "./stickers"
import { useI18n } from "./i18nContext"

interface StylePanelProps {
  project: Projet
  selectedCard: Card | null
  selectedWire: Wire | null
  defaultArrowMode: ArrowMode
  onChangeDefaultArrowMode: (mode: ArrowMode) => void
  onClose: () => void
  onUpdateProject: (patch: Partial<Projet>) => void
  onUpdateCard: (id: number, patch: Partial<Card>) => void
  onPreviewCard: (id: number, patch: Partial<Card>) => void
  onCommitCard: (id: number, patch: Partial<Card>, previous: Partial<Card>) => void
  onUpdateWire: (id: number, patch: Partial<Wire>) => void
  onPreviewWire: (id: number, patch: Partial<Wire>) => void
  onCommitWire: (id: number, patch: Partial<Wire>, previous: Partial<Wire>) => void
  onAddSticker: (stickerId: string, defaultColor: string) => void
}

function ColorSwatchPicker({
  label,
  value,
  fallback,
  onChange,
  onReset,
}: {
  label: string
  value?: string
  fallback: string
  onChange: (color: string) => void
  onReset: () => void
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-medium">{label}</label>
        <div className="flex items-center gap-1.5">
          <input
            type="color"
            value={value || fallback}
            onChange={(e) => onChange(e.target.value)}
            className="w-7 h-6 rounded cursor-pointer border border-base-300"
          />
          {value && (
            <button
              type="button"
              title="Réinitialiser"
              onClick={onReset}
              className="btn btn-ghost btn-xs px-1"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
      <div className="grid grid-cols-8 gap-1">
        {COLOR_SWATCHES.map((swatch) => (
          <button
            key={swatch}
            type="button"
            title={swatch}
            onClick={() => onChange(swatch)}
            style={{ backgroundColor: swatch }}
            className={`w-6 h-5 rounded border transition-transform hover:scale-110 ${
              value === swatch ? "border-primary ring-2 ring-primary/40" : "border-base-300"
            }`}
          />
        ))}
      </div>
    </div>
  )
}

export default function StylePanel({
  project,
  selectedCard,
  selectedWire,
  defaultArrowMode,
  onChangeDefaultArrowMode,
  onClose,
  onUpdateProject,
  onUpdateCard,
  onPreviewCard,
  onCommitCard,
  onUpdateWire,
  onPreviewWire,
  onCommitWire,
  onAddSticker,
}: StylePanelProps) {
  const { t } = useI18n()
  const lightThemes = PROJECT_THEMES.filter((th) => th.group === "Clair")
  const darkThemes = PROJECT_THEMES.filter((th) => th.group === "Sombre")

  type CardSliderField = "border_width" | "border_radius" | "opacity" | "font_size"
  const cardSliderStartRef = useRef<{
    cardId: number
    field: CardSliderField
    initialValue: number
  } | null>(null)
  const wireStrokeStartRef = useRef<{ wireId: number; initialValue: number } | null>(null)
  const wireLabelStartRef = useRef<{ wireId: number; initialValue: string } | null>(null)

  const beginCardSlider = (cardId: number, field: CardSliderField, currentValue: number) => {
    if (
      !cardSliderStartRef.current ||
      cardSliderStartRef.current.cardId !== cardId ||
      cardSliderStartRef.current.field !== field
    ) {
      cardSliderStartRef.current = { cardId, field, initialValue: currentValue }
    }
  }

  const changeCardSlider = (
    cardId: number,
    field: CardSliderField,
    currentValue: number,
    nextValue: number,
  ) => {
    beginCardSlider(cardId, field, currentValue)
    onPreviewCard(cardId, { [field]: nextValue })
  }

  const commitCardSlider = (cardId: number, field: CardSliderField, finalValue: number) => {
    const start = cardSliderStartRef.current
    if (!start || start.cardId !== cardId || start.field !== field) return
    cardSliderStartRef.current = null
    if (start.initialValue !== finalValue) {
      onCommitCard(cardId, { [field]: finalValue }, { [field]: start.initialValue })
    }
  }

  const beginWireStroke = (wireId: number, currentValue: number) => {
    if (!wireStrokeStartRef.current || wireStrokeStartRef.current.wireId !== wireId) {
      wireStrokeStartRef.current = { wireId, initialValue: currentValue }
    }
  }

  const changeWireStroke = (wireId: number, currentValue: number, nextValue: number) => {
    beginWireStroke(wireId, currentValue)
    onPreviewWire(wireId, { stroke_width: nextValue })
  }

  const commitWireStroke = (wireId: number, finalValue: number) => {
    const start = wireStrokeStartRef.current
    if (!start || start.wireId !== wireId) return
    wireStrokeStartRef.current = null
    if (start.initialValue !== finalValue) {
      onCommitWire(wireId, { stroke_width: finalValue }, { stroke_width: start.initialValue })
    }
  }

  const commitWireLabel = (wireId: number, finalValue: string) => {
    const start = wireLabelStartRef.current
    if (!start || start.wireId !== wireId) return
    wireLabelStartRef.current = null
    if (start.initialValue !== finalValue) {
      onCommitWire(wireId, { label: finalValue }, { label: start.initialValue })
    }
  }

  return (
    <aside
      className="fixed top-4 right-4 z-40 w-80 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-xl bg-base-100 text-base-content shadow-2xl border border-base-300 p-4 space-y-5"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-base-300 pb-2">
        <h3 className="font-bold text-sm">{t("style.title")}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="btn btn-ghost btn-xs btn-circle"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Style du projet */}
      <section className="space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">
          {t("style.project")}
        </h4>

        <div>
          <label className="block text-xs font-medium mb-1">{t("toolbar.theme")}</label>
          <select
            className="select select-bordered select-sm w-full"
            value={project.theme || DEFAULT_THEME}
            onChange={(e) => onUpdateProject({ theme: e.target.value })}
          >
            <optgroup label={t("style.lightThemes")}>
              {lightThemes.map((th) => (
                <option key={th.value} value={th.value}>
                  {th.label}
                </option>
              ))}
            </optgroup>
            <optgroup label={t("style.darkThemes")}>
              {darkThemes.map((th) => (
                <option key={th.value} value={th.value}>
                  {th.label}
                </option>
              ))}
            </optgroup>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">{t("style.bgPattern")}</label>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { value: "dots", label: t("style.patternDots") },
                { value: "grid", label: t("style.patternGrid") },
                { value: "none", label: t("style.patternNone") },
              ] as { value: BackgroundPattern; label: string }[]
            ).map(({ value, label }) => (
              <button
                key={value}
                type="button"
                onClick={() => onUpdateProject({ background_pattern: value })}
                className={`btn btn-xs ${
                  (project.background_pattern || "dots") === value
                    ? "btn-primary"
                    : "btn-outline"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <ColorSwatchPicker
          label={t("style.bgColor")}
          value={project.background_color}
          fallback="#eceff4"
          onChange={(background_color) => onUpdateProject({ background_color })}
          onReset={() => onUpdateProject({ background_color: "" })}
        />

        <div>
          <label className="block text-xs font-medium mb-1">{t("style.wireStyleDefault")}</label>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { value: "curved", label: t("style.wireCurved") },
                { value: "straight", label: t("style.wireStraight") },
                { value: "dashed", label: t("style.wireDashed") },
              ] as { value: WireStyle; label: string }[]
            ).map(({ value, label }) => (
              <button
                key={value}
                type="button"
                onClick={() => onUpdateProject({ wire_style: value })}
                className={`btn btn-xs ${
                  (project.wire_style || "curved") === value ? "btn-primary" : "btn-outline"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium mb-1">{t("style.wireArrowsDefault")}</label>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { value: "none", label: `— ${t("style.arrowLine")}` },
                { value: "end", label: `→ ${t("style.arrowSingle")}` },
                { value: "both", label: `↔ ${t("style.arrowDouble")}` },
              ] as { value: ArrowMode; label: string }[]
            ).map(({ value, label }) => (
              <button
                key={value}
                type="button"
                onClick={() => onChangeDefaultArrowMode(value)}
                className={`btn btn-xs ${
                  defaultArrowMode === value ? "btn-primary" : "btn-outline"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <ColorSwatchPicker
          label={t("style.wireColorDefault")}
          value={project.wire_color}
          fallback="#5e81ac"
          onChange={(wire_color) => onUpdateProject({ wire_color })}
          onReset={() => onUpdateProject({ wire_color: "" })}
        />
      </section>

      {/* Style de la card sélectionnée */}
      {selectedCard && (
        <section className="space-y-3 border-t border-base-300 pt-4">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">
              {t("style.selectedCard")}
            </h4>
            <button
              type="button"
              onClick={() =>
                onUpdateCard(selectedCard.id, {
                  background_color: "",
                  text_color: "",
                  border_color: "",
                  border_width: 2,
                  border_radius: 12,
                  shadow: "md",
                  text_align: "center",
                  font_family: "sans",
                  font_size: 16,
                  font_bold: false,
                  font_italic: false,
                  font_underline: false,
                  opacity: 1,
                })
              }
              className="btn btn-ghost btn-xs text-xs gap-1"
            >
              <RotateCcw className="w-3 h-3" /> {t("common.reset")}
            </button>
          </div>

          <ColorSwatchPicker
            label={selectedCard.card_type === "sticker" ? t("style.stickerColor") : t("style.cardBgColor")}
            value={selectedCard.background_color}
            fallback="#e5e9f0"
            onChange={(background_color) =>
              onUpdateCard(selectedCard.id, { background_color })
            }
            onReset={() => onUpdateCard(selectedCard.id, { background_color: "" })}
          />

          {selectedCard.card_type !== "sticker" && (
            <>
              <ColorSwatchPicker
                label={t("style.borderColor")}
                value={selectedCard.border_color}
                fallback="#5e81ac"
                onChange={(border_color) => onUpdateCard(selectedCard.id, { border_color })}
                onReset={() => onUpdateCard(selectedCard.id, { border_color: "" })}
              />

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span>{t("style.border")}</span>
                    <span>{selectedCard.border_width ?? 2}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={8}
                    step={1}
                    value={selectedCard.border_width ?? 2}
                    onPointerDown={() =>
                      beginCardSlider(selectedCard.id, "border_width", selectedCard.border_width ?? 2)
                    }
                    onChange={(e) =>
                      changeCardSlider(
                        selectedCard.id,
                        "border_width",
                        selectedCard.border_width ?? 2,
                        Number(e.target.value),
                      )
                    }
                    onPointerUp={(e) =>
                      commitCardSlider(selectedCard.id, "border_width", Number(e.currentTarget.value))
                    }
                    onBlur={(e) =>
                      commitCardSlider(selectedCard.id, "border_width", Number(e.currentTarget.value))
                    }
                    className="range range-xs range-primary"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span>{t("style.radius")}</span>
                    <span>{selectedCard.border_radius ?? 12}px</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={36}
                    step={2}
                    value={selectedCard.border_radius ?? 12}
                    onPointerDown={() =>
                      beginCardSlider(
                        selectedCard.id,
                        "border_radius",
                        selectedCard.border_radius ?? 12,
                      )
                    }
                    onChange={(e) =>
                      changeCardSlider(
                        selectedCard.id,
                        "border_radius",
                        selectedCard.border_radius ?? 12,
                        Number(e.target.value),
                      )
                    }
                    onPointerUp={(e) =>
                      commitCardSlider(
                        selectedCard.id,
                        "border_radius",
                        Number(e.currentTarget.value),
                      )
                    }
                    onBlur={(e) =>
                      commitCardSlider(
                        selectedCard.id,
                        "border_radius",
                        Number(e.currentTarget.value),
                      )
                    }
                    className="range range-xs range-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">{t("style.shadow")}</label>
                <div className="grid grid-cols-5 gap-1">
                  {(["none", "sm", "md", "lg", "xl"] as CardShadow[]).map((sh) => (
                    <button
                      key={sh}
                      type="button"
                      onClick={() => onUpdateCard(selectedCard.id, { shadow: sh })}
                      className={`btn btn-xs ${
                        (selectedCard.shadow || "md") === sh ? "btn-primary" : "btn-outline"
                      }`}
                    >
                      {sh === "none" ? "0" : sh.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span>{t("style.opacity")}</span>
              <span>{Math.round((selectedCard.opacity ?? 1) * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={selectedCard.opacity ?? 1}
              onPointerDown={() =>
                beginCardSlider(selectedCard.id, "opacity", selectedCard.opacity ?? 1)
              }
              onChange={(e) =>
                changeCardSlider(
                  selectedCard.id,
                  "opacity",
                  selectedCard.opacity ?? 1,
                  Number(e.target.value),
                )
              }
              onPointerUp={(e) =>
                commitCardSlider(selectedCard.id, "opacity", Number(e.currentTarget.value))
              }
              onBlur={(e) =>
                commitCardSlider(selectedCard.id, "opacity", Number(e.currentTarget.value))
              }
              className="range range-xs range-primary"
            />
          </div>

          {(selectedCard.card_type === "text" || selectedCard.card_type === "image_text") && (
            <>
              <ColorSwatchPicker
                label={t("style.textColor")}
                value={selectedCard.text_color}
                fallback="#2e3440"
                onChange={(text_color) => onUpdateCard(selectedCard.id, { text_color })}
                onReset={() => onUpdateCard(selectedCard.id, { text_color: "" })}
              />

              <div>
                <label className="block text-xs font-medium mb-1">{t("style.font")}</label>
                <select
                  className="select select-bordered select-sm w-full"
                  value={selectedCard.font_family || "sans"}
                  onChange={(e) =>
                    onUpdateCard(selectedCard.id, {
                      font_family: e.target.value as FontFamily,
                    })
                  }
                >
                  {FONT_FAMILIES.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>{t("style.fontSize")}</span>
                  <span>{selectedCard.font_size ?? 16}px</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={48}
                  step={1}
                  value={selectedCard.font_size ?? 16}
                  onPointerDown={() =>
                    beginCardSlider(selectedCard.id, "font_size", selectedCard.font_size ?? 16)
                  }
                  onChange={(e) =>
                    changeCardSlider(
                      selectedCard.id,
                      "font_size",
                      selectedCard.font_size ?? 16,
                      Number(e.target.value),
                    )
                  }
                  onPointerUp={(e) =>
                    commitCardSlider(selectedCard.id, "font_size", Number(e.currentTarget.value))
                  }
                  onBlur={(e) =>
                    commitCardSlider(selectedCard.id, "font_size", Number(e.currentTarget.value))
                  }
                  className="range range-xs range-primary"
                />
              </div>

              <div className="flex gap-1.5">
                <button
                  type="button"
                  title="Gras"
                  onClick={() =>
                    onUpdateCard(selectedCard.id, { font_bold: !selectedCard.font_bold })
                  }
                  className={`btn btn-xs flex-1 ${
                    selectedCard.font_bold ? "btn-primary" : "btn-outline"
                  }`}
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Italique"
                  onClick={() =>
                    onUpdateCard(selectedCard.id, { font_italic: !selectedCard.font_italic })
                  }
                  className={`btn btn-xs flex-1 ${
                    selectedCard.font_italic ? "btn-primary" : "btn-outline"
                  }`}
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  title="Souligné"
                  onClick={() =>
                    onUpdateCard(selectedCard.id, {
                      font_underline: !selectedCard.font_underline,
                    })
                  }
                  className={`btn btn-xs flex-1 ${
                    selectedCard.font_underline ? "btn-primary" : "btn-outline"
                  }`}
                >
                  <Underline className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex gap-1.5">
                {(
                  [
                    { value: "left", icon: AlignLeft, label: "Aligner à gauche" },
                    { value: "center", icon: AlignCenter, label: "Centrer" },
                    { value: "right", icon: AlignRight, label: "Aligner à droite" },
                  ] as { value: TextAlign; icon: typeof AlignLeft; label: string }[]
                ).map(({ value, icon: Icon, label }) => (
                  <button
                    key={value}
                    type="button"
                    title={label}
                    onClick={() => onUpdateCard(selectedCard.id, { text_align: value })}
                    className={`btn btn-xs flex-1 ${
                      (selectedCard.text_align || "center") === value
                        ? "btn-primary"
                        : "btn-outline"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* Style du fil sélectionné */}
      {selectedWire && (
        <section className="space-y-3 border-t border-base-300 pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">
            {t("style.selectedWire")}
          </h4>
          <div>
            <label className="block text-xs font-medium mb-1">{t("style.wireLabel")}</label>
            <input
              type="text"
              placeholder="ex: Yes, Step 2..."
              value={selectedWire.label || ""}
              onFocus={() => {
                wireLabelStartRef.current = {
                  wireId: selectedWire.id,
                  initialValue: selectedWire.label || "",
                }
              }}
              onChange={(e) => {
                if (
                  !wireLabelStartRef.current ||
                  wireLabelStartRef.current.wireId !== selectedWire.id
                ) {
                  wireLabelStartRef.current = {
                    wireId: selectedWire.id,
                    initialValue: selectedWire.label || "",
                  }
                }
                onPreviewWire(selectedWire.id, { label: e.target.value })
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault()
                  e.currentTarget.blur()
                }
              }}
              onBlur={(e) => commitWireLabel(selectedWire.id, e.currentTarget.value)}
              className="input input-bordered input-sm w-full"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">{t("style.wireArrows")}</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { value: "none", label: `— ${t("style.arrowLine")}` },
                  { value: "end", label: `→ ${t("style.arrowSingle")}` },
                  { value: "both", label: `↔ ${t("style.arrowDouble")}` },
                ] as { value: ArrowMode; label: string }[]
              ).map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onUpdateWire(selectedWire.id, { arrow_mode: value })}
                  className={`btn btn-xs ${
                    (selectedWire.arrow_mode || "end") === value ? "btn-primary" : "btn-outline"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <ColorSwatchPicker
            label={t("style.wireColor")}
            value={selectedWire.color}
            fallback={project.wire_color || "#5e81ac"}
            onChange={(color) => onUpdateWire(selectedWire.id, { color })}
            onReset={() => onUpdateWire(selectedWire.id, { color: "" })}
          />
          <div>
            <label className="block text-xs font-medium mb-1">{t("style.wireStyle")}</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { value: "curved", label: t("style.wireCurved") },
                  { value: "straight", label: t("style.wireStraight") },
                  { value: "dashed", label: t("style.wireDashed") },
                ] as { value: WireStyle; label: string }[]
              ).map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onUpdateWire(selectedWire.id, { style: value })}
                  className={`btn btn-xs ${
                    (selectedWire.style || project.wire_style || "curved") === value
                      ? "btn-primary"
                      : "btn-outline"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="flex justify-between text-xs mb-1">
              <span>{t("style.thickness")}</span>
              <span>{selectedWire.stroke_width ?? 3}px</span>
            </div>
            <input
              type="range"
              min={1}
              max={8}
              step={1}
              value={selectedWire.stroke_width ?? 3}
              onPointerDown={() =>
                beginWireStroke(selectedWire.id, selectedWire.stroke_width ?? 3)
              }
              onChange={(e) =>
                changeWireStroke(
                  selectedWire.id,
                  selectedWire.stroke_width ?? 3,
                  Number(e.target.value),
                )
              }
              onPointerUp={(e) =>
                commitWireStroke(selectedWire.id, Number(e.currentTarget.value))
              }
              onBlur={(e) =>
                commitWireStroke(selectedWire.id, Number(e.currentTarget.value))
              }
              className="range range-xs range-primary"
            />
          </div>
        </section>
      )}

      {/* Stickers */}
      <section className="space-y-2 border-t border-base-300 pt-4">
        <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">
          {t("style.stickers")} ({STICKERS.length})
        </h4>
        <div className="grid grid-cols-5 gap-1.5">
          {STICKERS.map(({ id, label, icon: Icon, defaultColor }) => (
            <button
              key={id}
              type="button"
              title={`Ajouter sticker : ${label}`}
              onClick={() => onAddSticker(id, defaultColor)}
              className="btn btn-ghost btn-sm h-10 p-1 flex items-center justify-center border border-base-300 hover:border-primary"
            >
              <Icon className="w-5 h-5" style={{ color: defaultColor }} />
            </button>
          ))}
        </div>
      </section>
    </aside>
  )
}
