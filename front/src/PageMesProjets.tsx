import { useState } from 'react';
import { Plus, Edit2, Play, Trash2, Check, X, Share2, Globe, Lock } from 'lucide-react';
import type { Projet } from './types';
import { useI18n } from './i18nContext';

interface PageMesProjetsProps {
  projets: Projet[];
  onOuvrirProjet: (projectId: number) => void;
  onCreerProjet: (title?: string) => Promise<void>;
  onRenommerProjet: (projectId: number, title: string) => Promise<void>;
  onTogglePublic: (projectId: number, nextPublic: boolean) => Promise<void>;
  onSupprimerProjet: (projectId: number) => Promise<void>;
}

const CARD_COLORS = [
  'bg-indigo-100',
  'bg-purple-100',
  'bg-pink-100',
  'bg-sky-100',
  'bg-emerald-100',
  'bg-amber-100',
];

export default function PageMesProjets({
  projets,
  onOuvrirProjet,
  onCreerProjet,
  onRenommerProjet,
  onTogglePublic,
  onSupprimerProjet,
}: PageMesProjetsProps) {
  const { t, locale } = useI18n();
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState<Projet | null>(null);

  const handleShare = async (projet: Projet) => {
    if (!projet.share_token) return;
    const sharePath =
      locale === 'en' ? `/en/share/${projet.share_token}` : `/fr/partage/${projet.share_token}`;
    const shareUrl = `${window.location.origin}${sharePath}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(projet.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === projet.id ? null : prev)), 2000);
    } catch {
      window.prompt('Lien de partage :', shareUrl);
    }
  };

  const startRename = (projet: Projet) => {
    setEditingId(projet.id);
    setEditingTitle(projet.title);
  };

  const confirmRename = async (projectId: number) => {
    if (editingTitle.trim()) {
      await onRenommerProjet(projectId, editingTitle);
    }
    setEditingId(null);
  };

  const handleDelete = (projet: Projet) => {
    setConfirmDeleteProject(projet);
  };

  return (
    <div className="p-8">
      <div className="flex items-center justify-between mb-8">
        <h2 className="text-3xl font-bold text-gray-900">{t('projects.title')}</h2>
        <button
          onClick={() => void onCreerProjet()}
          className="flex items-center bg-indigo-600 text-white px-4 py-2 rounded-lg font-medium hover:bg-indigo-700 transition-colors shadow-sm"
        >
          <Plus className="w-5 h-5 mr-2" />
          {t('projects.new')}
        </button>
      </div>

      {projets.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-gray-300 p-12 text-center text-gray-500">
          {t('projects.empty')}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {projets.map((projet, idx) => {
            const bgColor = CARD_COLORS[idx % CARD_COLORS.length];
            const isEditing = editingId === projet.id;

            return (
              <div
                key={projet.id}
                className="group bg-white rounded-xl border border-gray-200 overflow-hidden hover:shadow-xl transition-all flex flex-col"
              >
                <div className={`h-40 ${bgColor} relative flex items-center justify-center`}>
                  <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3">
                    <button
                      onClick={() => onOuvrirProjet(projet.id)}
                      aria-label={`Ouvrir ${projet.title}`}
                      className="p-2 bg-white rounded-full hover:bg-gray-100 shadow-lg text-gray-800"
                    >
                      <Play className="w-5 h-5 ml-0.5" />
                    </button>
                  </div>
                </div>
                <div className="p-4 flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    {isEditing ? (
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={editingTitle}
                          onChange={(e) => setEditingTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void confirmRename(projet.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-full px-2 py-1 text-sm border border-indigo-400 rounded outline-none"
                          autoFocus
                        />
                        <button
                          onClick={() => void confirmRename(projet.id)}
                          aria-label="Valider"
                          className="text-emerald-600 p-1"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => setEditingId(null)}
                          aria-label="Annuler"
                          className="text-gray-400 p-1"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <h4 className="font-medium text-gray-900 truncate">{projet.title}</h4>
                    )}
                    {projet.updated_at && (
                      <p className="text-xs text-gray-500 mt-1">
                        {t('projects.modified')}{' '}
                        {new Date(projet.updated_at).toLocaleDateString(
                          locale === 'fr' ? 'fr-FR' : 'en-US',
                        )}
                      </p>
                    )}
                  </div>

                  {!isEditing && (
                    <div className="flex gap-1 shrink-0">
                      {projet.id >= 0 && (
                        <button
                          onClick={() => void onTogglePublic(projet.id, !projet.public)}
                          title={
                            projet.public
                              ? 'Projet public (cliquer pour rendre privé)'
                              : 'Projet privé (cliquer pour rendre public)'
                          }
                          aria-label={`Visibilité de ${projet.title}`}
                          className={`p-1 ${
                            projet.public
                              ? 'text-emerald-600 hover:text-emerald-700'
                              : 'text-gray-400 hover:text-indigo-600'
                          }`}
                        >
                          {projet.public ? (
                            <Globe className="w-4 h-4" />
                          ) : (
                            <Lock className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      {projet.share_token && (
                        <button
                          onClick={() => void handleShare(projet)}
                          title={copiedId === projet.id ? 'Lien copié !' : 'Copier le lien de partage'}
                          aria-label={`Partager ${projet.title}`}
                          className={`p-1 ${
                            copiedId === projet.id
                              ? 'text-emerald-600'
                              : 'text-gray-400 hover:text-indigo-600'
                          }`}
                        >
                          {copiedId === projet.id ? (
                            <Check className="w-4 h-4" />
                          ) : (
                            <Share2 className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      <button
                        onClick={() => startRename(projet)}
                        aria-label={`Renommer ${projet.title}`}
                        className="text-gray-400 hover:text-indigo-600 p-1"
                      >
                        <Edit2 className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(projet)}
                        aria-label={`Supprimer ${projet.title}`}
                        className="text-gray-400 hover:text-red-600 p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {confirmDeleteProject && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setConfirmDeleteProject(null)}
        >
          <div
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-lg font-bold text-gray-900">Supprimer le projet</h3>
            <p className="text-sm text-gray-600">
              Voulez-vous supprimer définitivement "{confirmDeleteProject.title}" ?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteProject(null)}
                className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = confirmDeleteProject.id;
                  setConfirmDeleteProject(null);
                  void onSupprimerProjet(id);
                }}
                className="px-4 py-2 text-sm font-semibold bg-red-600 text-white hover:bg-red-700 rounded-lg"
              >
                Supprimer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
