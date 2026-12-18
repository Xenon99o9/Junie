import { useEffect, useState, type FormEvent } from 'react';
import {
  X,
  Globe,
  Lock,
  Users,
  UserPlus,
  Trash2,
  Share2,
  Link as LinkIcon,
  Check,
  Search,
  Palette,
  RefreshCw,
  ShieldOff,
  ShieldCheck,
  AlertTriangle,
  Loader2,
} from 'lucide-react';
import type {
  BackgroundPattern,
  CollaboratorRole,
  CollaboratorRoleInput,
  Projet,
  SoftUser,
  UserProfile,
} from './types';
import { COLOR_SWATCHES, DEFAULT_THEME, PROJECT_THEMES } from './stickers';
import { apiFetchGet, rotateCollabToken, rotateShareToken } from './fetch';
import { useI18n } from './i18nContext';
import ProjectPreview from './ProjectPreview';

export interface ProjectDetailsPatch {
  title?: string;
  description?: string;
  public?: boolean;
  theme?: string;
  background_color?: string;
  background_pattern?: BackgroundPattern;
  collaborator_ids?: number[];
  collaborator_roles?: CollaboratorRoleInput[];
  share_enabled?: boolean;
  collab_enabled?: boolean;
}

interface ProjectSettingsModalProps {
  project: Projet;
  currentUser: UserProfile | null;
  isGuest: boolean;
  onClose: () => void;
  onSave: (projectId: number, patch: ProjectDetailsPatch) => Promise<void>;
  onProjectUpdated?: (updated: Projet) => void;
}

type LinkConfirmAction =
  | { kind: 'share'; action: 'rotate' | 'revoke' }
  | { kind: 'collab'; action: 'rotate' | 'revoke' };

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return cleaned.slice(0, 2).toUpperCase();
}

export default function ProjectSettingsModal({
  project,
  currentUser,
  isGuest,
  onClose,
  onSave,
  onProjectUpdated,
}: ProjectSettingsModalProps) {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const isOwner = !isGuest && (!project.owner || project.owner === currentUser?.id);

  const [title, setTitle] = useState(project.title);
  const [description, setDescription] = useState(project.description || '');
  const [isPublic, setIsPublic] = useState(Boolean(project.public));
  const [theme, setTheme] = useState(project.theme || DEFAULT_THEME);
  const [bgPattern, setBgPattern] = useState<BackgroundPattern>(
    project.background_pattern || 'dots',
  );
  const [bgColor, setBgColor] = useState(project.background_color || '');
  const [collaborators, setCollaborators] = useState<SoftUser[]>(() =>
    (project.collaborators ?? []).map((c) => ({
      ...c,
      role: c.role ?? 'editor',
    })),
  );

  // Share & Collab link state
  const [shareToken, setShareToken] = useState(project.share_token ?? '');
  const [collabToken, setCollabToken] = useState(project.collab_token ?? '');
  const [shareEnabled, setShareEnabled] = useState(project.share_enabled !== false);
  const [collabEnabled, setCollabEnabled] = useState(project.collab_enabled !== false);
  const [confirmLinkAction, setConfirmLinkAction] = useState<LinkConfirmAction | null>(null);
  const [linkActionBusy, setLinkActionBusy] = useState<'share' | 'collab' | null>(null);
  const [linkFeedback, setLinkFeedback] = useState<string | null>(null);
  const [linkError, setLinkError] = useState<string | null>(null);

  const [userQuery, setUserQuery] = useState('');
  const [userResults, setUserResults] = useState<SoftUser[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);

  const [saving, setSaving] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'share' | 'collab' | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (confirmLinkAction) {
          setConfirmLinkAction(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, confirmLinkAction]);

  const previewProject: Projet = {
    ...project,
    title: title || project.title,
    description,
    public: isPublic,
    theme,
    background_pattern: bgPattern,
    background_color: bgColor,
    collaborators,
    share_token: shareToken || project.share_token,
    collab_token: collabToken || project.collab_token,
    share_enabled: shareEnabled,
    collab_enabled: collabEnabled,
  };

  const handleSearchUsers = async () => {
    if (isGuest || !userQuery.trim()) return;
    setSearchingUsers(true);
    try {
      const results: SoftUser[] = await apiFetchGet(
        `users/search/?q=${encodeURIComponent(userQuery.trim())}`,
      );
      const excludedIds = new Set<number>([
        ...(currentUser ? [currentUser.id] : []),
        ...(project.owner ? [project.owner] : []),
        ...collaborators.map((c) => c.id),
      ]);
      setUserResults(results.filter((u) => !excludedIds.has(u.id)));
    } catch {
      setUserResults([]);
    } finally {
      setSearchingUsers(false);
    }
  };

  const addCollaborator = (u: SoftUser) => {
    setCollaborators((prev) =>
      prev.some((c) => c.id === u.id) ? prev : [...prev, { ...u, role: 'editor' }],
    );
    setUserResults((prev) => prev.filter((item) => item.id !== u.id));
  };

  const updateCollaboratorRole = (id: number, role: CollaboratorRole) => {
    setCollaborators((prev) => prev.map((c) => (c.id === id ? { ...c, role } : c)));
  };

  const removeCollaborator = (id: number) => {
    setCollaborators((prev) => prev.filter((c) => c.id !== id));
  };

  const copyLink = async (kind: 'share' | 'collab') => {
    const token = kind === 'share' ? shareToken : collabToken;
    const enabled = kind === 'share' ? shareEnabled : collabEnabled;
    if (!token || !enabled) return;
    const path =
      kind === 'share'
        ? locale === 'en'
          ? `/en/share/${token}`
          : `/fr/partage/${token}`
        : `/${locale}/collab/${token}`;
    const url = `${window.location.origin}${path}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedKey(kind);
      window.setTimeout(() => setCopiedKey((prev) => (prev === kind ? null : prev)), 2000);
    } catch {
      window.prompt(kind === 'share' ? 'Share link:' : 'Collab link:', url);
    }
  };

  const handleToggleLinkEnabled = async (kind: 'share' | 'collab', nextEnabled: boolean) => {
    setLinkError(null);
    setLinkFeedback(null);
    setLinkActionBusy(kind);
    try {
      const patch: ProjectDetailsPatch =
        kind === 'share' ? { share_enabled: nextEnabled } : { collab_enabled: nextEnabled };
      await onSave(project.id, patch);
      if (kind === 'share') {
        setShareEnabled(nextEnabled);
        onProjectUpdated?.({ ...previewProject, share_enabled: nextEnabled });
        setLinkFeedback(
          nextEnabled
            ? isEn
              ? 'Share link re-enabled.'
              : 'Lien de partage réactivé.'
            : isEn
              ? 'Share link disabled.'
              : 'Lien de partage désactivé.',
        );
      } else {
        setCollabEnabled(nextEnabled);
        onProjectUpdated?.({ ...previewProject, collab_enabled: nextEnabled });
        setLinkFeedback(
          nextEnabled
            ? isEn
              ? 'Collaboration link re-enabled.'
              : 'Lien collaboratif réactivé.'
            : isEn
              ? 'Collaboration link disabled.'
              : 'Lien collaboratif désactivé.',
        );
      }
    } catch (error) {
      setLinkError(
        error instanceof Error
          ? error.message
          : isEn
            ? 'Failed to update link status.'
            : 'Impossible de modifier le statut du lien.',
      );
    } finally {
      setLinkActionBusy(null);
    }
  };

  const handleRotateLink = async (kind: 'share' | 'collab') => {
    setLinkError(null);
    setLinkFeedback(null);
    setLinkActionBusy(kind);
    try {
      const updated =
        kind === 'share'
          ? await rotateShareToken(project.id)
          : await rotateCollabToken(project.id);
      if (updated.share_token) setShareToken(updated.share_token);
      if (updated.collab_token) setCollabToken(updated.collab_token);
      if (updated.share_enabled !== undefined) setShareEnabled(updated.share_enabled);
      if (updated.collab_enabled !== undefined) setCollabEnabled(updated.collab_enabled);
      onProjectUpdated?.(updated);
      setLinkFeedback(
        kind === 'share'
          ? isEn
            ? 'Share link regenerated. The previous link no longer works.'
            : "Lien de partage régénéré. L'ancien lien n'est plus valide."
          : isEn
            ? 'Collaboration link regenerated. Active link-only sessions were disconnected.'
            : "Lien collaboratif régénéré. Les sessions actives via l'ancien lien ont été déconnectées.",
      );
    } catch (error) {
      setLinkError(
        error instanceof Error
          ? error.message
          : isEn
            ? 'Failed to regenerate link.'
            : 'Impossible de régénérer le lien.',
      );
    } finally {
      setLinkActionBusy(null);
    }
  };

  const executeConfirmedLinkAction = async () => {
    if (!confirmLinkAction) return;
    const { kind, action } = confirmLinkAction;
    setConfirmLinkAction(null);
    if (action === 'rotate') {
      await handleRotateLink(kind);
    } else {
      await handleToggleLinkEnabled(kind, false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const patch: ProjectDetailsPatch = {
        title: title.trim(),
        description: description.trim(),
        theme,
        background_pattern: bgPattern,
        background_color: bgColor,
      };
      if (!isGuest && project.id >= 0) {
        patch.public = isPublic;
        if (isOwner) {
          patch.collaborator_roles = collaborators.map((c) => ({
            user_id: c.id,
            role: c.role ?? 'editor',
          }));
          patch.share_enabled = shareEnabled;
          patch.collab_enabled = collabEnabled;
        }
      }
      await onSave(project.id, patch);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const ownerName =
    project.owner_info?.username ||
    currentUser?.username ||
    (isEn ? 'Guest' : 'Invité');

  const roleLabel = (role?: CollaboratorRole) => {
    if (role === 'viewer') return isEn ? 'Viewer' : 'Lecteur';
    return isEn ? 'Editor' : 'Éditeur';
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="project-settings-modal-title"
        className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto border border-gray-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with live preview */}
        <div className="relative h-44 border-b border-gray-200 overflow-hidden bg-gray-50">
          <ProjectPreview project={previewProject} className="w-full h-full" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent px-6 py-3 flex items-end justify-between text-white">
            <div>
              <h2 id="project-settings-modal-title" className="text-lg font-bold leading-tight">
                {isEn ? 'Project settings' : 'Paramètres du projet'}
              </h2>
              <p className="text-xs text-white/80">
                {project.cards_count ?? project.preview_cards?.length ?? 0}{' '}
                {isEn ? 'cards' : 'cartes'} ·{' '}
                {project.wires_count ?? project.preview_wires?.length ?? 0}{' '}
                {isEn ? 'connections' : 'connexions'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('common.close')}
              className="p-1.5 rounded-full bg-black/40 hover:bg-black/60 text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-6 space-y-6">
          {/* Title & Description */}
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">
                {isEn ? 'Project title' : 'Nom du projet'}
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">
                {isEn ? 'Description' : 'Description'}
              </label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={
                  isEn
                    ? 'Add context, goals, or notes about this board...'
                    : 'Décrivez l’objectif, le contexte ou les notes de ce projet...'
                }
                className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
              />
            </div>
          </div>

          {/* Visibility */}
          {!isGuest && project.id >= 0 && (
            <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50/70 px-4 py-3">
              <div className="flex items-center gap-3">
                {isPublic ? (
                  <Globe className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <Lock className="w-5 h-5 text-gray-500 shrink-0" />
                )}
                <div>
                  <p className="text-sm font-semibold text-gray-900">
                    {isPublic
                      ? isEn
                        ? 'Public project'
                        : 'Projet public'
                      : isEn
                        ? 'Private project'
                        : 'Projet privé'}
                  </p>
                  <p className="text-xs text-gray-500">
                    {isPublic
                      ? isEn
                        ? 'Visible on your community profile and copyable by others.'
                        : 'Visible sur votre profil communauté et copiable par les autres.'
                      : isEn
                        ? 'Only you and invited collaborators can access it.'
                        : 'Accessible uniquement à vous et aux collaborateurs invités.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPublic((v) => !v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  isPublic
                    ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                    : 'bg-white border border-gray-300 text-gray-700 hover:bg-gray-100'
                }`}
              >
                {isPublic
                  ? isEn
                    ? 'Make private'
                    : 'Rendre privé'
                  : isEn
                    ? 'Make public'
                    : 'Rendre public'}
              </button>
            </div>
          )}

          {/* Appearance */}
          <div className="space-y-3 border-t border-gray-200 pt-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
              <Palette className="w-4 h-4 text-indigo-600" />
              {isEn ? 'Canvas appearance' : 'Apparence du canevas'}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  {t('toolbar.theme')}
                </label>
                <select
                  value={theme}
                  onChange={(e) => setTheme(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {PROJECT_THEMES.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">
                  {t('style.bgPattern')}
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { value: 'dots', label: t('style.patternDots') },
                      { value: 'grid', label: t('style.patternGrid') },
                      { value: 'none', label: t('style.patternNone') },
                    ] as { value: BackgroundPattern; label: string }[]
                  ).map(({ value, label }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setBgPattern(value)}
                      className={`py-2 rounded-lg text-xs font-medium border transition-colors ${
                        bgPattern === value
                          ? 'bg-indigo-600 text-white border-indigo-600'
                          : 'bg-white text-gray-700 border-gray-300 hover:bg-gray-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-gray-600">{t('style.bgColor')}</label>
                {bgColor && (
                  <button
                    type="button"
                    onClick={() => setBgColor('')}
                    className="text-xs text-indigo-600 hover:underline"
                  >
                    {t('common.reset')}
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {COLOR_SWATCHES.slice(0, 10).map((swatch) => (
                  <button
                    key={swatch}
                    type="button"
                    onClick={() => setBgColor(swatch)}
                    style={{ backgroundColor: swatch }}
                    className={`w-6 h-6 rounded-md border ${
                      bgColor.toLowerCase() === swatch.toLowerCase()
                        ? 'ring-2 ring-indigo-600 ring-offset-1 border-indigo-600'
                        : 'border-gray-300'
                    }`}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* People involved */}
          <div className="space-y-3 border-t border-gray-200 pt-5">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
              <Users className="w-4 h-4 text-indigo-600" />
              {isEn ? 'People involved' : 'Personnes concernées'} ({1 + collaborators.length})
            </div>

            <div className="space-y-2">
              {/* Owner */}
              <div className="flex items-center justify-between rounded-lg bg-gray-50 border border-gray-200 px-3 py-2">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-indigo-600 text-white text-xs font-semibold flex items-center justify-center">
                    {getInitials(ownerName)}
                  </span>
                  <span className="text-sm font-medium text-gray-900">{ownerName}</span>
                </div>
                <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                  {isEn ? 'Owner' : 'Propriétaire'}
                </span>
              </div>

              {/* Collaborators */}
              {collaborators.map((collab) => (
                <div
                  key={collab.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-white border border-gray-200 px-3 py-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-7 h-7 rounded-full bg-purple-600 text-white text-xs font-semibold flex items-center justify-center shrink-0">
                      {getInitials(collab.username)}
                    </span>
                    <span className="text-sm font-medium text-gray-800 truncate">
                      {collab.username}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {isOwner ? (
                      <select
                        value={collab.role ?? 'editor'}
                        onChange={(e) =>
                          updateCollaboratorRole(collab.id, e.target.value as CollaboratorRole)
                        }
                        aria-label={
                          isEn
                            ? `Role for ${collab.username}`
                            : `Rôle de ${collab.username}`
                        }
                        className="text-xs font-medium px-2.5 py-1 rounded-lg border border-gray-300 bg-gray-50 text-gray-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                      >
                        <option value="editor">{isEn ? 'Editor' : 'Éditeur'}</option>
                        <option value="viewer">{isEn ? 'Viewer' : 'Lecteur'}</option>
                      </select>
                    ) : (
                      <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-gray-100 text-gray-600">
                        {roleLabel(collab.role)}
                      </span>
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => removeCollaborator(collab.id)}
                        aria-label={isEn ? 'Remove collaborator' : 'Retirer'}
                        className="p-1 text-gray-400 hover:text-red-600 rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Add collaborator by username */}
            {isOwner && project.id >= 0 && (
              <div className="space-y-2 pt-1">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userQuery}
                      onChange={(e) => setUserQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSearchUsers();
                        }
                      }}
                      placeholder={
                        isEn
                          ? 'Add a collaborator by username...'
                          : 'Ajouter un collaborateur par pseudo...'
                      }
                      className="w-full pl-9 pr-3 py-1.5 text-sm border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSearchUsers()}
                    disabled={searchingUsers}
                    className="px-3 py-1.5 text-xs font-semibold bg-gray-900 text-white rounded-lg hover:bg-gray-800"
                  >
                    {isEn ? 'Find' : 'Chercher'}
                  </button>
                </div>

                {userResults.length > 0 && (
                  <div className="rounded-lg border border-gray-200 divide-y divide-gray-100 max-h-36 overflow-y-auto">
                    {userResults.map((u) => (
                      <div
                        key={u.id}
                        className="flex items-center justify-between px-3 py-2 text-sm hover:bg-gray-50"
                      >
                        <span className="font-medium text-gray-800">{u.username}</span>
                        <button
                          type="button"
                          onClick={() => addCollaborator(u)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-indigo-600 hover:bg-indigo-50 rounded-md"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          {isEn ? 'Add' : 'Ajouter'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Share & Collaboration links with rotation & revocation */}
            {(shareToken || collabToken) && (
              <div className="space-y-3 pt-3 border-t border-gray-100">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                  <LinkIcon className="w-3.5 h-3.5 text-indigo-600" />
                  {isEn ? 'Access links' : "Liens d'accès"}
                </div>

                {linkFeedback && (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 py-2 text-xs">
                    {linkFeedback}
                  </div>
                )}
                {linkError && (
                  <div
                    role="alert"
                    className="rounded-lg bg-red-50 border border-red-200 text-red-700 px-3 py-2 text-xs"
                  >
                    {linkError}
                  </div>
                )}

                <div className="space-y-2.5">
                  {/* Read-only Share Link */}
                  {shareToken && (
                    <div
                      className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                        shareEnabled
                          ? 'bg-white border-gray-200'
                          : 'bg-gray-50 border-gray-200/80 opacity-85'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <Share2
                            className={`w-4 h-4 shrink-0 ${
                              shareEnabled ? 'text-gray-600' : 'text-gray-400'
                            }`}
                          />
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold ${
                                shareEnabled ? 'text-gray-900' : 'text-gray-500 line-through'
                              }`}
                            >
                              {isEn ? 'Read-only share link' : 'Lien de partage (lecture seule)'}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                            shareEnabled
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {shareEnabled
                            ? isEn
                              ? 'Active'
                              : 'Actif'
                            : isEn
                              ? 'Disabled'
                              : 'Désactivé'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!shareEnabled}
                          onClick={() => void copyLink('share')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          {copiedKey === 'share' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Share2 className="w-3.5 h-3.5" />
                          )}
                          {copiedKey === 'share'
                            ? t('toolbar.shareCopied')
                            : t('toolbar.share')}
                        </button>

                        {isOwner && project.id >= 0 && (
                          <>
                            <button
                              type="button"
                              disabled={linkActionBusy === 'share'}
                              onClick={() =>
                                setConfirmLinkAction({ kind: 'share', action: 'rotate' })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                            >
                              {linkActionBusy === 'share' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                              )}
                              {isEn ? 'Regenerate link' : 'Régénérer le lien'}
                            </button>

                            {shareEnabled ? (
                              <button
                                type="button"
                                disabled={linkActionBusy === 'share'}
                                onClick={() =>
                                  setConfirmLinkAction({ kind: 'share', action: 'revoke' })
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50"
                              >
                                <ShieldOff className="w-3.5 h-3.5" />
                                {isEn ? 'Disable link' : 'Désactiver le lien'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={linkActionBusy === 'share'}
                                onClick={() => void handleToggleLinkEnabled('share', true)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                {isEn ? 'Enable link' : 'Activer le lien'}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Collaboration Link */}
                  {collabToken && (
                    <div
                      className={`rounded-xl border p-3.5 space-y-2.5 transition-colors ${
                        collabEnabled
                          ? 'bg-indigo-50/40 border-indigo-200/80'
                          : 'bg-gray-50 border-gray-200/80 opacity-85'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <LinkIcon
                            className={`w-4 h-4 shrink-0 ${
                              collabEnabled ? 'text-indigo-600' : 'text-gray-400'
                            }`}
                          />
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold ${
                                collabEnabled ? 'text-gray-900' : 'text-gray-500 line-through'
                              }`}
                            >
                              {isEn ? 'Collaboration link (live edit)' : 'Lien collaboratif (édition temps réel)'}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold shrink-0 ${
                            collabEnabled
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-red-50 text-red-700 border border-red-200'
                          }`}
                        >
                          {collabEnabled
                            ? isEn
                              ? 'Active'
                              : 'Actif'
                            : isEn
                              ? 'Disabled'
                              : 'Désactivé'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!collabEnabled}
                          onClick={() => void copyLink('collab')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          {copiedKey === 'collab' ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <LinkIcon className="w-3.5 h-3.5" />
                          )}
                          {copiedKey === 'collab'
                            ? t('toolbar.collabCopied')
                            : t('toolbar.collab')}
                        </button>

                        {isOwner && project.id >= 0 && (
                          <>
                            <button
                              type="button"
                              disabled={linkActionBusy === 'collab'}
                              onClick={() =>
                                setConfirmLinkAction({ kind: 'collab', action: 'rotate' })
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50 disabled:opacity-50"
                            >
                              {linkActionBusy === 'collab' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <RefreshCw className="w-3.5 h-3.5" />
                              )}
                              {isEn ? 'Regenerate link' : 'Régénérer le lien'}
                            </button>

                            {collabEnabled ? (
                              <button
                                type="button"
                                disabled={linkActionBusy === 'collab'}
                                onClick={() =>
                                  setConfirmLinkAction({ kind: 'collab', action: 'revoke' })
                                }
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 disabled:opacity-50"
                              >
                                <ShieldOff className="w-3.5 h-3.5" />
                                {isEn ? 'Disable link' : 'Désactiver le lien'}
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={linkActionBusy === 'collab'}
                                onClick={() => void handleToggleLinkEnabled('collab', true)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                              >
                                <ShieldCheck className="w-3.5 h-3.5" />
                                {isEn ? 'Enable link' : 'Activer le lien'}
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Footer actions */}
          <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg"
            >
              {t('common.cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-sm font-semibold bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50"
            >
              {t('common.save')}
            </button>
          </div>
        </form>
      </div>

      {/* Confirmation dialog for rotating or disabling a link */}
      {confirmLinkAction && (
        <div
          className="fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4"
          onClick={(e) => {
            e.stopPropagation();
            setConfirmLinkAction(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-link-action-title"
            className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4 border border-gray-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <span className="p-2 rounded-full bg-amber-50 text-amber-600 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </span>
              <div className="space-y-1">
                <h3 id="confirm-link-action-title" className="text-base font-bold text-gray-900">
                  {confirmLinkAction.action === 'rotate'
                    ? confirmLinkAction.kind === 'share'
                      ? isEn
                        ? 'Regenerate share link?'
                        : 'Régénérer le lien de partage ?'
                      : isEn
                        ? 'Regenerate collaboration link?'
                        : 'Régénérer le lien collaboratif ?'
                    : confirmLinkAction.kind === 'share'
                      ? isEn
                        ? 'Disable share link?'
                        : 'Désactiver le lien de partage ?'
                      : isEn
                        ? 'Disable collaboration link?'
                        : 'Désactiver le lien collaboratif ?'}
                </h3>
                <p className="text-sm text-gray-600">
                  {confirmLinkAction.action === 'rotate'
                    ? confirmLinkAction.kind === 'share'
                      ? isEn
                        ? 'Anyone using the previous share link will no longer be able to view this project.'
                        : "Toute personne utilisant l'ancien lien de partage ne pourra plus consulter ce projet."
                      : isEn
                        ? 'The current collaboration link will stop working and active link-only sessions will be disconnected immediately.'
                        : "Le lien collaboratif actuel cessera de fonctionner et les sessions actives via ce lien seront immédiatement déconnectées."
                    : confirmLinkAction.kind === 'share'
                      ? isEn
                        ? 'This link will immediately stop granting read-only access until you re-enable it.'
                        : "Ce lien n'autorisera plus l'accès en lecture seule tant que vous ne le réactiverez pas."
                      : isEn
                        ? 'This link will immediately stop granting collaborative access and disconnect active link-only sessions.'
                        : "Ce lien n'autorisera plus l'accès collaboratif et déconnectera immédiatement les sessions actives via ce lien."}
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmLinkAction(null)}
                className="px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-lg"
              >
                {t('common.cancel')}
              </button>
              <button
                type="button"
                onClick={() => void executeConfirmedLinkAction()}
                className={`px-4 py-2 text-sm font-semibold text-white rounded-lg ${
                  confirmLinkAction.action === 'revoke'
                    ? 'bg-red-600 hover:bg-red-700'
                    : 'bg-indigo-600 hover:bg-indigo-700'
                }`}
              >
                {confirmLinkAction.action === 'rotate'
                  ? isEn
                    ? 'Regenerate'
                    : 'Régénérer'
                  : isEn
                    ? 'Disable link'
                    : 'Désactiver'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
