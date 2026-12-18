import { useRef, useState } from "react"
import {
  X,
  ChevronDown,
  ChevronUp,
  Bold,
  Italic,
  Underline,
  AlignLeft,
  AlignCenter,
  AlignRight,
  RotateCcw,
  AlignStartVertical,
  AlignCenterVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignCenterHorizontal,
  AlignEndHorizontal,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
} from "lucide-react"
import type { AlignAction, DistributeAction } from "./utils/alignCards"
import type {
  ArrowMode,
  BackgroundPattern,
  Card,
  CardShadow,
  CardShape,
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
  getThemeLabel,
  PROJECT_THEMES,
  STICKERS,
} from "./stickers"
import { useI18n, type TranslationKey } from "./i18nContext"
import StickerGrid from "./StickerGrid"

interface StylePanelProps {
  project: Projet
  selectedCards: Card[]
  selectedWire: Wire | null
  defaultArrowMode: ArrowMode
  onChangeDefaultArrowMode: (mode: ArrowMode) => void
  onClose: () => void
  onUpdateProject: (patch: Partial<Projet>) => void
  onUpdateCard: (id: number, patch: Partial<Card>) => void
  onPreviewCard: (id: number, patch: Partial<Card>) => void
  onCommitCard: (id: number, patch: Partial<Card>, previous: Partial<Card>) => void
  onUpdateCardsBulk: (ids: number[], patch: Partial<Card>) => void
  onPreviewCardsBulk: (ids: number[], patch: Partial<Card>) => void
  onCommitCardsBulk: (
    updates: Array<{ id: number } & Partial<Card>>,
    previous: Array<{ id: number } & Partial<Card>>,
  ) => void
  onAlignCards: (action: AlignAction) => void
  onDistributeCards: (action: DistributeAction) => void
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
  const { t } = useI18n()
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
              title={t("common.reset")}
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
  selectedCards,
  selectedWire,
  defaultArrowMode,
  onChangeDefaultArrowMode,
  onClose,
  onUpdateProject,
  onUpdateCard,
  onPreviewCard,
  onCommitCard,
  onUpdateCardsBulk,
  onPreviewCardsBulk,
  onCommitCardsBulk,
  onAlignCards,
  onDistributeCards,
  onUpdateWire,
  onPreviewWire,
  onCommitWire,
  onAddSticker,
}: StylePanelProps) {
  const { t, locale } = useI18n()
  const [mobileCollapsed, setMobileCollapsed] = useState(false)
  const lightThemes = PROJECT_THEMES.filter((th) => th.group === "light")
  const darkThemes = PROJECT_THEMES.filter((th) => th.group === "dark")

  const isMultiSelect = selectedCards.length > 1
  const primaryCard = selectedCards.length > 0 ? selectedCards[0] : null
  const selectedCardIds = selectedCards.map((c) => c.id)

  const applyCardPatch = (patch: Partial<Card>) => {
    if (selectedCards.length === 0) return
    if (selectedCards.length === 1) {
      onUpdateCard(selectedCards[0].id, patch)
    } else {
      onUpdateCardsBulk(selectedCardIds, patch)
    }
  }

  type CardSliderField = "border_width" | "border_radius" | "opacity" | "font_size"
  const cardSliderStartRef = useRef<{
    field: CardSliderField
    initialEntries: Array<{ id: number; value: number }>
  } | null>(null)
  const wireStrokeStartRef = useRef<{ wireId: number; initialValue: number } | null>(null)
  const wireLabelStartRef = useRef<{ wireId: number; initialValue: string } | null>(null)

  const getSliderDefault = (field: CardSliderField) => {
    switch (field) {
      case "border_width":
        return 2
      case "border_radius":
        return 12
      case "opacity":
        return 1
      case "font_size":
        return 16
    }
  }

  const beginCardSlider = (field: CardSliderField) => {
    const idsKey = selectedCardIds.join(",")
    const existingIdsKey = cardSliderStartRef.current?.initialEntries.map((e) => e.id).join(",")
    if (
      !cardSliderStartRef.current ||
      cardSliderStartRef.current.field !== field ||
      existingIdsKey !== idsKey
    ) {
      const fallback = getSliderDefault(field)
      cardSliderStartRef.current = {
        field,
        initialEntries: selectedCards.map((c) => ({
          id: c.id,
          value: (c[field] as number | undefined) ?? fallback,
        })),
      }
    }
  }

  const changeCardSlider = (field: CardSliderField, nextValue: number) => {
    if (selectedCards.length === 0) return
    beginCardSlider(field)
    if (selectedCards.length === 1) {
      onPreviewCard(selectedCards[0].id, { [field]: nextValue })
    } else {
      onPreviewCardsBulk(selectedCardIds, { [field]: nextValue })
    }
  }

  const commitCardSlider = (field: CardSliderField, finalValue: number) => {
    const start = cardSliderStartRef.current
    if (!start || start.field !== field) return
    cardSliderStartRef.current = null
    const changed = start.initialEntries.some((entry) => entry.value !== finalValue)
    if (!changed) return
    if (start.initialEntries.length === 1) {
      onCommitCard(
        start.initialEntries[0].id,
        { [field]: finalValue },
        { [field]: start.initialEntries[0].value },
      )
    } else {
      onCommitCardsBulk(
        start.initialEntries.map((entry) => ({ id: entry.id, [field]: finalValue })),
        start.initialEntries.map((entry) => ({ id: entry.id, [field]: entry.value })),
      )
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
      className={`fixed inset-x-2 bottom-16 z-40 rounded-2xl bg-base-100/95 backdrop-blur-md text-base-content shadow-2xl border border-base-300 md:inset-x-auto md:bottom-auto md:top-16 md:right-3 md:w-80 md:max-h-[calc(100vh-5rem)] md:overflow-y-auto ${
        mobileCollapsed ? "overflow-hidden" : "max-h-[55vh] overflow-y-auto"
      }`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="sticky top-0 z-10 bg-base-100/95 backdrop-blur-md px-4 pt-2 pb-2.5 border-b border-base-300">
        <button
          type="button"
          onClick={() => setMobileCollapsed((prev) => !prev)}
          aria-label={mobileCollapsed ? "Expand panel" : "Collapse panel"}
          className="md:hidden mx-auto mb-1.5 block w-10 h-1 rounded-full bg-base-content/25"
        />
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm">{t("style.title")}</h3>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMobileCollapsed((prev) => !prev)}
              aria-expanded={!mobileCollapsed}
              aria-label={mobileCollapsed ? "Expand panel" : "Collapse panel"}
              className="btn btn-ghost btn-xs btn-circle md:hidden"
            >
              {mobileCollapsed ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.close")}
              className="btn btn-ghost btn-xs btn-circle"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div className={`${mobileCollapsed ? "hidden md:block" : "block"} p-4 space-y-5`}>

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
                  {getThemeLabel(th, locale)}
                </option>
              ))}
            </optgroup>
            <optgroup label={t("style.darkThemes")}>
              {darkThemes.map((th) => (
                <option key={th.value} value={th.value}>
                  {getThemeLabel(th, locale)}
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

      {/* Alignement et distribution (multi-sélection) */}
      {selectedCards.length >= 2 && (
        <section className="space-y-3 border-t border-base-300 pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">
            {t("style.alignTitle")} ({selectedCards.length})
          </h4>
          <div className="grid grid-cols-6 gap-1">
            {(
              [
                { action: "left", icon: AlignStartVertical, label: t("style.alignLeft") },
                { action: "center-h", icon: AlignCenterVertical, label: t("style.alignCenterH") },
                { action: "right", icon: AlignEndVertical, label: t("style.alignRight") },
                { action: "top", icon: AlignStartHorizontal, label: t("style.alignTop") },
                { action: "center-v", icon: AlignCenterHorizontal, label: t("style.alignCenterV") },
                { action: "bottom", icon: AlignEndHorizontal, label: t("style.alignBottom") },
              ] as { action: AlignAction; icon: typeof AlignStartVertical; label: string }[]
            ).map(({ action, icon: Icon, label }) => (
              <button
                key={action}
                type="button"
                title={label}
                aria-label={label}
                onClick={() => onAlignCards(action)}
                className="btn btn-xs btn-outline px-1"
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>

          {selectedCards.length >= 3 && (
            <div className="space-y-1.5">
              <label className="block text-xs font-medium opacity-80">
                {t("style.distributeTitle")}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onDistributeCards("horizontal")}
                  className="btn btn-xs btn-outline gap-1.5"
                >
                  <AlignHorizontalSpaceAround className="w-3.5 h-3.5" />
                  {t("style.distributeH")}
                </button>
                <button
                  type="button"
                  onClick={() => onDistributeCards("vertical")}
                  className="btn btn-xs btn-outline gap-1.5"
                >
                  <AlignVerticalSpaceAround className="w-3.5 h-3.5" />
                  {t("style.distributeV")}
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Style de la ou des cards sélectionnées */}
      {primaryCard && (() => {
        const allStickers = selectedCards.every((c) => c.card_type === "sticker")
        const hasNonSticker = selectedCards.some((c) => c.card_type !== "sticker")
        const hasTextCard =
          isMultiSelect ||
          selectedCards.some((c) => c.card_type === "text" || c.card_type === "image_text")

        return (
          <section className="space-y-3 border-t border-base-300 pt-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">
                {isMultiSelect
                  ? `${selectedCards.length} ${t("style.selectedCardsCount")}`
                  : t("style.selectedCard")}
              </h4>
              <button
                type="button"
                onClick={() =>
                  applyCardPatch({
                    background_color: "",
                    text_color: "",
                    border_color: "",
                    border_width: 2,
                    border_radius: 12,
                    shape: "rect",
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
              label={allStickers ? t("style.stickerColor") : t("style.cardBgColor")}
              value={primaryCard.background_color}
              fallback="#e5e9f0"
              onChange={(background_color) => applyCardPatch({ background_color })}
              onReset={() => applyCardPatch({ background_color: "" })}
            />

            {hasNonSticker && (
              <>
                <ColorSwatchPicker
                  label={t("style.borderColor")}
                  value={primaryCard.border_color}
                  fallback="#5e81ac"
                  onChange={(border_color) => applyCardPatch({ border_color })}
                  onReset={() => applyCardPatch({ border_color: "" })}
                />

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>{t("style.border")}</span>
                      <span>{primaryCard.border_width ?? 2}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={8}
                      step={1}
                      value={primaryCard.border_width ?? 2}
                      onPointerDown={() => beginCardSlider("border_width")}
                      onChange={(e) => changeCardSlider("border_width", Number(e.target.value))}
                      onPointerUp={(e) =>
                        commitCardSlider("border_width", Number(e.currentTarget.value))
                      }
                      onBlur={(e) =>
                        commitCardSlider("border_width", Number(e.currentTarget.value))
                      }
                      className="range range-xs range-primary"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>{t("style.radius")}</span>
                      <span>{primaryCard.border_radius ?? 12}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={36}
                      step={2}
                      value={primaryCard.border_radius ?? 12}
                      onPointerDown={() => beginCardSlider("border_radius")}
                      onChange={(e) => changeCardSlider("border_radius", Number(e.target.value))}
                      onPointerUp={(e) =>
                        commitCardSlider("border_radius", Number(e.currentTarget.value))
                      }
                      onBlur={(e) =>
                        commitCardSlider("border_radius", Number(e.currentTarget.value))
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
                        onClick={() => applyCardPatch({ shadow: sh })}
                        className={`btn btn-xs ${
                          (primaryCard.shadow || "md") === sh ? "btn-primary" : "btn-outline"
                        }`}
                      >
                        {sh === "none" ? "0" : sh.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                {hasTextCard && (
                  <div>
                    <label className="block text-xs font-medium mb-1">{t("style.shape")}</label>
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          ["rect", "style.shapeRect"],
                          ["diamond", "style.shapeDiamond"],
                          ["pill", "style.shapePill"],
                          ["circle", "style.shapeCircle"],
                        ] as [CardShape, TranslationKey][]
                      ).map(([shape, labelKey]) => (
                        <button
                          key={shape}
                          type="button"
                          onClick={() => applyCardPatch({ shape })}
                          className={`btn btn-xs px-1 ${
                            (primaryCard.shape || "rect") === shape ? "btn-primary" : "btn-outline"
                          }`}
                        >
                          {t(labelKey)}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            <div>
              <div className="flex justify-between text-xs mb-1">
                <span>{t("style.opacity")}</span>
                <span>{Math.round((primaryCard.opacity ?? 1) * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.1}
                max={1}
                step={0.05}
                value={primaryCard.opacity ?? 1}
                onPointerDown={() => beginCardSlider("opacity")}
                onChange={(e) => changeCardSlider("opacity", Number(e.target.value))}
                onPointerUp={(e) => commitCardSlider("opacity", Number(e.currentTarget.value))}
                onBlur={(e) => commitCardSlider("opacity", Number(e.currentTarget.value))}
                className="range range-xs range-primary"
              />
            </div>

            {hasTextCard && (
              <>
                <ColorSwatchPicker
                  label={t("style.textColor")}
                  value={primaryCard.text_color}
                  fallback="#2e3440"
                  onChange={(text_color) => applyCardPatch({ text_color })}
                  onReset={() => applyCardPatch({ text_color: "" })}
                />

                <div>
                  <label className="block text-xs font-medium mb-1">{t("style.font")}</label>
                  <select
                    className="select select-bordered select-sm w-full"
                    value={primaryCard.font_family || "sans"}
                    onChange={(e) =>
                      applyCardPatch({
                        font_family: e.target.value as FontFamily,
                      })
                    }
                  >
                    {FONT_FAMILIES.map((f) => (
                      <option key={f.value} value={f.value}>
                        {t(f.labelKey)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span>{t("style.fontSize")}</span>
                    <span>{primaryCard.font_size ?? 16}px</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={48}
                    step={1}
                    value={primaryCard.font_size ?? 16}
                    onPointerDown={() => beginCardSlider("font_size")}
                    onChange={(e) => changeCardSlider("font_size", Number(e.target.value))}
                    onPointerUp={(e) =>
                      commitCardSlider("font_size", Number(e.currentTarget.value))
                    }
                    onBlur={(e) => commitCardSlider("font_size", Number(e.currentTarget.value))}
                    className="range range-xs range-primary"
                  />
                </div>

                <div className="flex gap-1.5">
                  <button
                    type="button"
                    title={t("style.bold")}
                    onClick={() => applyCardPatch({ font_bold: !primaryCard.font_bold })}
                    className={`btn btn-xs flex-1 ${
                      primaryCard.font_bold ? "btn-primary" : "btn-outline"
                    }`}
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title={t("style.italic")}
                    onClick={() => applyCardPatch({ font_italic: !primaryCard.font_italic })}
                    className={`btn btn-xs flex-1 ${
                      primaryCard.font_italic ? "btn-primary" : "btn-outline"
                    }`}
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title={t("style.underline")}
                    onClick={() =>
                      applyCardPatch({
                        font_underline: !primaryCard.font_underline,
                      })
                    }
                    className={`btn btn-xs flex-1 ${
                      primaryCard.font_underline ? "btn-primary" : "btn-outline"
                    }`}
                  >
                    <Underline className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex gap-1.5">
                  {(
                    [
                      { value: "left", icon: AlignLeft, label: t("style.alignLeft") },
                      { value: "center", icon: AlignCenter, label: t("style.textAlignCenter") },
                      { value: "right", icon: AlignRight, label: t("style.alignRight") },
                    ] as { value: TextAlign; icon: typeof AlignLeft; label: string }[]
                  ).map(({ value, icon: Icon, label }) => (
                    <button
                      key={value}
                      type="button"
                      title={label}
                      onClick={() => applyCardPatch({ text_align: value })}
                      className={`btn btn-xs flex-1 ${
                        (primaryCard.text_align || "center") === value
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
        )
      })()}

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
              placeholder={t("style.wireLabelPlaceholder")}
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
        <StickerGrid onAddSticker={onAddSticker} hint={t("toolbar.stickerHint")} />
      </section>
      </div>
    </aside>
  )
}
