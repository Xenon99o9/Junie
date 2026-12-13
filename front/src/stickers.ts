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

export const DEFAULT_THEME = "junie"

export const STICKERS: { id: string; label: string; icon: LucideIcon; defaultColor: string }[] = [
  { id: "star", label: "Étoile", icon: Star, defaultColor: "#eab308" },
  { id: "heart", label: "Cœur", icon: Heart, defaultColor: "#ef4444" },
  { id: "flame", label: "Flamme", icon: Flame, defaultColor: "#f97316" },
  { id: "sparkles", label: "Étincelles", icon: Sparkles, defaultColor: "#a855f7" },
  { id: "zap", label: "Éclair", icon: Zap, defaultColor: "#facc15" },
  { id: "check", label: "Validé", icon: CheckCircle2, defaultColor: "#22c55e" },
  { id: "alert", label: "Attention", icon: AlertTriangle, defaultColor: "#f59e0b" },
  { id: "lightbulb", label: "Idée", icon: Lightbulb, defaultColor: "#fbbf24" },
  { id: "rocket", label: "Fusée", icon: Rocket, defaultColor: "#3b82f6" },
  { id: "flag", label: "Drapeau", icon: Flag, defaultColor: "#ec4899" },
  { id: "bookmark", label: "Signet", icon: Bookmark, defaultColor: "#6366f1" },
  { id: "smile", label: "Sourire", icon: Smile, defaultColor: "#14b8a6" },
  { id: "crown", label: "Couronne", icon: Crown, defaultColor: "#eab308" },
  { id: "target", label: "Cible", icon: Target, defaultColor: "#ef4444" },
  { id: "compass", label: "Boussole", icon: Compass, defaultColor: "#0ea5e9" },
  { id: "coffee", label: "Café", icon: Coffee, defaultColor: "#92400e" },
  { id: "music", label: "Musique", icon: Music, defaultColor: "#8b5cf6" },
  { id: "camera", label: "Photo", icon: Camera, defaultColor: "#06b6d4" },
  { id: "code", label: "Code", icon: Code2, defaultColor: "#10b981" },
  { id: "trophy", label: "Trophée", icon: Trophy, defaultColor: "#f59e0b" },
]

export function getStickerById(id?: string) {
  return STICKERS.find((sticker) => sticker.id === id) ?? STICKERS[0]
}

export const FONT_FAMILIES: { value: FontFamily; label: string; css: string }[] = [
  { value: "sans", label: "Sans-serif", css: "ui-sans-serif, system-ui, sans-serif" },
  { value: "rounded", label: "Arrondie", css: "'Nunito', 'Quicksand', ui-rounded, system-ui, sans-serif" },
  { value: "serif", label: "Serif", css: "Georgia, Cambria, 'Times New Roman', serif" },
  { value: "elegant", label: "Élégante", css: "'Palatino Linotype', 'Book Antiqua', Palatino, serif" },
  { value: "mono", label: "Monospace", css: "ui-monospace, SFMono-Regular, Menlo, monospace" },
  { value: "cursive", label: "Manuscrite", css: "'Comic Sans MS', 'Segoe Print', cursive" },
  { value: "display", label: "Display", css: "Impact, 'Arial Black', sans-serif" },
  { value: "condensed", label: "Condensée", css: "'Arial Narrow', 'Roboto Condensed', sans-serif" },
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

export const PROJECT_THEMES: { label: string; value: string; group: "Clair" | "Sombre" }[] = [
  { label: "Junie Blanc (Défaut)", value: "junie", group: "Clair" },
  { label: "Nord", value: "nord", group: "Clair" },
  { label: "Light", value: "light", group: "Clair" },
  { label: "Cupcake", value: "cupcake", group: "Clair" },
  { label: "Pastel", value: "pastel", group: "Clair" },
  { label: "Winter", value: "winter", group: "Clair" },
  { label: "Emerald", value: "emerald", group: "Clair" },
  { label: "Garden", value: "garden", group: "Clair" },
  { label: "Retro", value: "retro", group: "Clair" },
  { label: "Valentine", value: "valentine", group: "Clair" },
  { label: "Lofi", value: "lofi", group: "Clair" },
  { label: "Caramel Latte", value: "caramellatte", group: "Clair" },
  { label: "Night", value: "night", group: "Sombre" },
  { label: "Dim", value: "dim", group: "Sombre" },
  { label: "Dracula", value: "dracula", group: "Sombre" },
  { label: "Sunset", value: "sunset", group: "Sombre" },
  { label: "Synthwave", value: "synthwave", group: "Sombre" },
  { label: "Cyberpunk", value: "cyberpunk", group: "Sombre" },
  { label: "Aqua", value: "aqua", group: "Sombre" },
  { label: "Coffee", value: "coffee", group: "Sombre" },
]
