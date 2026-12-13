import { X, Bold, Italic, RotateCcw } from "lucide-react"
import type { Card, FontFamily, Projet, Wire } from "./types"
import { FONT_FAMILIES, PROJECT_THEMES, STICKERS } from "./stickers"

interface StylePanelProps {
  project: Projet
  selectedCard: Card | null
  selectedWire: Wire | null
  onClose: () => void
  onUpdateProject: (patch: Partial<Projet>) => void
  onUpdateCard: (id: number, patch: Partial<Card>) => void
  onUpdateWire: (id: number, patch: Partial<Wire>) => void
  onAddSticker: (stickerId: string, defaultColor: string) => void
}

export default function StylePanel({
  project,
  selectedCard,
  selectedWire,
  onClose,
  onUpdateProject,
  onUpdateCard,
  onUpdateWire,
  onAddSticker,
}: StylePanelProps) {
  return (
    <aside
      className="fixed top-4 right-4 z-40 w-72 max-h-[calc(100vh-2rem)] overflow-y-auto rounded-xl bg-base-100 text-base-content shadow-2xl border border-base-300 p-4 space-y-5"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-base-300 pb-2">
        <h3 className="font-bold text-sm">Personnalisation</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fermer le panneau de personnalisation"
          className="btn btn-ghost btn-xs btn-circle"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Style du projet */}
      <section className="space-y-3">
        <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">Projet</h4>

        <div>
          <label className="block text-xs mb-1">Thème</label>
          <select
            className="select select-bordered select-sm w-full"
            value={project.theme || "default"}
            onChange={(e) => onUpdateProject({ theme: e.target.value })}
          >
            {PROJECT_THEMES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2">
          <label className="text-xs">Couleur du fond</label>
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={project.background_color || "#ffffff"}
              onChange={(e) => onUpdateProject({ background_color: e.target.value })}
              className="w-8 h-7 rounded cursor-pointer border border-base-300"
            />
            {project.background_color && (
              <button
                type="button"
                title="Réinitialiser"
                onClick={() => onUpdateProject({ background_color: "" })}
                className="btn btn-ghost btn-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <label className="text-xs">Couleur des fils (défaut)</label>
          <div className="flex items-center gap-1.5">
            <input
              type="color"
              value={project.wire_color || "#6366f1"}
              onChange={(e) => onUpdateProject({ wire_color: e.target.value })}
              className="w-8 h-7 rounded cursor-pointer border border-base-300"
            />
            {project.wire_color && (
              <button
                type="button"
                title="Réinitialiser"
                onClick={() => onUpdateProject({ wire_color: "" })}
                className="btn btn-ghost btn-xs"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Style de la card sélectionnée */}
      {selectedCard && (
        <section className="space-y-3 border-t border-base-300 pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">
            Card sélectionnée
          </h4>

          <div className="flex items-center justify-between gap-2">
            <label className="text-xs">
              {selectedCard.card_type === "sticker" ? "Couleur du sticker" : "Couleur de la card"}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={selectedCard.background_color || "#e0e7ff"}
                onChange={(e) =>
                  onUpdateCard(selectedCard.id, { background_color: e.target.value })
                }
                className="w-8 h-7 rounded cursor-pointer border border-base-300"
              />
              {selectedCard.background_color && (
                <button
                  type="button"
                  title="Réinitialiser"
                  onClick={() => onUpdateCard(selectedCard.id, { background_color: "" })}
                  className="btn btn-ghost btn-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs mb-1">
              <span>Transparence</span>
              <span>{Math.round((selectedCard.opacity ?? 1) * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={selectedCard.opacity ?? 1}
              onChange={(e) =>
                onUpdateCard(selectedCard.id, { opacity: Number(e.target.value) })
              }
              className="range range-xs range-primary"
            />
          </div>

          {(selectedCard.card_type === "text" || selectedCard.card_type === "image_text") && (
            <>
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs">Couleur du texte</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={selectedCard.text_color || "#111827"}
                    onChange={(e) =>
                      onUpdateCard(selectedCard.id, { text_color: e.target.value })
                    }
                    className="w-8 h-7 rounded cursor-pointer border border-base-300"
                  />
                  {selectedCard.text_color && (
                    <button
                      type="button"
                      title="Réinitialiser"
                      onClick={() => onUpdateCard(selectedCard.id, { text_color: "" })}
                      className="btn btn-ghost btn-xs"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs mb-1">Calligraphie / Police</label>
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
                  <span>Taille du texte</span>
                  <span>{selectedCard.font_size ?? 16}px</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={48}
                  step={1}
                  value={selectedCard.font_size ?? 16}
                  onChange={(e) =>
                    onUpdateCard(selectedCard.id, { font_size: Number(e.target.value) })
                  }
                  className="range range-xs range-primary"
                />
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCard(selectedCard.id, { font_bold: !selectedCard.font_bold })
                  }
                  className={`btn btn-sm flex-1 ${
                    selectedCard.font_bold ? "btn-primary" : "btn-outline"
                  }`}
                >
                  <Bold className="w-4 h-4" /> Gras
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateCard(selectedCard.id, { font_italic: !selectedCard.font_italic })
                  }
                  className={`btn btn-sm flex-1 ${
                    selectedCard.font_italic ? "btn-primary" : "btn-outline"
                  }`}
                >
                  <Italic className="w-4 h-4" /> Italique
                </button>
              </div>
            </>
          )}
        </section>
      )}

      {/* Style du fil sélectionné */}
      {selectedWire && (
        <section className="space-y-3 border-t border-base-300 pt-4">
          <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">
            Fil sélectionné
          </h4>
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs">Couleur du fil</label>
            <div className="flex items-center gap-1.5">
              <input
                type="color"
                value={selectedWire.color || project.wire_color || "#6366f1"}
                onChange={(e) => onUpdateWire(selectedWire.id, { color: e.target.value })}
                className="w-8 h-7 rounded cursor-pointer border border-base-300"
              />
              {selectedWire.color && (
                <button
                  type="button"
                  title="Utiliser la couleur du projet"
                  onClick={() => onUpdateWire(selectedWire.id, { color: "" })}
                  className="btn btn-ghost btn-xs"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Stickers */}
      <section className="space-y-2 border-t border-base-300 pt-4">
        <h4 className="text-xs font-semibold uppercase tracking-wide opacity-70">Stickers</h4>
        <div className="grid grid-cols-4 gap-2">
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
