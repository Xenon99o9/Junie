import { useState } from 'react';
import {
  Plus,
  Edit2,
  Play,
  Trash2,
  Check,
  X,
  Share2,
  Globe,
  Lock,
  SlidersHorizontal,
  Layers,
  Loader2,
} from 'lucide-react';
import type { Projet, UserProfile } from './types';
import { useI18n } from './i18nContext';
import ProjectPreview from './ProjectPreview';
import ProjectSettingsModal, { type ProjectDetailsPatch } from './ProjectSettingsModal';

interface PageMesProjetsProps {
  projets: Projet[];
  currentUser: UserProfile | null;
  isGuest: boolean;
  isCreatingProject?: boolean;
  onOuvrirProjet: (projectId: number) => void;
  onCreerProjet: (title?: string) => Promise<void>;
  onRenommerProjet: (projectId: number, title: string) => Promise<void>;
  onUpdateProjectDetails: (projectId: number, patch: ProjectDetailsPatch) => Promise<void>;
  onTogglePublic: (projectId: number, nextPublic: boolean) => Promise<void>;
  onSupprimerProjet: (projectId: number) => Promise<void>;
}

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

export default function PageMesProjets({
  projets,
  currentUser,
  isGuest,
  isCreatingProject = false,
  onOuvrirProjet,
  onCreerProjet,
  onRenommerProjet,
  onUpdateProjectDetails,
  onTogglePublic,
  onSupprimerProjet,
}: PageMesProjetsProps) {
  const { t, locale } = useI18n();
  const isEn = locale === 'en';
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [confirmDeleteProject, setConfirmDeleteProject] = useState<Projet | null>(null);
  const [settingsProject, setSettingsProject] = useState<Projet | null>(null);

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

  return (
    <div className="p-6 md:p-8">
      <div className="flex items-center justify-between mb-8">
        <h2 className="text-2xl md:text-3xl font-bold text-gray-900">{t('projects.title')}</h2>
        <button
          disabled={isCreatingProject}
          onClick={() => void onCreerProjet()}
          className="flex items-center bg-indigo-600 text-white px-4 py-2 rounded-lg font-medium hover:bg-indigo-700 transition-colors shadow-sm disabled:opacity-60"
        >
          {isCreatingProject ? (
            <Loader2 className="w-5 h-5 mr-2 animate-spin" />
          ) : (
            <Plus className="w-5 h-5 mr-2" />
          )}
          {t('projects.new')}
        </button>
      </div>

      {projets.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-gray-300 p-12 text-center text-gray-500">
          {t('projects.empty')}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
          {projets.map((projet) => {
            const isEditing = editingId === projet.id;
            const cardsCount = projet.cards_count ?? projet.preview_cards?.length ?? 0;
            const people: { id: string; username: string; isOwner?: boolean }[] = [];
            const ownerName =
              projet.owner_info?.username ||
              currentUser?.username ||
              (isEn ? 'Guest' : 'Invité');
            people.push({ id: `owner-${projet.id}`, username: ownerName, isOwner: true });
            for (const c of projet.collaborators ?? []) {
              people.push({ id: `collab-${c.id}`, username: c.username });
            }

            return (
              <div
                key={projet.id}
                className="group bg-white rounded-xl border border-gray-200 overflow-hidden hover:shadow-xl hover:border-indigo-200 transition-all flex flex-col"
              >
                {/* Live SVG Preview thumbnail */}
                <div
                  onClick={() => onOuvrirProjet(projet.id)}
                  className="h-44 relative overflow-hidden border-b border-gray-100 cursor-pointer"
                >
                  <ProjectPreview project={projet} className="w-full h-full" />

                  {/* Top badges */}
                  <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between pointer-events-none">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/90 backdrop-blur-xs text-[11px] font-medium text-gray-700 shadow-xs border border-gray-200/70">
                      <Layers className="w-3 h-3 text-indigo-500" />
                      {cardsCount}
                    </span>
                    {projet.id >= 0 && (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full backdrop-blur-xs text-[11px] font-medium shadow-xs ${
                          projet.public
                            ? 'bg-emerald-50/90 text-emerald-700 border border-emerald-200/70'
                            : 'bg-white/90 text-gray-600 border border-gray-200/70'
                        }`}
                      >
                        {projet.public ? (
                          <>
                            <Globe className="w-3 h-3" /> {isEn ? 'Public' : 'Public'}
                          </>
                        ) : (
                          <>
                            <Lock className="w-3 h-3" /> {isEn ? 'Private' : 'Privé'}
                          </>
                        )}
                      </span>
                    )}
                  </div>

                  {/* Hover open overlay */}
                  <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOuvrirProjet(projet.id);
                      }}
                      aria-label={`Ouvrir ${projet.title}`}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-white rounded-full hover:bg-gray-50 shadow-lg text-xs font-semibold text-gray-900"
                    >
                      <Play className="w-3.5 h-3.5 fill-current text-indigo-600" />
                      {isEn ? 'Open' : 'Ouvrir'}
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSettingsProject(projet);
                      }}
                      aria-label={isEn ? 'Project settings' : 'Paramètres du projet'}
                      className="p-2 bg-white/95 rounded-full hover:bg-white shadow-lg text-gray-700 hover:text-indigo-600"
                    >
                      <SlidersHorizontal className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Card body */}
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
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
                      <h4 className="font-semibold text-gray-900 truncate">{projet.title}</h4>
                    )}

                    {projet.description ? (
                      <p className="text-xs text-gray-600 line-clamp-2 leading-relaxed">
                        {projet.description}
                      </p>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSettingsProject(projet)}
                        className="text-xs text-gray-400 hover:text-indigo-600 italic text-left"
                      >
                        {isEn ? '+ Add a description...' : '+ Ajouter une description...'}
                      </button>
                    )}
                  </div>

                  {/* Footer: People avatars + date + actions */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100">
                    <div className="flex items-center gap-2 min-w-0">
                      <button
                        type="button"
                        onClick={() => setSettingsProject(projet)}
                        title={people.map((p) => p.username).join(', ')}
                        className="flex items-center -space-x-1.5 shrink-0"
                      >
                        {people.slice(0, 3).map((person) => (
                          <span
                            key={person.id}
                            className={`w-6 h-6 rounded-full text-[10px] font-semibold flex items-center justify-center ring-2 ring-white ${
                              person.isOwner
                                ? 'bg-indigo-600 text-white'
                                : 'bg-purple-500 text-white'
                            }`}
                          >
                            {getInitials(person.username)}
                          </span>
                        ))}
                        {people.length > 3 && (
                          <span className="w-6 h-6 rounded-full bg-gray-200 text-gray-700 text-[10px] font-semibold flex items-center justify-center ring-2 ring-white">
                            +{people.length - 3}
                          </span>
                        )}
                      </button>
                      {projet.updated_at && (
                        <span className="text-[11px] text-gray-400 truncate">
                          {new Date(projet.updated_at).toLocaleDateString(
                            locale === 'fr' ? 'fr-FR' : 'en-US',
                          )}
                        </span>
                      )}
                    </div>

                    {!isEditing && (
                      <div className="flex gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setSettingsProject(projet)}
                          title={isEn ? 'Project settings & people' : 'Paramètres et participants'}
                          className="text-gray-400 hover:text-indigo-600 p-1 rounded"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                        </button>
                        {projet.id >= 0 && (
                          <button
                            onClick={() => void onTogglePublic(projet.id, !projet.public)}
                            title={
                              projet.public
                                ? isEn
                                  ? 'Public (click to make private)'
                                  : 'Public (cliquer pour rendre privé)'
                                : isEn
                                  ? 'Private (click to make public)'
                                  : 'Privé (cliquer pour rendre public)'
                            }
                            aria-label={`Visibilité de ${projet.title}`}
                            className={`p-1 rounded ${
                              projet.public
                                ? 'text-emerald-600 hover:text-emerald-700'
                                : 'text-gray-400 hover:text-indigo-600'
                            }`}
                          >
                            {projet.public ? (
                              <Globe className="w-3.5 h-3.5" />
                            ) : (
                              <Lock className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        {projet.share_token && (
                          <button
                            onClick={() => void handleShare(projet)}
                            title={
                              copiedId === projet.id
                                ? t('toolbar.shareCopied')
                                : t('toolbar.share')
                            }
                            aria-label={`Partager ${projet.title}`}
                            className={`p-1 rounded ${
                              copiedId === projet.id
                                ? 'text-emerald-600'
                                : 'text-gray-400 hover:text-indigo-600'
                            }`}
                          >
                            {copiedId === projet.id ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <Share2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          onClick={() => startRename(projet)}
                          aria-label={`Renommer ${projet.title}`}
                          className="text-gray-400 hover:text-indigo-600 p-1 rounded"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setConfirmDeleteProject(projet)}
                          aria-label={`Supprimer ${projet.title}`}
                          className="text-gray-400 hover:text-red-600 p-1 rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {settingsProject && (
        <ProjectSettingsModal
          project={settingsProject}
          currentUser={currentUser}
          isGuest={isGuest}
          onClose={() => setSettingsProject(null)}
          onSave={onUpdateProjectDetails}
        />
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
            <h3 className="text-lg font-bold text-gray-900">{t('projects.deleteTitle')}</h3>
            <p className="text-sm text-gray-600">
              {t('projects.deleteConfirm')} "{confirmDeleteProject.title}" ?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteProject(null)}
                className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                {t('common.cancel')}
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
                {t('common.delete')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
