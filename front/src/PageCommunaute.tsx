import { useState, useEffect, useCallback } from 'react';
import {
  Search,
  UserPlus,
  Check,
  X,
  Users,
  Copy,
  FolderOpen,
  Trash2,
  Globe,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  Loader2,
} from 'lucide-react';
import type { FriendsPayload, PaginatedResponse, Projet, SoftUser, UserProfile } from './types';
import { apiFetchDeletePath, apiFetchGet, apiFetchPost, fetchPublicProjects } from './fetch';
import { useI18n } from './i18nContext';
import ProjectPreview from './ProjectPreview';

interface PageCommunauteProps {
  isGuest: boolean;
  currentUser: UserProfile | null;
  onOpenAuth: () => void;
  onCopyPublicProject: (projectId: number) => Promise<void>;
}

type PublicOrdering = '-updated_at' | 'title' | '-cards_count';

const DISCOVER_PAGE_SIZE = 8;

function isPaginatedResponse<T>(data: PaginatedResponse<T> | T[]): data is PaginatedResponse<T> {
  return !Array.isArray(data) && Array.isArray(data.results) && typeof data.count === 'number';
}

export default function PageCommunaute({
  isGuest,
  currentUser,
  onOpenAuth,
  onCopyPublicProject,
}: PageCommunauteProps) {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SoftUser[]>([]);
  const [friendsData, setFriendsData] = useState<FriendsPayload>({
    friends: [],
    incoming: [],
    outgoing: [],
  });
  const [selectedUser, setSelectedUser] = useState<SoftUser | null>(null);
  const [publicProjects, setPublicProjects] = useState<Projet[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Public projects discovery state
  const [discoverInput, setDiscoverInput] = useState('');
  const [discoverQuery, setDiscoverQuery] = useState('');
  const [discoverOrdering, setDiscoverOrdering] = useState<PublicOrdering>('-updated_at');
  const [discoverPage, setDiscoverPage] = useState(1);
  const [discoverItems, setDiscoverItems] = useState<Projet[]>([]);
  const [discoverTotal, setDiscoverTotal] = useState(0);
  const [discoverSettledKey, setDiscoverSettledKey] = useState<string>('');
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [copyingProjectId, setCopyingProjectId] = useState<number | null>(null);

  const discoverRequestKey = `${discoverQuery.trim()}|${discoverOrdering}|${discoverPage}`;
  const discoverLoading = !isGuest && discoverSettledKey !== discoverRequestKey;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDiscoverQuery(discoverInput);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [discoverInput]);

  useEffect(() => {
    if (isGuest) return;
    let active = true;
    fetchPublicProjects({
      q: discoverQuery.trim() || undefined,
      ordering: discoverOrdering,
      page: discoverPage,
      page_size: DISCOVER_PAGE_SIZE,
    })
      .then((data) => {
        if (!active) return;
        setDiscoverError(null);
        if (isPaginatedResponse(data)) {
          setDiscoverItems(data.results);
          setDiscoverTotal(data.count);
        } else if (Array.isArray(data)) {
          const start = (discoverPage - 1) * DISCOVER_PAGE_SIZE;
          setDiscoverTotal(data.length);
          setDiscoverItems(data.slice(start, start + DISCOVER_PAGE_SIZE));
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        setDiscoverError(
          error instanceof Error
            ? error.message
            : isEn
              ? 'Failed to load public projects.'
              : 'Erreur lors du chargement des projets publics.',
        );
      })
      .finally(() => {
        if (active) setDiscoverSettledKey(discoverRequestKey);
      });
    return () => {
      active = false;
    };
  }, [isGuest, discoverQuery, discoverOrdering, discoverPage, discoverRequestKey, isEn]);

  const loadFriends = useCallback(async () => {
    if (isGuest) return;
    try {
      const data: FriendsPayload = await apiFetchGet('friends/');
      setFriendsData(data);
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Erreur lors du chargement des amis.',
      );
    }
  }, [isGuest]);

  const searchUsers = useCallback(
    async (searchText: string) => {
      if (isGuest) return;
      try {
        const data: SoftUser[] = await apiFetchGet(
          `users/search/?q=${encodeURIComponent(searchText.trim())}`,
        );
        setResults(data.filter((u) => u.id !== currentUser?.id));
      } catch (error) {
        setErrorMessage(
          error instanceof Error ? error.message : 'Erreur lors de la recherche.',
        );
      }
    },
    [isGuest, currentUser?.id],
  );

  useEffect(() => {
    if (isGuest) return;
    let active = true;
    apiFetchGet('friends/')
      .then((data: FriendsPayload) => {
        if (active) setFriendsData(data);
      })
      .catch(() => {});
    apiFetchGet('users/search/')
      .then((data: SoftUser[]) => {
        if (active) setResults(data.filter((u) => u.id !== currentUser?.id));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isGuest, currentUser?.id]);

  const openUserProjects = async (user: SoftUser) => {
    setSelectedUser(user);
    setErrorMessage(null);
    try {
      const projects: Projet[] = await apiFetchGet(`users/${user.id}/projects/`);
      setPublicProjects(projects);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : 'Erreur lors du chargement des projets publics.',
      );
    }
  };

  const handleCopyProject = async (projectId: number) => {
    setCopyingProjectId(projectId);
    try {
      await onCopyPublicProject(projectId);
    } finally {
      setCopyingProjectId((prev) => (prev === projectId ? null : prev));
    }
  };

  const sendFriendRequest = async (toUserId: number) => {
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await apiFetchPost('friends/request/', { to_user: toUserId });
      setStatusMessage(isEn ? 'Friend request sent.' : "Demande d'ami envoyée.");
      await loadFriends();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Impossible d'envoyer la demande.",
      );
    }
  };

  const acceptRequest = async (friendshipId: number) => {
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await apiFetchPost(`friends/${friendshipId}/accept/`, {});
      setStatusMessage(isEn ? 'Friend request accepted.' : "Demande d'ami acceptée.");
      await loadFriends();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Impossible d'accepter la demande.",
      );
    }
  };

  const removeFriendship = async (friendshipId: number) => {
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await apiFetchDeletePath(`friends/${friendshipId}/`);
      await loadFriends();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : 'Impossible de supprimer cette relation.',
      );
    }
  };

  const getRelationshipStatus = (userId: number) => {
    if (
      friendsData.friends.some(
        (f) => f.from_user.id === userId || f.to_user.id === userId,
      )
    ) {
      return 'friend';
    }
    if (friendsData.outgoing.some((f) => f.to_user.id === userId)) {
      return 'outgoing';
    }
    if (friendsData.incoming.some((f) => f.from_user.id === userId)) {
      return 'incoming';
    }
    return 'none';
  };

  const discoverTotalPages = Math.max(1, Math.ceil(discoverTotal / DISCOVER_PAGE_SIZE));
  const safeDiscoverPage = Math.min(discoverPage, discoverTotalPages);

  if (isGuest) {
    return (
      <div className="p-8">
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center max-w-lg mx-auto space-y-4">
          <Users className="w-10 h-10 text-indigo-600 mx-auto" />
          <h2 className="text-xl font-bold text-gray-900">{t('nav.community')}</h2>
          <p className="text-sm text-gray-600">{t('community.guestBody')}</p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-5 py-2.5 bg-indigo-600 text-white rounded-lg text-sm font-semibold hover:bg-indigo-700"
          >
            {t('nav.loginOrSignup')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 md:p-8 space-y-8">
      <div>
        <h2 className="text-2xl md:text-3xl font-bold text-gray-900 mb-2">{t('nav.community')}</h2>
        <p className="text-sm text-gray-500">
          {isEn
            ? 'Find creators, manage your friends, and explore public projects from the community.'
            : 'Recherchez des créateurs, gérez vos amis et explorez les projets publics de la communauté.'}
        </p>
      </div>

      {statusMessage && (
        <div className="rounded-lg bg-emerald-50 text-emerald-700 px-4 py-2 text-sm">
          {statusMessage}
        </div>
      )}
      {errorMessage && (
        <div role="alert" className="rounded-lg bg-red-50 text-red-700 px-4 py-2 text-sm">
          {errorMessage}
        </div>
      )}

      {/* Discover Public Projects Section */}
      <section className="bg-white rounded-xl border border-gray-200 p-5 md:p-6 space-y-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="p-2 rounded-lg bg-indigo-50 text-indigo-600">
              <Globe className="w-5 h-5" />
            </span>
            <div>
              <h3 className="font-semibold text-gray-900 text-base">
                {isEn ? 'Discover public projects' : 'Découvrir les projets publics'}
              </h3>
              <p className="text-xs text-gray-500">
                {discoverTotal > 0
                  ? isEn
                    ? `${discoverTotal} public project${discoverTotal === 1 ? '' : 's'} available to clone`
                    : `${discoverTotal} projet${discoverTotal === 1 ? '' : 's'} public${discoverTotal === 1 ? '' : 's'} à explorer`
                  : isEn
                    ? 'Browse and copy boards shared by the community.'
                    : 'Parcourez et copiez les tableaux partagés par la communauté.'}
              </p>
            </div>
          </div>

          {discoverLoading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-gray-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {isEn ? 'Loading...' : 'Chargement...'}
            </span>
          )}
        </div>

        {/* Search & Sort toolbar */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={discoverInput}
              onChange={(e) => {
                setDiscoverInput(e.target.value);
                setDiscoverPage(1);
              }}
              placeholder={
                isEn
                  ? 'Search public projects by title or description...'
                  : 'Rechercher un projet public par titre ou description...'
              }
              aria-label={isEn ? 'Search public projects' : 'Rechercher des projets publics'}
              className="w-full pl-9 pr-9 py-2 text-sm bg-gray-50 border border-gray-200 rounded-lg outline-none focus:bg-white focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
            />
            {discoverInput && (
              <button
                type="button"
                onClick={() => {
                  setDiscoverInput('');
                  setDiscoverPage(1);
                }}
                aria-label={isEn ? 'Clear search' : 'Effacer la recherche'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 text-gray-400 hover:text-gray-600 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ArrowUpDown className="w-4 h-4 text-gray-400 shrink-0" />
            <select
              value={discoverOrdering}
              onChange={(e) => {
                setDiscoverOrdering(e.target.value as PublicOrdering);
                setDiscoverPage(1);
              }}
              aria-label={isEn ? 'Sort public projects' : 'Trier les projets publics'}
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

        {discoverError && (
          <div role="alert" className="rounded-lg bg-red-50 text-red-700 px-3 py-2 text-xs">
            {discoverError}
          </div>
        )}

        {discoverItems.length === 0 && !discoverLoading ? (
          <div className="rounded-lg border border-dashed border-gray-200 p-8 text-center text-sm text-gray-400">
            {discoverInput.trim()
              ? isEn
                ? 'No public projects match your search.'
                : 'Aucun projet public ne correspond à votre recherche.'
              : isEn
                ? 'No public projects yet.'
                : 'Aucun projet public pour le moment.'}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {discoverItems.map((projet) => {
                const cardsCount = projet.cards_count ?? projet.preview_cards?.length ?? 0;
                const isCopying = copyingProjectId === projet.id;
                return (
                  <div
                    key={projet.id}
                    className="group bg-white rounded-xl border border-gray-200 overflow-hidden hover:shadow-md hover:border-indigo-200 transition-all flex flex-col"
                  >
                    <div className="h-32 relative overflow-hidden border-b border-gray-100 bg-gray-50">
                      <ProjectPreview project={projet} className="w-full h-full" />
                      <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/90 text-[11px] font-medium text-gray-700 border border-gray-200/70">
                          <Layers className="w-3 h-3 text-indigo-500" />
                          {cardsCount}
                        </span>
                        {projet.owner_info?.username && (
                          <span className="px-2 py-0.5 rounded-full bg-white/90 text-[11px] font-medium text-gray-600 border border-gray-200/70 truncate max-w-[120px]">
                            @{projet.owner_info.username}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
                      <div className="space-y-1">
                        <h4 className="text-sm font-semibold text-gray-900 truncate">
                          {projet.title}
                        </h4>
                        {projet.description && (
                          <p className="text-xs text-gray-500 line-clamp-2 leading-relaxed">
                            {projet.description}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-100">
                        <span className="text-[11px] text-gray-400">
                          {projet.updated_at
                            ? new Date(projet.updated_at).toLocaleDateString(
                                isEn ? 'en-US' : 'fr-FR',
                              )
                            : ''}
                        </span>
                        <button
                          type="button"
                          disabled={isCopying}
                          onClick={() => void handleCopyProject(projet.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50 shrink-0"
                        >
                          {isCopying ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          {isEn ? 'Copy' : 'Copier'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {discoverTotal > DISCOVER_PAGE_SIZE && (
              <nav
                aria-label={
                  isEn ? 'Public projects pagination' : 'Pagination des projets publics'
                }
                className="flex items-center justify-between pt-3 border-t border-gray-100"
              >
                <p className="text-xs text-gray-500">
                  {isEn
                    ? `Page ${safeDiscoverPage} of ${discoverTotalPages} (${discoverTotal} total)`
                    : `Page ${safeDiscoverPage} sur ${discoverTotalPages} (${discoverTotal} au total)`}
                </p>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeDiscoverPage <= 1}
                    onClick={() => setDiscoverPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    {isEn ? 'Previous' : 'Précédent'}
                  </button>
                  <button
                    type="button"
                    disabled={safeDiscoverPage >= discoverTotalPages}
                    onClick={() => setDiscoverPage((p) => Math.min(discoverTotalPages, p + 1))}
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
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recherche d'utilisateurs */}
        <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
          <h3 className="font-semibold text-gray-900">
            {isEn ? 'Search users' : 'Rechercher un utilisateur'}
          </h3>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void searchUsers(query);
            }}
            className="flex gap-2"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isEn ? 'Username...' : 'Pseudo...'}
                className="w-full pl-9 pr-3 py-2 text-sm border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              type="submit"
              className="px-3 py-2 text-sm font-medium bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
            >
              {isEn ? 'Search' : 'Chercher'}
            </button>
          </form>

          <div className="space-y-2 max-h-72 overflow-y-auto">
            {results.length === 0 ? (
              <p className="text-xs text-gray-400">
                {isEn ? 'No users found.' : 'Aucun utilisateur trouvé.'}
              </p>
            ) : (
              results.map((u) => {
                const rel = getRelationshipStatus(u.id);
                return (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-gray-100 hover:bg-gray-50"
                  >
                    <button
                      type="button"
                      onClick={() => void openUserProjects(u)}
                      className="text-sm font-medium text-gray-800 hover:text-indigo-600 truncate text-left"
                    >
                      {u.username}
                    </button>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        title="Voir les projets publics"
                        onClick={() => void openUserProjects(u)}
                        className="p-1.5 text-gray-500 hover:text-indigo-600 rounded"
                      >
                        <FolderOpen className="w-4 h-4" />
                      </button>
                      {rel === 'none' && (
                        <button
                          type="button"
                          title="Ajouter en ami"
                          onClick={() => void sendFriendRequest(u.id)}
                          className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded"
                        >
                          <UserPlus className="w-4 h-4" />
                        </button>
                      )}
                      {rel === 'outgoing' && (
                        <span className="text-xs text-amber-600 font-medium">
                          {isEn ? 'Sent' : 'Envoyée'}
                        </span>
                      )}
                      {rel === 'friend' && (
                        <span className="text-xs text-emerald-600 font-medium">
                          {isEn ? 'Friend' : 'Ami'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Liste d'amis & Demandes */}
        <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-5">
          <div>
            <h3 className="font-semibold text-gray-900 mb-3">
              {isEn ? 'My friends' : 'Mes amis'} ({friendsData.friends.length})
            </h3>
            {friendsData.friends.length === 0 ? (
              <p className="text-xs text-gray-400">
                {isEn ? 'No friends yet.' : 'Aucun ami pour le moment.'}
              </p>
            ) : (
              <div className="space-y-2">
                {friendsData.friends.map((item) => {
                  const friend =
                    item.from_user.id === currentUser?.id ? item.to_user : item.from_user;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between p-2.5 rounded-lg bg-gray-50"
                    >
                      <button
                        type="button"
                        onClick={() => void openUserProjects(friend)}
                        className="text-sm font-medium text-gray-800 hover:text-indigo-600"
                      >
                        {friend.username}
                      </button>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          title="Voir ses projets publics"
                          onClick={() => void openUserProjects(friend)}
                          className="p-1 text-gray-500 hover:text-indigo-600"
                        >
                          <FolderOpen className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          title="Retirer des amis"
                          onClick={() => void removeFriendship(item.id)}
                          className="p-1 text-gray-400 hover:text-red-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {friendsData.incoming.length > 0 && (
            <div className="border-t border-gray-100 pt-4">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
                {isEn ? 'Incoming requests' : 'Demandes reçues'} ({friendsData.incoming.length})
              </h4>
              <div className="space-y-2">
                {friendsData.incoming.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-2 rounded-lg bg-indigo-50/60"
                  >
                    <span className="text-sm font-medium text-gray-800">
                      {item.from_user.username}
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        title="Accepter"
                        onClick={() => void acceptRequest(item.id)}
                        className="p-1 text-emerald-600 hover:bg-emerald-100 rounded"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Refuser"
                        onClick={() => void removeFriendship(item.id)}
                        className="p-1 text-red-600 hover:bg-red-100 rounded"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {friendsData.outgoing.length > 0 && (
            <div className="border-t border-gray-100 pt-4">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">
                {isEn ? 'Sent requests' : 'Demandes envoyées'} ({friendsData.outgoing.length})
              </h4>
              <div className="space-y-2">
                {friendsData.outgoing.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-2 rounded-lg bg-gray-50"
                  >
                    <span className="text-sm text-gray-700">{item.to_user.username}</span>
                    <button
                      type="button"
                      title="Annuler la demande"
                      onClick={() => void removeFriendship(item.id)}
                      className="text-xs text-gray-500 hover:text-red-600"
                    >
                      {t('common.cancel')}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Projets publics de l'utilisateur sélectionné */}
        <section className="bg-white rounded-xl border border-gray-200 p-5 space-y-4">
          <h3 className="font-semibold text-gray-900">
            {selectedUser
              ? isEn
                ? `${selectedUser.username}'s public projects`
                : `Projets publics de ${selectedUser.username}`
              : isEn
                ? 'Creator public projects'
                : 'Projets publics du créateur'}
          </h3>
          {!selectedUser ? (
            <p className="text-xs text-gray-400">
              {isEn
                ? 'Click a user or friend to browse their public projects.'
                : 'Cliquez sur un utilisateur ou un ami pour voir ses projets publics.'}
            </p>
          ) : publicProjects.length === 0 ? (
            <p className="text-xs text-gray-400">
              {isEn
                ? `${selectedUser.username} has no public projects yet.`
                : `${selectedUser.username} n'a aucun projet public pour le moment.`}
            </p>
          ) : (
            <div className="space-y-2.5">
              {publicProjects.map((projet) => (
                <div
                  key={projet.id}
                  className="flex items-center justify-between gap-2 p-3 rounded-lg border border-gray-200"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{projet.title}</p>
                    {projet.updated_at && (
                      <p className="text-xs text-gray-400">
                        {new Date(projet.updated_at).toLocaleDateString(
                          isEn ? 'en-US' : 'fr-FR',
                        )}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyProject(projet.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {isEn ? 'Copy' : 'Copier'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
