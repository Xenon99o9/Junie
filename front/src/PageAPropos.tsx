import {
  Compass,
  Palette,
  GitBranch,
  Users,
  Sparkles,
  Download,
  Keyboard,
  Plus,
  LayoutTemplate,
  LogIn,
} from 'lucide-react';
import type { TemplateId } from './templates';
import { useI18n, type TranslationKey } from './i18nContext';

interface PageAProposProps {
  isGuest: boolean;
  onCreerProjet: (title?: string, templateId?: TemplateId) => Promise<void>;
  onOpenAuth: () => void;
}

const FEATURES: { icon: typeof Compass; titleKey: TranslationKey; descKey: TranslationKey }[] = [
  { icon: Compass, titleKey: 'about.feature1Title', descKey: 'about.feature1Desc' },
  { icon: Palette, titleKey: 'about.feature2Title', descKey: 'about.feature2Desc' },
  { icon: GitBranch, titleKey: 'about.feature3Title', descKey: 'about.feature3Desc' },
  { icon: Users, titleKey: 'about.feature4Title', descKey: 'about.feature4Desc' },
  { icon: Sparkles, titleKey: 'about.feature5Title', descKey: 'about.feature5Desc' },
  { icon: Download, titleKey: 'about.feature6Title', descKey: 'about.feature6Desc' },
];

const STEPS: { step: string; titleKey: TranslationKey; descKey: TranslationKey }[] = [
  { step: '1', titleKey: 'about.step1Title', descKey: 'about.step1Desc' },
  { step: '2', titleKey: 'about.step2Title', descKey: 'about.step2Desc' },
  { step: '3', titleKey: 'about.step3Title', descKey: 'about.step3Desc' },
];

const SHORTCUTS: { key: string; labelKey: TranslationKey }[] = [
  { key: 'N', labelKey: 'about.shortcutNew' },
  { key: 'C / V', labelKey: 'about.shortcutModes' },
  { key: 'G', labelKey: 'about.shortcutGrid' },
  { key: 'P', labelKey: 'about.shortcutStyle' },
  { key: 'Ctrl+F', labelKey: 'about.shortcutSearch' },
  { key: 'Ctrl+D', labelKey: 'about.shortcutDuplicate' },
  { key: 'Ctrl+Z / Y', labelKey: 'about.shortcutUndoRedo' },
  { key: '?', labelKey: 'about.shortcutAll' },
];

export default function PageAPropos({
  isGuest,
  onCreerProjet,
  onOpenAuth,
}: PageAProposProps) {
  const { t } = useI18n();

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-10">
      {/* Hero */}
      <section className="bg-gradient-to-r from-indigo-600 via-purple-600 to-indigo-500 rounded-2xl p-8 md:p-10 text-white shadow-lg">
        <span className="inline-block px-3 py-1 rounded-full bg-white/15 text-xs font-semibold tracking-wide uppercase mb-4">
          {t('about.badge')}
        </span>
        <h2 className="text-3xl md:text-4xl font-bold tracking-tight max-w-2xl">
          {t('about.heroTitle')}
        </h2>
        <p className="mt-3 text-sm md:text-base text-white/90 max-w-2xl leading-relaxed">
          {t('about.heroBody')}
        </p>

        <div className="mt-7 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void onCreerProjet(undefined, 'blank')}
            className="flex items-center gap-2 bg-white text-indigo-700 px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-indigo-50 transition-colors shadow-sm"
          >
            <Plus className="w-4 h-4" />
            {t('about.ctaBlank')}
          </button>
          <button
            type="button"
            onClick={() => void onCreerProjet(t('template.mindmap.defaultTitle'), 'mindmap')}
            className="flex items-center gap-2 bg-white/15 text-white border border-white/30 px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-white/25 transition-colors"
          >
            <LayoutTemplate className="w-4 h-4" />
            {t('about.ctaMindmap')}
          </button>
          {isGuest && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="flex items-center gap-2 bg-slate-900/30 text-white border border-white/20 px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-slate-900/45 transition-colors"
            >
              <LogIn className="w-4 h-4" />
              {t('about.ctaAccount')}
            </button>
          )}
        </div>
      </section>

      {/* Fonctionnalités clés */}
      <section className="space-y-4">
        <div>
          <h3 className="text-xl font-bold text-gray-900">{t('about.featuresTitle')}</h3>
          <p className="text-sm text-gray-500 mt-1">{t('about.featuresSubtitle')}</p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map(({ icon: Icon, titleKey, descKey }) => (
            <div
              key={titleKey}
              className="bg-white rounded-xl border border-gray-200 p-5 hover:shadow-md transition-shadow space-y-2.5"
            >
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
              <h4 className="font-semibold text-gray-900">{t(titleKey)}</h4>
              <p className="text-sm text-gray-600 leading-relaxed">{t(descKey)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Bien démarrer en 3 étapes */}
      <section className="bg-white rounded-2xl border border-gray-200 p-6 md:p-8 space-y-6">
        <h3 className="text-xl font-bold text-gray-900">{t('about.stepsTitle')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {STEPS.map(({ step, titleKey, descKey }) => (
            <div key={step} className="space-y-2">
              <div className="w-8 h-8 rounded-full bg-indigo-600 text-white text-sm font-bold flex items-center justify-center">
                {step}
              </div>
              <h4 className="font-semibold text-gray-900">{t(titleKey)}</h4>
              <p className="text-sm text-gray-600 leading-relaxed">{t(descKey)}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Raccourcis essentiels */}
      <section className="bg-white rounded-2xl border border-gray-200 p-6 md:p-8 space-y-4">
        <div className="flex items-center gap-2">
          <Keyboard className="w-5 h-5 text-indigo-600" />
          <h3 className="text-xl font-bold text-gray-900">{t('about.shortcutsTitle')}</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {SHORTCUTS.map(({ key, labelKey }) => (
            <div
              key={key}
              className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-xs"
            >
              <span className="text-gray-700 font-medium">{t(labelKey)}</span>
              <kbd className="px-2 py-0.5 rounded bg-white border border-gray-300 font-mono text-[11px] text-gray-800 shadow-2xs shrink-0">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </section>

      {/* Pied de page technique */}
      <footer className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-t border-gray-200 pt-6 text-xs text-gray-500">
        <div>{t('about.footerStack')}</div>
        <a
          href="https://github.com/Xenon99o9/Junie"
          target="_blank"
          rel="noreferrer"
          className="text-indigo-600 font-semibold hover:underline shrink-0"
        >
          {t('about.githubLink')}
        </a>
      </footer>
    </div>
  );
}
