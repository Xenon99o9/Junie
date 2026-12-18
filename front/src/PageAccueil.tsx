import { useState } from 'react';
import { Plus, Play, LayoutTemplate, Loader2 } from 'lucide-react';
import type { Projet } from './types';
import { PROJECT_TEMPLATES, type TemplateId } from './templates';
import { useI18n } from './i18nContext';
import ProjectPreview from './ProjectPreview';

interface PageAccueilProps {
  projets: Projet[];
  isCreatingProject?: boolean;
  onCreerProjet: (title?: string, templateId?: TemplateId) => Promise<void>;
  onOuvrirProjet: (projectId: number) => void;
}

export default function PageAccueil({
  projets,
  isCreatingProject = false,
  onCreerProjet,
  onOuvrirProjet,
}: PageAccueilProps) {
  const { t, locale } = useI18n();
  const [creatingTarget, setCreatingTarget] = useState<string | null>(null);
  const recentProjects = projets.slice(0, 4);

  const handleCreate = async (targetKey: string, title?: string, templateId?: TemplateId) => {
    if (isCreatingProject || creatingTarget !== null) return;
    setCreatingTarget(targetKey);
    try {
      await onCreerProjet(title, templateId);
    } finally {
      setCreatingTarget(null);
    }
  };

  const busy = isCreatingProject || creatingTarget !== null;

  return (
    <div className="p-8 space-y-10">
      <section className="bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 rounded-2xl p-8 text-white shadow-lg">
        <h2 className="text-3xl font-bold mb-2">{t('home.heroTitle')}</h2>
        <p className="text-sm text-white/85">{t('home.heroSubtitle')}</p>
        <button
          disabled={busy}
          onClick={() => void handleCreate('blank', undefined, 'blank')}
          className="flex items-center bg-white text-indigo-600 px-6 py-3 rounded-xl font-semibold mt-6 hover:bg-indigo-50 transition-colors disabled:opacity-60"
        >
          {creatingTarget === 'blank' ? (
            <Loader2 className="w-5 h-5 mr-2 animate-spin" />
          ) : (
            <Plus className="w-5 h-5 mr-2" />
          )}
          {t('home.newBlank')}
        </button>
      </section>

      <section>
        <div className="flex items-center gap-2 mb-4">
          <LayoutTemplate className="w-5 h-5 text-indigo-600" />
          <h3 className="text-lg font-semibold text-gray-800">{t('home.templates')}</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {PROJECT_TEMPLATES.map((tpl) => {
            const name = locale === 'en' ? tpl.nameEn : tpl.name;
            const desc = locale === 'en' ? tpl.descriptionEn : tpl.description;
            const defaultTitle = locale === 'en' ? tpl.defaultTitleEn : tpl.defaultTitle;
            return (
              <button
                key={tpl.id}
                type="button"
                disabled={busy}
                onClick={() => void handleCreate(tpl.id, defaultTitle, tpl.id)}
                className="group text-left bg-white rounded-xl border border-gray-200 overflow-hidden hover:shadow-lg transition-all flex flex-col disabled:opacity-60"
              >
                <div
                  className={`h-24 bg-gradient-to-br ${tpl.accentClass} p-4 flex items-end justify-between text-white`}
                >
                  <span className="font-bold text-base">{name}</span>
                  {creatingTarget === tpl.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Plus className="w-4 h-4 opacity-80 group-hover:scale-125 transition-transform" />
                  )}
                </div>
                <div className="p-4 text-xs text-gray-600 flex-1">{desc}</div>
              </button>
            );
          })}
        </div>
      </section>

      {recentProjects.length > 0 && (
        <section>
          <h3 className="text-lg font-semibold text-gray-800 mb-4">{t('home.recent')}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {recentProjects.map((projet) => (
              <button
                key={projet.id}
                onClick={() => onOuvrirProjet(projet.id)}
                className="group text-left bg-white rounded-xl border border-gray-200 overflow-hidden hover:shadow-md hover:border-indigo-200 transition-all flex flex-col"
              >
                <div className="h-28 w-full border-b border-gray-100 overflow-hidden">
                  <ProjectPreview project={projet} className="w-full h-full" />
                </div>
                <div className="p-3.5 flex items-center justify-between gap-2 w-full">
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-gray-900 truncate">{projet.title}</p>
                    {projet.description ? (
                      <p className="text-xs text-gray-500 truncate mt-0.5">{projet.description}</p>
                    ) : projet.updated_at ? (
                      <p className="text-xs text-gray-400 mt-0.5">
                        {new Date(projet.updated_at).toLocaleDateString(
                          locale === 'fr' ? 'fr-FR' : 'en-US',
                        )}
                      </p>
                    ) : null}
                  </div>
                  <Play className="w-4 h-4 text-indigo-600 shrink-0 ml-2 group-hover:translate-x-0.5 transition-transform" />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
