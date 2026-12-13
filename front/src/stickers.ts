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
  type LucideIcon,
} from "lucide-react"
import type { FontFamily } from "./types"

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
]

export function getStickerById(id?: string) {
  return STICKERS.find((sticker) => sticker.id === id) ?? STICKERS[0]
}

export const FONT_FAMILIES: { value: FontFamily; label: string; css: string }[] = [
  { value: "sans", label: "Sans-serif", css: "ui-sans-serif, system-ui, sans-serif" },
  { value: "serif", label: "Serif", css: "Georgia, Cambria, 'Times New Roman', serif" },
  { value: "mono", label: "Monospace", css: "ui-monospace, SFMono-Regular, Menlo, monospace" },
  { value: "cursive", label: "Manuscrite", css: "'Comic Sans MS', 'Segoe Print', cursive" },
  { value: "display", label: "Display", css: "Impact, 'Arial Black', sans-serif" },
]

export function getFontCss(family?: string): string {
  return FONT_FAMILIES.find((f) => f.value === family)?.css ?? FONT_FAMILIES[0].css
}

export const PROJECT_THEMES = [
  { label: "Default", value: "default" },
  { label: "Retro", value: "retro" },
  { label: "Cyberpunk", value: "cyberpunk" },
  { label: "Valentine", value: "valentine" },
  { label: "Aqua", value: "aqua" },
] as const
