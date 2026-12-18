import {
  Star,
  Heart,
  Flame,
  Sparkles,
  Zap,
  CheckCircle2,
  AlertTriangle,
  Lightbulb,
  Rocket,
  Flag,
  Bookmark,
  Smile,
  Crown,
  Target,
  Compass,
  Coffee,
  Music,
  Camera,
  Code2,
  Trophy,
  type LucideIcon,
} from "lucide-react"
import type { CardShadow, FontFamily } from "./types"
import { translate, type Locale, type TranslationKey } from "./i18nContext"

export const DEFAULT_THEME = "junie"

export const STICKERS: {
  id: string
  labelKey: TranslationKey
  icon: LucideIcon
  defaultColor: string
}[] = [
  { id: "star", labelKey: "sticker.star", icon: Star, defaultColor: "#eab308" },
  { id: "heart", labelKey: "sticker.heart", icon: Heart, defaultColor: "#ef4444" },
  { id: "flame", labelKey: "sticker.flame", icon: Flame, defaultColor: "#f97316" },
  { id: "sparkles", labelKey: "sticker.sparkles", icon: Sparkles, defaultColor: "#a855f7" },
  { id: "zap", labelKey: "sticker.zap", icon: Zap, defaultColor: "#facc15" },
  { id: "check", labelKey: "sticker.check", icon: CheckCircle2, defaultColor: "#22c55e" },
  { id: "alert", labelKey: "sticker.alert", icon: AlertTriangle, defaultColor: "#f59e0b" },
  { id: "lightbulb", labelKey: "sticker.lightbulb", icon: Lightbulb, defaultColor: "#fbbf24" },
  { id: "rocket", labelKey: "sticker.rocket", icon: Rocket, defaultColor: "#3b82f6" },
  { id: "flag", labelKey: "sticker.flag", icon: Flag, defaultColor: "#ec4899" },
  { id: "bookmark", labelKey: "sticker.bookmark", icon: Bookmark, defaultColor: "#6366f1" },
  { id: "smile", labelKey: "sticker.smile", icon: Smile, defaultColor: "#14b8a6" },
  { id: "crown", labelKey: "sticker.crown", icon: Crown, defaultColor: "#eab308" },
  { id: "target", labelKey: "sticker.target", icon: Target, defaultColor: "#ef4444" },
  { id: "compass", labelKey: "sticker.compass", icon: Compass, defaultColor: "#0ea5e9" },
  { id: "coffee", labelKey: "sticker.coffee", icon: Coffee, defaultColor: "#92400e" },
  { id: "music", labelKey: "sticker.music", icon: Music, defaultColor: "#8b5cf6" },
  { id: "camera", labelKey: "sticker.camera", icon: Camera, defaultColor: "#06b6d4" },
  { id: "code", labelKey: "sticker.code", icon: Code2, defaultColor: "#10b981" },
  { id: "trophy", labelKey: "sticker.trophy", icon: Trophy, defaultColor: "#f59e0b" },
]

export function getStickerById(id?: string) {
  return STICKERS.find((sticker) => sticker.id === id) ?? STICKERS[0]
}

export function getStickerLabel(id?: string, locale?: Locale): string {
  const sticker = STICKERS.find((s) => s.id === id)
  if (!sticker) return id || ""
  return translate(sticker.labelKey, undefined, locale)
}

export const FONT_FAMILIES: { value: FontFamily; labelKey: TranslationKey; css: string }[] = [
  { value: "sans", labelKey: "font.sans", css: "ui-sans-serif, system-ui, sans-serif" },
  {
    value: "rounded",
    labelKey: "font.rounded",
    css: "'Nunito', 'Quicksand', ui-rounded, system-ui, sans-serif",
  },
  { value: "serif", labelKey: "font.serif", css: "Georgia, Cambria, 'Times New Roman', serif" },
  {
    value: "elegant",
    labelKey: "font.elegant",
    css: "'Palatino Linotype', 'Book Antiqua', Palatino, serif",
  },
  { value: "mono", labelKey: "font.mono", css: "ui-monospace, SFMono-Regular, Menlo, monospace" },
  { value: "cursive", labelKey: "font.cursive", css: "'Comic Sans MS', 'Segoe Print', cursive" },
  { value: "display", labelKey: "font.display", css: "Impact, 'Arial Black', sans-serif" },
  {
    value: "condensed",
    labelKey: "font.condensed",
    css: "'Arial Narrow', 'Roboto Condensed', sans-serif",
  },
]

export function getFontCss(family?: string): string {
  return FONT_FAMILIES.find((f) => f.value === family)?.css ?? FONT_FAMILIES[0].css
}

export const CARD_SHADOW_CSS: Record<CardShadow, string> = {
  none: "none",
  sm: "0 1px 3px rgba(15, 23, 42, 0.12)",
  md: "0 4px 12px rgba(15, 23, 42, 0.16)",
  lg: "0 10px 25px rgba(15, 23, 42, 0.22)",
  xl: "0 20px 40px rgba(15, 23, 42, 0.30)",
}

export const COLOR_SWATCHES = [
  "#ffffff",
  "#f8fafc",
  "#fef3c7",
  "#fde68a",
  "#fecdd3",
  "#e9d5ff",
  "#c7d2fe",
  "#bae6fd",
  "#bbf7d0",
  "#6366f1",
  "#ec4899",
  "#f97316",
  "#10b981",
  "#0ea5e9",
  "#334155",
  "#0f172a",
] as const

export interface ProjectThemeItem {
  label: string
  labelKey?: TranslationKey
  value: string
  group: "light" | "dark"
}

export const PROJECT_THEMES: ProjectThemeItem[] = [
  { label: "Junie", labelKey: "theme.junieDefault", value: "junie", group: "light" },
  { label: "Nord", value: "nord", group: "light" },
  { label: "Light", value: "light", group: "light" },
  { label: "Cupcake", value: "cupcake", group: "light" },
  { label: "Pastel", value: "pastel", group: "light" },
  { label: "Winter", value: "winter", group: "light" },
  { label: "Emerald", value: "emerald", group: "light" },
  { label: "Garden", value: "garden", group: "light" },
  { label: "Retro", value: "retro", group: "light" },
  { label: "Valentine", value: "valentine", group: "light" },
  { label: "Lofi", value: "lofi", group: "light" },
  { label: "Caramel Latte", value: "caramellatte", group: "light" },
  { label: "Night", value: "night", group: "dark" },
  { label: "Dim", value: "dim", group: "dark" },
  { label: "Dracula", value: "dracula", group: "dark" },
  { label: "Sunset", value: "sunset", group: "dark" },
  { label: "Synthwave", value: "synthwave", group: "dark" },
  { label: "Cyberpunk", value: "cyberpunk", group: "dark" },
  { label: "Aqua", value: "aqua", group: "dark" },
  { label: "Coffee", value: "coffee", group: "dark" },
]

export function getThemeLabel(theme: ProjectThemeItem, locale?: Locale): string {
  return theme.labelKey ? translate(theme.labelKey, undefined, locale) : theme.label
}
