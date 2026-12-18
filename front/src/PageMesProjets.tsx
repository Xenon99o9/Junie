import { useEffect, useMemo, useState } from 'react';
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
  Search,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { PaginatedResponse, Projet, UserProfile } from './types';
import { fetchProjectsFiltered } from './fetch';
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

type ProjectScope = 'all' | 'mine' | 'shared' | 'public' | 'private';
type ProjectOrdering = '-updated_at' | 'title' | '-cards_count';

const PAGE_SIZE = 12;

function isPaginatedResponse<T>(data: PaginatedResponse<T> | T[]): data is PaginatedResponse<T> {
  return !Array.isArray(data) && Array.isArray(data.results) && typeof data.count === 'number';
}

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

function filterAndSortLocally(
  list: Projet[],
  query: string,
  scope: ProjectScope,
  ordering: ProjectOrdering,
  currentUserId: number | undefined,
): Projet[] {
  const q = query.trim().toLowerCase();
  const filtered = list.filter((p) => {
    if (q) {
      const inTitle = p.title.toLowerCase().includes(q);
      const inDesc = (p.description ?? '').toLowerCase().includes(q);
      if (!inTitle && !inDesc) return false;
    }
    if (scope === 'mine') {
      if (currentUserId !== undefined && p.owner !== undefined && p.owner !== currentUserId) {
        return false;
      }
    } else if (scope === 'shared') {
      if (currentUserId === undefined || p.owner === undefined || p.owner === currentUserId) {
        return false;
      }
    } else if (scope === 'public') {
      if (!p.public) return false;
    } else if (scope === 'private') {
      if (p.public) return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    if (ordering === 'title') {
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
    }
    if (ordering === '-cards_count') {
      const ca = a.cards_count ?? a.preview_cards?.length ?? 0;
      const cb = b.cards_count ?? b.preview_cards?.length ?? 0;
      return cb - ca;
    }
    const da = a.updated_at ? new Date(a.updated_at).getTime() : 0;
    const db = b.updated_at ? new Date(b.updated_at).getTime() : 0;
    return db - da;
  });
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

  // Search, filter, sort & pagination state
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [scope, setScope] = useState<ProjectScope>('all');
  const [ordering, setOrdering] = useState<ProjectOrdering>('-updated_at');
  const [page, setPage] = useState(1);

  // Server-backed query result (null = use local fallback)
  const [serverPageItems, setServerPageItems] = useState<Projet[] | null>(null);
  const [serverTotalCount, setServerTotalCount] = useState<number>(0);
  const [settledRequestKey, setSettledRequestKey] = useState<string>('');

  const requestKey = `${debouncedQuery.trim()}|${scope}|${ordering}|${page}|${projets.length}`;
  const isLoadingList = !isGuest && settledRequestKey !== requestKey;

  // Debounce search input for backend queries while keeping local feedback instant
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Fetch filtered/sorted/paginated projects from backend when authenticated
  useEffect(() => {
    if (isGuest) return;
    let cancelled = false;
    fetchProjectsFiltered({
      q: debouncedQuery.trim() || undefined,
      scope: scope === 'all' ? undefined : scope,
      ordering,
      page,
      page_size: PAGE_SIZE,
    })
      .then((data) => {
        if (cancelled) return;
        if (isPaginatedResponse(data)) {
          setServerPageItems(data.results);
          setServerTotalCount(data.count);
        } else if (Array.isArray(data)) {
          // Graceful fallback if backend returns a plain array
          const start = (page - 1) * PAGE_SIZE;
          setServerTotalCount(data.length);
          setServerPageItems(data.slice(start, start + PAGE_SIZE));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setServerPageItems(null);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSettledRequestKey(requestKey);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isGuest, debouncedQuery, scope, ordering, page, projets, requestKey]);

  const localFiltered = useMemo(
    () => filterAndSortLocally(projets, searchInput, scope, ordering, currentUser?.id),
    [projets, searchInput, scope, ordering, currentUser?.id],
  );

  // While the user is actively typing before debounce settles, show instant local filtering
  const isTypingPending = searchInput !== debouncedQuery;
  const useLocalView = isGuest || serverPageItems === null || isTypingPending;

  const totalCount = useLocalView ? localFiltered.length : serverTotalCount;
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  const displayedProjects = useMemo(() => {
    if (useLocalView) {
      const start = (safePage - 1) * PAGE_SIZE;
      return localFiltered.slice(start, start + PAGE_SIZE);
    }
    return serverPageItems ?? [];
  }, [useLocalView, localFiltered, safePage, serverPageItems]);

  const hasActiveFilters = searchInput.trim() !== '' || scope !== 'all';

  const resetFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setScope('all');
    setOrdering('-updated_at');
    setPage(1);
  };

  const handleScopeChange = (nextScope: ProjectScope) => {
    setScope(nextScope);
    setPage(1);
  };

  const handleOrderingChange = (nextOrdering: ProjectOrdering) => {
    setOrdering(nextOrdering);
    setPage(1);
  };

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    setPage(1);
  };

  const handleProjectUpdatedLocally = (updated: Projet) => {
    setSettingsProject((prev) => (prev && prev.id === updated.id ? updated : prev));
    setServerPageItems((prev) =>
      prev ? prev.map((p) => (p.id === updated.id ? updated : p)) : prev,
    );
  };

  const handleShare = async (projet: Projet) => {
    if (!projet.share_token || projet.share_enabled === false) return;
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

  const scopePills: { value: ProjectScope; label: string }[] = [
    { value: 'all', label: isEn ? 'All' : 'Tous' },
    { value: 'mine', label: isEn ? 'My projects' : 'Mes projets' },
    { value: 'shared', label: isEn ? 'Shared with me' : 'Partagés avec moi' },
    { value: 'public', label: isEn ? 'Public' : 'Publics' },
    { value: 'private', label: isEn ? 'Private' : 'Privés' },
  ];

  return (
    <div className="p-6 md:p-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl md:text-3xl font-bold text-gray-900">{t('projects.title')}</h2>
          {totalCount > 0 && (
            <p className="text-xs text-gray-500 mt-1">
              {totalCount}{' '}
              {isEn
                ? totalCount === 1
                  ? 'project'
                  : 'projects'
                : totalCount === 1
                  ? 'projet'
                  : 'projets'}
            </p>
          )}
        </div>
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

      {/* Search, Filter Pills & Sort Controls */}
      <div className="bg-white rounded-xl border border-gray-200 p-4 space-y-3 shadow-xs">
        <div className="flex flex-col sm:flex-row gap-3">
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              placeholder={
                isEn
                  ? 'Search projects by title or description...'
                  : 'Rechercher par titre ou description...'
              }
              aria-label={isEn ? 'Search projects' : 'Rechercher des projets'}
              className="w-full pl-9 pr-9 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg outline-none focus:bg-white focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 transition-all"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => handleSearchChange('')}
                aria-label={isEn ? 'Clear search' : 'Effacer la recherche'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-gray-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Sort Selector */}
          <div className="flex items-center gap-2 shrink-0">
            <ArrowUpDown className="w-4 h-4 text-gray-400 shrink-0" />
            <select
              value={ordering}
              onChange={(e) => handleOrderingChange(e.target.value as ProjectOrdering)}
              aria-label={isEn ? 'Sort projects' : 'Trier les projets'}
              className="px-3 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg text-gray-700 outline-none focus:bg-white focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
            >
              <option value="-updated_at">
                {isEn ? 'Last modified' : 'Dernière modification'}
              </option>
              <option value="title">{isEn ? 'Title (A–Z)' : 'Titre (A–Z)'}</option>
              <option value="-cards_count">{isEn ? 'Card count' : 'Nombre de cartes'}</option>
            </select>
          </div>
        </div>

        {/* Quick Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={isEn ? 'Filter projects' : 'Filtrer les projets'}>
            {scopePills.map((pill) => {
              const active = scope === pill.value;
              return (
                <button
                  key={pill.value}
                  type="button"
                  onClick={() => handleScopeChange(pill.value)}
                  className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                    active
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-gray-100 text-gray-600 hover:bg-gray-200 hover:text-gray-900'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {isLoadingList && (
            <span className="inline-flex items-center gap-1.5 text-xs text-gray-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {isEn ? 'Updating...' : 'Mise à jour...'}
            </span>
          )}
        </div>
      </div>

      {/* Empty States or Project Grid */}
      {displayedProjects.length === 0 ? (
        <div className="bg-white rounded-xl border border-dashed border-gray-300 p-12 text-center space-y-3">
          <p className="text-gray-500 text-sm">
            {hasActiveFilters
              ? isEn
                ? 'No projects match your current search or filter.'
                : 'Aucun projet ne correspond à votre recherche ou filtre.'
              : t('projects.empty')}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              {isEn ? 'Reset filters' : 'Réinitialiser les filtres'}
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {displayedProjects.map((projet) => {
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

              const shareDisabled = projet.share_enabled === false;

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
                              disabled={shareDisabled}
                              onClick={() => void handleShare(projet)}
                              title={
                                shareDisabled
                                  ? isEn
                                    ? 'Share link disabled'
                                    : 'Lien de partage désactivé'
                                  : copiedId === projet.id
                                    ? t('toolbar.shareCopied')
                                    : t('toolbar.share')
                              }
                              aria-label={`Partager ${projet.title}`}
                              className={`p-1 rounded ${
                                shareDisabled
                                  ? 'text-gray-300 cursor-not-allowed'
                                  : copiedId === projet.id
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

          {/* Pagination Controls */}
          {totalCount > PAGE_SIZE && (
            <nav
              aria-label={isEn ? 'Projects pagination' : 'Pagination des projets'}
              className="flex items-center justify-between pt-4 border-t border-gray-200"
            >
              <p className="text-xs text-gray-500">
                {isEn
                  ? `Page ${safePage} of ${totalPages} (${totalCount} total)`
                  : `Page ${safePage} sur ${totalPages} (${totalCount} au total)`}
              </p>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage(Math.max(1, safePage - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  {isEn ? 'Previous' : 'Précédent'}
                </button>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage(Math.min(totalPages, safePage + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isEn ? 'Next' : 'Suivant'}
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </nav>
          )}
        </>
      )}

      {settingsProject && (
        <ProjectSettingsModal
          project={settingsProject}
          currentUser={currentUser}
          isGuest={isGuest}
          onClose={() => setSettingsProject(null)}
          onSave={onUpdateProjectDetails}
          onProjectUpdated={handleProjectUpdatedLocally}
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
              {t('projects.deleteConfirm')} &quot;{confirmDeleteProject.title}&quot; ?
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
