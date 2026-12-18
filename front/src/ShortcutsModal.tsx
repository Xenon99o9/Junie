import { useEffect } from "react"
import { X, Keyboard } from "lucide-react"
import { useI18n, type Locale } from "./i18nContext"

interface ShortcutsModalProps {
  onClose: () => void
}

const GROUPS_BY_LOCALE: Record<
  Locale,
  { title: string; items: { keys: string[]; label: string }[] }[]
> = {
  fr: [
    {
      title: "Modes et outils",
      items: [
        { keys: ["C"], label: "Basculer mode Relier les cartes / Classique" },
        { keys: ["V"], label: "Revenir au mode Classique (Sélection)" },
        { keys: ["Échap"], label: "Quitter le mode actif / fermer les panneaux" },
        { keys: ["N"], label: "Ajouter une nouvelle carte texte" },
        { keys: ["I"], label: "Ajouter une nouvelle carte image" },
        { keys: ["G"], label: "Activer / désactiver l'aimantation grille (20px)" },
        { keys: ["P"], label: "Ouvrir / fermer Personnalisation & Stickers" },
        { keys: ["H"], label: "Masquer / afficher la barre d'outils" },
        { keys: ["?"], label: "Afficher cette aide des raccourcis" },
      ],
    },
    {
      title: "Sélection et édition",
      items: [
        { keys: ["Shift", "Clic"], label: "Ajouter / retirer une carte de la sélection" },
        { keys: ["Shift", "Glisser"], label: "Sélection au lasso sur le fond" },
        { keys: ["Ctrl", "A"], label: "Tout sélectionner" },
        { keys: ["Ctrl", "C"], label: "Copier les cartes et fils sélectionnés" },
        { keys: ["Ctrl", "V"], label: "Coller les cartes / une image du presse-papiers" },
        { keys: ["Ctrl", "D"], label: "Dupliquer la sélection" },
        { keys: ["Flèches"], label: "Déplacer précisément la sélection (+Shift = 1px)" },
        { keys: ["Suppr"], label: "Supprimer la sélection ou le fil actif" },
        { keys: ["Ctrl", "Z"], label: "Annuler la dernière action" },
        { keys: ["Ctrl", "Y"], label: "Rétablir l'action annulée" },
      ],
    },
    {
      title: "Mindmap rapide",
      items: [
        { keys: ["Tab"], label: "Créer une carte enfant reliée à droite" },
        { keys: ["Entrée"], label: "Créer une carte sœur sous la carte active" },
        { keys: ["Glisser poignée"], label: "Quick-Connect : relier ou créer une carte" },
      ],
    },
    {
      title: "Navigation et recherche",
      items: [
        { keys: ["Ctrl", "F"], label: "Rechercher une carte par texte" },
        { keys: ["F"], label: "Centrer la vue sur toutes les cartes (Fit)" },
        { keys: ["+"], label: "Zoomer (+20%)" },
        { keys: ["-"], label: "Dézoomer (-20%)" },
        { keys: ["0"], label: "Réinitialiser le zoom (100%)" },
        { keys: ["Ctrl", "Molette"], label: "Zoom fluide centré sur le curseur" },
        { keys: ["Clic droit"], label: "Menu contextuel (map ou carte)" },
      ],
    },
  ],
  en: [
    {
      title: "Modes & tools",
      items: [
        { keys: ["C"], label: "Toggle Connect cards / Select mode" },
        { keys: ["V"], label: "Return to Select mode" },
        { keys: ["Esc"], label: "Exit active mode / close panels" },
        { keys: ["N"], label: "Add a new text card" },
        { keys: ["I"], label: "Add a new image card" },
        { keys: ["G"], label: "Toggle grid snap (20px)" },
        { keys: ["P"], label: "Open / close Customization & Stickers" },
        { keys: ["H"], label: "Hide / show toolbar" },
        { keys: ["?"], label: "Show this keyboard shortcuts help" },
      ],
    },
    {
      title: "Selection & editing",
      items: [
        { keys: ["Shift", "Click"], label: "Add / remove card from selection" },
        { keys: ["Shift", "Drag"], label: "Lasso selection on canvas" },
        { keys: ["Ctrl", "A"], label: "Select all cards" },
        { keys: ["Ctrl", "C"], label: "Copy selected cards and internal wires" },
        { keys: ["Ctrl", "V"], label: "Paste copied cards or clipboard image" },
        { keys: ["Ctrl", "D"], label: "Duplicate selection" },
        { keys: ["Arrows"], label: "Nudge selection (+Shift = 1px)" },
        { keys: ["Del"], label: "Delete selection or active wire" },
        { keys: ["Ctrl", "Z"], label: "Undo last action" },
        { keys: ["Ctrl", "Y"], label: "Redo undone action" },
      ],
    },
    {
      title: "Fast mindmap",
      items: [
        { keys: ["Tab"], label: "Create a connected child card to the right" },
        { keys: ["Enter"], label: "Create a sibling card below the active card" },
        { keys: ["Drag handle"], label: "Quick-Connect: link or spawn a new card" },
      ],
    },
    {
      title: "Navigation & search",
      items: [
        { keys: ["Ctrl", "F"], label: "Search cards by text" },
        { keys: ["F"], label: "Fit all cards in view" },
        { keys: ["+"], label: "Zoom in (+20%)" },
        { keys: ["-"], label: "Zoom out (-20%)" },
        { keys: ["0"], label: "Reset zoom (100%)" },
        { keys: ["Ctrl", "Wheel"], label: "Smooth cursor-centered zoom" },
        { keys: ["Right click"], label: "Context menu (canvas or card)" },
      ],
    },
  ],
}

export default function ShortcutsModal({ onClose }: ShortcutsModalProps) {
  const { locale, t } = useI18n()
  const groups = GROUPS_BY_LOCALE[locale]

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
          {groups.map((group) => (
            <section key={group.title} className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide opacity-60">
                {group.title}
              </h3>
              <div className="space-y-1.5">
                {group.items.map(({ keys, label }) => (
                  <div
                    key={label}
                    className="flex items-center justify-between gap-2 text-xs py-1 border-b border-base-200 last:border-0"
                  >
                    <span className="opacity-85">{label}</span>
                    <span className="flex items-center gap-1 shrink-0">
                      {keys.map((k) => (
                        <kbd
                          key={k}
                          className="kbd kbd-xs bg-base-200 border border-base-300 font-mono"
                        >
                          {k}
                        </kbd>
                      ))}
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
