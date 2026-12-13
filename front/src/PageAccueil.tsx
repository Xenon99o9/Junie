import { Plus, Play } from 'lucide-react';
import type { Projet } from './types';

interface PageAccueilProps {
  projets: Projet[];
  onCreerProjet: (title?: string) => Promise<void>;
  onOuvrirProjet: (projectId: number) => void;
}

export default function PageAccueil({
  projets,
  onCreerProjet,
  onOuvrirProjet,
}: PageAccueilProps) {
  const recentProjects = projets.slice(0, 4);

  return (
    <div className="p-8">
      <section className="bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 rounded-2xl p-8 mb-10 text-white shadow-lg">
        <h2 className="text-3xl font-bold mb-2">Que voulez-vous créer aujourd'hui ?</h2>
        <button
          onClick={() => void onCreerProjet()}
          className="flex items-center bg-white text-indigo-600 px-6 py-3 rounded-xl font-semibold mt-6 hover:bg-indigo-50 transition-colors"
        >
          <Plus className="w-5 h-5 mr-2" />
          Nouveau projet personnalisé
        </button>
      </section>

      {recentProjects.length > 0 && (
        <section>
          <h3 className="text-lg font-semibold text-gray-800 mb-4">Projets récents</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {recentProjects.map((projet) => (
              <button
                key={projet.id}
                onClick={() => onOuvrirProjet(projet.id)}
                className="text-left bg-white rounded-xl border border-gray-200 p-4 hover:shadow-md transition-all flex items-center justify-between"
              >
                <div className="min-w-0">
                  <p className="font-medium text-gray-900 truncate">{projet.title}</p>
                  {projet.updated_at && (
                    <p className="text-xs text-gray-500 mt-1">
                      {new Date(projet.updated_at).toLocaleDateString('fr-FR')}
                    </p>
                  )}
                </div>
                <Play className="w-4 h-4 text-indigo-600 shrink-0 ml-2" />
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
