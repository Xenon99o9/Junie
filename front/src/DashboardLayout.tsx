import { useState } from 'react';
import { Home, Folder, LogOut } from 'lucide-react';
import PageAccueil from './PageAccueil';
import PageMesProjets from './PageMesProjets';
import type { Projet } from './types';

interface DashboardLayoutProps {
  projets: Projet[];
  error: string | null;
  onOuvrirProjet: (projectId: number) => void;
  onCreerProjet: (title?: string) => Promise<void>;
  onRenommerProjet: (projectId: number, title: string) => Promise<void>;
  onSupprimerProjet: (projectId: number) => Promise<void>;
  onLogout: () => void;
}

type ActivePage = 'accueil' | 'projets';

const NAV_ITEMS: { id: ActivePage; label: string; icon: typeof Home }[] = [
  { id: 'accueil', label: 'Accueil', icon: Home },
  { id: 'projets', label: 'Mes projets', icon: Folder },
];

export default function DashboardLayout({
  projets,
  error,
  onOuvrirProjet,
  onCreerProjet,
  onRenommerProjet,
  onSupprimerProjet,
  onLogout,
}: DashboardLayoutProps) {
  const [pageActive, setPageActive] = useState<ActivePage>('accueil');

  return (
    <div className="flex h-screen bg-gray-50 text-gray-800">
      <aside className="w-64 bg-white border-r border-gray-200 flex flex-col">
        <div className="p-6">
          <h1 className="text-2xl font-bold text-indigo-600">Junie</h1>
        </div>

        <nav className="flex-1 px-4 space-y-2">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setPageActive(id)}
              className={`flex items-center w-full px-3 py-2 rounded-lg ${
                pageActive === id
                  ? 'bg-indigo-50 text-indigo-700'
                  : 'hover:bg-gray-100 text-gray-700'
              }`}
            >
              <Icon className="w-5 h-5 mr-3" /> {label}
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-gray-200">
          <button
            onClick={onLogout}
            className="flex items-center w-full px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 rounded-lg transition-colors"
          >
            <LogOut className="w-5 h-5 mr-3" /> Déconnexion
          </button>
        </div>
      </aside>

      <main className="flex-1 flex flex-col overflow-hidden">
        <header className="h-16 flex items-center justify-between px-8 bg-white border-b border-gray-200 shrink-0">
          <span className="font-medium text-gray-600">
            {pageActive === 'accueil' ? 'Tableau de bord' : 'Gestion des projets'}
          </span>
        </header>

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
          ) : (
            <PageMesProjets
              projets={projets}
              onOuvrirProjet={onOuvrirProjet}
              onCreerProjet={onCreerProjet}
              onRenommerProjet={onRenommerProjet}
              onSupprimerProjet={onSupprimerProjet}
            />
          )}
        </div>
      </main>
    </div>
  );
}
