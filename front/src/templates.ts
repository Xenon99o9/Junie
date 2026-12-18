import type { ArrowMode, BackgroundPattern, Card, Side, WireStyle } from "./types"
import { translate, type Locale, type TranslationKey } from "./i18nContext"

export type TemplateId = "blank" | "mindmap" | "kanban" | "flowchart"

export type TemplateCardSpec = Omit<Card, "id" | "project" | "text"> & {
  tempId: number
  textKey?: TranslationKey
  text?: string
}

export type TemplateWireSpec = {
  fromTempId: number
  fromSide: Side
  toTempId: number
  toSide: Side
  labelKey?: TranslationKey
  label?: string
  arrow_mode?: ArrowMode
  style?: WireStyle | ""
  color?: string
}

export type ProjectTemplate = {
  id: TemplateId
  nameKey: TranslationKey
  descriptionKey: TranslationKey
  accentClass: string
  defaultTitleKey: TranslationKey
  theme: string
  background_pattern: BackgroundPattern
  wire_style: WireStyle
  cards: TemplateCardSpec[]
  wires: TemplateWireSpec[]
}

export type ResolvedTemplateCardSpec = Omit<Card, "id" | "project"> & { tempId: number }

export type ResolvedTemplateWireSpec = {
  fromTempId: number
  fromSide: Side
  toTempId: number
  toSide: Side
  label?: string
  arrow_mode?: ArrowMode
  style?: WireStyle | ""
  color?: string
}

export type ResolvedProjectTemplate = {
  id: TemplateId
  name: string
  description: string
  accentClass: string
  defaultTitle: string
  theme: string
  background_pattern: BackgroundPattern
  wire_style: WireStyle
  cards: ResolvedTemplateCardSpec[]
  wires: ResolvedTemplateWireSpec[]
}

export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  {
    id: "blank",
    nameKey: "template.blank.name",
    descriptionKey: "template.blank.desc",
    accentClass: "from-slate-500 to-slate-700",
    defaultTitleKey: "template.blank.defaultTitle",
    theme: "junie",
    background_pattern: "dots",
    wire_style: "curved",
    cards: [],
    wires: [],
  },
  {
    id: "mindmap",
    nameKey: "template.mindmap.name",
    descriptionKey: "template.mindmap.desc",
    accentClass: "from-indigo-500 to-purple-600",
    defaultTitleKey: "template.mindmap.defaultTitle",
    theme: "junie",
    background_pattern: "dots",
    wire_style: "curved",
    cards: [
      {
        tempId: 1,
        card_type: "text",
        textKey: "template.mindmap.center",
        background_color: "#6366f1",
        text_color: "#ffffff",
        border_color: "#4338ca",
        border_width: 2,
        border_radius: 20,
        shadow: "lg",
        font_family: "sans",
        font_size: 20,
        font_bold: true,
        x: 0,
        y: 0,
        width: 190,
        height: 90,
        index: 12,
      },
      {
        tempId: 2,
        card_type: "text",
        textKey: "template.mindmap.goals",
        background_color: "#bae6fd",
        text_color: "#0f172a",
        border_color: "#0ea5e9",
        border_width: 2,
        border_radius: 14,
        shadow: "md",
        font_size: 16,
        font_bold: true,
        x: -260,
        y: -120,
        width: 150,
        height: 75,
        index: 10,
      },
      {
        tempId: 3,
        card_type: "text",
        textKey: "template.mindmap.features",
        background_color: "#bbf7d0",
        text_color: "#0f172a",
        border_color: "#10b981",
        border_width: 2,
        border_radius: 14,
        shadow: "md",
        font_size: 16,
        font_bold: true,
        x: 260,
        y: -120,
        width: 160,
        height: 75,
        index: 10,
      },
      {
        tempId: 4,
        card_type: "text",
        textKey: "template.mindmap.risks",
        background_color: "#fecdd3",
        text_color: "#0f172a",
        border_color: "#ec4899",
        border_width: 2,
        border_radius: 14,
        shadow: "md",
        font_size: 16,
        font_bold: true,
        x: -260,
        y: 120,
        width: 150,
        height: 75,
        index: 10,
      },
      {
        tempId: 5,
        card_type: "text",
        textKey: "template.mindmap.nextSteps",
        background_color: "#fef3c7",
        text_color: "#0f172a",
        border_color: "#f59e0b",
        border_width: 2,
        border_radius: 14,
        shadow: "md",
        font_size: 16,
        font_bold: true,
        x: 260,
        y: 120,
        width: 170,
        height: 75,
        index: 10,
      },
    ],
    wires: [
      { fromTempId: 1, fromSide: "w", toTempId: 2, toSide: "e", arrow_mode: "end" },
      { fromTempId: 1, fromSide: "e", toTempId: 3, toSide: "w", arrow_mode: "end" },
      { fromTempId: 1, fromSide: "w", toTempId: 4, toSide: "e", arrow_mode: "end" },
      { fromTempId: 1, fromSide: "e", toTempId: 5, toSide: "w", arrow_mode: "end" },
    ],
  },
  {
    id: "kanban",
    nameKey: "template.kanban.name",
    descriptionKey: "template.kanban.desc",
    accentClass: "from-emerald-500 to-teal-600",
    defaultTitleKey: "template.kanban.defaultTitle",
    theme: "junie",
    background_pattern: "grid",
    wire_style: "straight",
    cards: [
      {
        tempId: 7,
        card_type: "frame",
        textKey: "template.kanban.frameTodo",
        background_color: "#e2e8f0",
        border_color: "#64748b",
        border_width: 2,
        border_radius: 16,
        shadow: "none",
        font_bold: true,
        font_size: 16,
        x: -260,
        y: 10,
        width: 240,
        height: 480,
        index: -10,
      },
      {
        tempId: 8,
        card_type: "frame",
        textKey: "template.kanban.frameDoing",
        background_color: "#fef3c7",
        border_color: "#f59e0b",
        border_width: 2,
        border_radius: 16,
        shadow: "none",
        font_bold: true,
        font_size: 16,
        x: 0,
        y: 10,
        width: 240,
        height: 480,
        index: -10,
      },
      {
        tempId: 9,
        card_type: "frame",
        textKey: "template.kanban.frameDone",
        background_color: "#bbf7d0",
        border_color: "#10b981",
        border_width: 2,
        border_radius: 16,
        shadow: "none",
        font_bold: true,
        font_size: 16,
        x: 260,
        y: 10,
        width: 240,
        height: 480,
        index: -10,
      },
      {
        tempId: 1,
        card_type: "text",
        textKey: "template.kanban.todo",
        background_color: "#e2e8f0",
        text_color: "#0f172a",
        border_color: "#64748b",
        border_width: 2,
        border_radius: 10,
        shadow: "sm",
        font_bold: true,
        font_size: 16,
        x: -260,
        y: -140,
        width: 200,
        height: 54,
        index: 12,
      },
      {
        tempId: 2,
        card_type: "text",
        textKey: "template.kanban.inProgress",
        background_color: "#fef3c7",
        text_color: "#78350f",
        border_color: "#f59e0b",
        border_width: 2,
        border_radius: 10,
        shadow: "sm",
        font_bold: true,
        font_size: 16,
        x: 0,
        y: -140,
        width: 200,
        height: 54,
        index: 12,
      },
      {
        tempId: 3,
        card_type: "text",
        textKey: "template.kanban.done",
        background_color: "#bbf7d0",
        text_color: "#14532d",
        border_color: "#10b981",
        border_width: 2,
        border_radius: 10,
        shadow: "sm",
        font_bold: true,
        font_size: 16,
        x: 260,
        y: -140,
        width: 200,
        height: 54,
        index: 12,
      },
      {
        tempId: 4,
        card_type: "text",
        textKey: "template.kanban.task1",
        background_color: "#ffffff",
        text_color: "#1e293b",
        border_color: "#cbd5e1",
        border_width: 2,
        border_radius: 12,
        shadow: "md",
        x: -260,
        y: -30,
        width: 200,
        height: 90,
        index: 10,
      },
      {
        tempId: 5,
        card_type: "text",
        textKey: "template.kanban.task2",
        background_color: "#ffffff",
        text_color: "#1e293b",
        border_color: "#fcd34d",
        border_width: 2,
        border_radius: 12,
        shadow: "md",
        x: 0,
        y: -30,
        width: 200,
        height: 90,
        index: 10,
      },
      {
        tempId: 6,
        card_type: "text",
        textKey: "template.kanban.task3",
        background_color: "#ffffff",
        text_color: "#1e293b",
        border_color: "#6ee7b7",
        border_width: 2,
        border_radius: 12,
        shadow: "md",
        x: 260,
        y: -30,
        width: 200,
        height: 90,
        index: 10,
      },
    ],
    wires: [],
  },
  {
    id: "flowchart",
    nameKey: "template.flowchart.name",
    descriptionKey: "template.flowchart.desc",
    accentClass: "from-sky-500 to-blue-600",
    defaultTitleKey: "template.flowchart.defaultTitle",
    theme: "junie",
    background_pattern: "grid",
    wire_style: "curved",
    cards: [
      {
        tempId: 1,
        card_type: "text",
        textKey: "template.flowchart.start",
        background_color: "#6366f1",
        text_color: "#ffffff",
        border_color: "#4338ca",
        border_width: 2,
        border_radius: 32,
        shape: "pill",
        shadow: "md",
        font_bold: true,
        x: 0,
        y: -180,
        width: 140,
        height: 60,
        index: 10,
      },
      {
        tempId: 2,
        card_type: "text",
        textKey: "template.flowchart.decision",
        background_color: "#fef3c7",
        text_color: "#0f172a",
        border_color: "#f59e0b",
        border_width: 2,
        border_radius: 12,
        shape: "diamond",
        shadow: "md",
        font_bold: true,
        x: 0,
        y: -30,
        width: 240,
        height: 130,
        index: 10,
      },
      {
        tempId: 3,
        card_type: "text",
        textKey: "template.flowchart.deploy",
        background_color: "#bbf7d0",
        text_color: "#14532d",
        border_color: "#10b981",
        border_width: 2,
        border_radius: 12,
        shape: "pill",
        shadow: "md",
        font_bold: true,
        x: -200,
        y: 130,
        width: 150,
        height: 75,
        index: 10,
      },
      {
        tempId: 4,
        card_type: "text",
        textKey: "template.flowchart.fix",
        background_color: "#fecdd3",
        text_color: "#881337",
        border_color: "#ec4899",
        border_width: 2,
        border_radius: 12,
        shadow: "md",
        font_bold: true,
        x: 200,
        y: 130,
        width: 150,
        height: 75,
        index: 10,
      },
    ],
    wires: [
      { fromTempId: 1, fromSide: "s", toTempId: 2, toSide: "n", arrow_mode: "end" },
      {
        fromTempId: 2,
        fromSide: "w",
        toTempId: 3,
        toSide: "n",
        labelKey: "template.flowchart.yes",
        arrow_mode: "end",
        color: "#10b981",
      },
      {
        fromTempId: 2,
        fromSide: "e",
        toTempId: 4,
        toSide: "n",
        labelKey: "template.flowchart.no",
        arrow_mode: "end",
        color: "#ec4899",
      },
    ],
  },
]

export function getTemplateById(id: TemplateId): ProjectTemplate {
  return PROJECT_TEMPLATES.find((t) => t.id === id) ?? PROJECT_TEMPLATES[0]
}

export function getLocalizedTemplate(id: TemplateId, locale: Locale): ResolvedProjectTemplate {
  const tpl = getTemplateById(id)
  return {
    id: tpl.id,
    name: translate(tpl.nameKey, undefined, locale),
    description: translate(tpl.descriptionKey, undefined, locale),
    accentClass: tpl.accentClass,
    defaultTitle: translate(tpl.defaultTitleKey, undefined, locale),
    theme: tpl.theme,
    background_pattern: tpl.background_pattern,
    wire_style: tpl.wire_style,
    cards: tpl.cards.map(({ textKey, text, ...rest }) => ({
      ...rest,
      text: textKey ? translate(textKey, undefined, locale) : (text ?? ""),
    })),
    wires: tpl.wires.map(({ labelKey, label, ...rest }) => ({
      ...rest,
      label: labelKey ? translate(labelKey, undefined, locale) : label,
    })),
  }
}
