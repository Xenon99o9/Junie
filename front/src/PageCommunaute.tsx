import { useState, useEffect, useCallback } from 'react';
import { Search, UserPlus, Check, X, Users, Copy, FolderOpen, Trash2 } from 'lucide-react';
import type { FriendsPayload, Projet, SoftUser, UserProfile } from './types';
import { apiFetchDeletePath, apiFetchGet, apiFetchPost } from './fetch';
import { useI18n } from './i18nContext';

interface PageCommunauteProps {
  isGuest: boolean;
  currentUser: UserProfile | null;
  onOpenAuth: () => void;
  onCopyPublicProject: (projectId: number) => Promise<void>;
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
    <div className="p-8 space-y-8">
      <div>
        <h2 className="text-3xl font-bold text-gray-900 mb-2">{t('nav.community')}</h2>
        <p className="text-sm text-gray-500">
          {isEn
            ? 'Find creators, manage your friends, and explore their public projects.'
            : 'Recherchez des créateurs, gérez vos amis et explorez leurs projets publics.'}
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
                ? 'Public projects'
                : 'Projets publics'}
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
                    onClick={() => void onCopyPublicProject(projet.id)}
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
