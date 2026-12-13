import { useState } from 'react';
import { Home, Folder, Users, Info, LogOut, LogIn } from 'lucide-react';
import PageAccueil from './PageAccueil';
import PageMesProjets from './PageMesProjets';
import PageCommunaute from './PageCommunaute';
import PageAPropos from './PageAPropos';
import AccountModal from './AccountModal';
import type { Projet, UserProfile } from './types';
import type { TemplateId } from './templates';
import { getTabPath, type DashboardTab } from './router';
import { LanguageToggle } from './i18n';
import { useI18n } from './i18nContext';

interface DashboardLayoutProps {
  activeTab: DashboardTab;
  onChangeTab: (tab: DashboardTab) => void;
  isGuest: boolean;
  user: UserProfile | null;
  projets: Projet[];
  error: string | null;
  onOuvrirProjet: (projectId: number) => void;
  onCreerProjet: (title?: string, templateId?: TemplateId) => Promise<void>;
  onRenommerProjet: (projectId: number, title: string) => Promise<void>;
  onTogglePublic: (projectId: number, nextPublic: boolean) => Promise<void>;
  onCopyPublicProject: (projectId: number) => Promise<void>;
  onSupprimerProjet: (projectId: number) => Promise<void>;
  onUpdateProfile: (data: { username: string; email: string }) => Promise<void>;
  onChangePassword: (oldPassword: string, newPassword: string) => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onOpenAuth: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: { id: DashboardTab; labelKey: string; icon: typeof Home }[] = [
  { id: 'accueil', labelKey: 'nav.home', icon: Home },
  { id: 'projets', labelKey: 'nav.projects', icon: Folder },
  { id: 'communaute', labelKey: 'nav.community', icon: Users },
  { id: 'apropos', labelKey: 'nav.about', icon: Info },
];

function getInitials(username: string): string {
  const cleaned = username.trim();
  if (!cleaned) return '?';
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export default function DashboardLayout({
  activeTab: pageActive,
  onChangeTab,
  isGuest,
  user,
  projets,
  error,
  onOuvrirProjet,
  onCreerProjet,
  onRenommerProjet,
  onTogglePublic,
  onCopyPublicProject,
  onSupprimerProjet,
  onUpdateProfile,
  onChangePassword,
  onDeleteAccount,
  onOpenAuth,
  onLogout,
}: DashboardLayoutProps) {
  const { t, locale } = useI18n();
  const [accountOpen, setAccountOpen] = useState(false);

  return (
    <div className="flex h-screen bg-gray-50 text-gray-800">
      <aside className="w-64 bg-white border-r border-gray-200 flex flex-col">
        <div className="p-6">
          <h1 className="text-2xl font-bold text-indigo-600">Junie</h1>
        </div>

        <nav className="flex-1 px-4 space-y-2">
          {NAV_ITEMS.map(({ id, labelKey, icon: Icon }) => (
            <a
              key={id}
              href={getTabPath(id, locale)}
              onClick={(e) => {
                e.preventDefault();
                onChangeTab(id);
              }}
              className={`flex items-center w-full px-3 py-2 rounded-lg ${
                pageActive === id
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'hover:bg-gray-100 text-gray-700'
              }`}
            >
              <Icon className="w-5 h-5 mr-3" /> {t(labelKey)}
            </a>
          ))}
        </nav>

        <div className="p-4 border-t border-gray-200">
          {isGuest ? (
            <button
              onClick={onOpenAuth}
              className="flex items-center w-full px-3 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
            >
              <LogIn className="w-5 h-5 mr-3" /> {t('nav.login')}
            </button>
          ) : (
            <button
              onClick={onLogout}
              className="flex items-center w-full px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 rounded-lg transition-colors"
            >
              <LogOut className="w-5 h-5 mr-3" /> {t('nav.logout')}
            </button>
          )}
        </div>
      </aside>

      <main className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 flex items-center justify-between px-8 bg-white border-b border-gray-200 shrink-0">
          <span className="font-medium text-gray-600">
            {pageActive === 'accueil'
              ? t('header.dashboard')
              : pageActive === 'projets'
                ? t('header.projects')
                : pageActive === 'communaute'
                  ? t('header.community')
                  : t('header.about')}
          </span>

          <div className="flex items-center gap-3">
            <LanguageToggle />
            {isGuest ? (
              <button
                type="button"
                onClick={onOpenAuth}
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition-colors shadow-sm"
              >
                {t('nav.loginOrSignup')}
              </button>
            ) : (
              user && (
                <button
                  type="button"
                  onClick={() => setAccountOpen(true)}
                  title="Account"
                  className="flex items-center gap-3 rounded-full pl-1.5 pr-3 py-1 hover:bg-gray-100 transition-colors"
                >
                  <span className="w-9 h-9 rounded-full bg-indigo-600 text-white font-semibold text-sm flex items-center justify-center shadow-sm">
                    {getInitials(user.username)}
                  </span>
                  <span className="text-sm font-medium text-gray-700 hidden sm:inline">
                    {user.username}
                  </span>
                </button>
              )
            )}
          </div>
        </header>

        {isGuest && (
          <div className="bg-amber-50 border-b border-amber-200 px-8 py-2.5 flex items-center justify-between text-sm text-amber-900">
            <span>{t('guest.banner')}</span>
            <button
              type="button"
              onClick={onOpenAuth}
              className="font-semibold text-indigo-700 hover:underline shrink-0 ml-4"
            >
              {t('guest.loginToSave')}
            </button>
          </div>
        )}

        {error && (
          <div role="alert" className="mx-8 mt-4 rounded-lg bg-red-100 px-4 py-2 text-sm text-red-800">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto">
          {pageActive === 'accueil' ? (
            <PageAccueil
              projets={projets}
              onCreerProjet={onCreerProjet}
              onOuvrirProjet={onOuvrirProjet}
            />
          ) : pageActive === 'projets' ? (
            <PageMesProjets
              projets={projets}
              onOuvrirProjet={onOuvrirProjet}
              onCreerProjet={onCreerProjet}
              onRenommerProjet={onRenommerProjet}
              onTogglePublic={onTogglePublic}
              onSupprimerProjet={onSupprimerProjet}
            />
          ) : pageActive === 'communaute' ? (
            <PageCommunaute
              isGuest={isGuest}
              currentUser={user}
              onOpenAuth={onOpenAuth}
              onCopyPublicProject={onCopyPublicProject}
            />
          ) : (
            <PageAPropos
              isGuest={isGuest}
              onCreerProjet={onCreerProjet}
              onOpenAuth={onOpenAuth}
            />
          )}
        </div>
      </main>

      {accountOpen && user && (
        <AccountModal
          user={user}
          onClose={() => setAccountOpen(false)}
          onUpdateProfile={onUpdateProfile}
          onChangePassword={onChangePassword}
          onDeleteAccount={onDeleteAccount}
        />
      )}
    </div>
  );
}
