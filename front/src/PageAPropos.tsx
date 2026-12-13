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
import { useI18n, type Locale } from './i18nContext';

interface PageAProposProps {
  isGuest: boolean;
  onCreerProjet: (title?: string, templateId?: TemplateId) => Promise<void>;
  onOpenAuth: () => void;
}

const FEATURES_BY_LOCALE: Record<
  Locale,
  { icon: typeof Compass; title: string; description: string }[]
> = {
  fr: [
    {
      icon: Compass,
      title: 'Canevas infini & navigation fluide',
      description:
        'Déplacez-vous sans limite, zoomez au curseur, utilisez la minimap interactive, le Fit-to-view (F) et la grille magnétique 20px.',
    },
    {
      icon: Palette,
      title: 'Cartes multi-types & personnalisation',
      description:
        'Combinez texte, images (upload ou URL) et 20 stickers SVG. Personnalisez thèmes, couleurs, polices, ombres, arrondis et transparence.',
    },
    {
      icon: GitBranch,
      title: 'Diagrammes, flèches et labels',
      description:
        'Reliez vos cartes par des fils courbés, droits ou pointillés avec flèches directionnelles et étiquettes centrées.',
    },
    {
      icon: Users,
      title: 'Collaboration temps réel & partage',
      description:
        'Invitez qui vous voulez par lien collaboratif avec curseurs en direct, ou partagez un board consultable et clonable sans compte.',
    },
    {
      icon: Sparkles,
      title: 'Accès libre sans compte',
      description:
        'Explorez et créez immédiatement en mode invité. Si vous créez un compte ensuite, votre canevas peut être importé en un clic.',
    },
    {
      icon: Download,
      title: 'Productivité & export',
      description:
        'Multi-sélection au lasso, duplication (Ctrl+D), recherche (Ctrl+F), Undo/Redo sur 30 niveaux et export PNG, SVG ou JSON.',
    },
  ],
  en: [
    {
      icon: Compass,
      title: 'Infinite canvas & smooth navigation',
      description:
        'Pan without limits, zoom around the cursor, use the interactive minimap, Fit-to-view (F), and 20px magnetic grid snapping.',
    },
    {
      icon: Palette,
      title: 'Multi-type cards & deep customization',
      description:
        'Mix text, images (upload or URL), and 20 SVG stickers. Customize themes, colors, fonts, shadows, rounded corners, and opacity.',
    },
    {
      icon: GitBranch,
      title: 'Diagrams, arrows & labels',
      description:
        'Connect cards with curved, straight, or dashed wires featuring directional arrows and centered labels.',
    },
    {
      icon: Users,
      title: 'Real-time collaboration & sharing',
      description:
        'Invite anyone via a live collaborative link with real-time cursors, or share a board that can be viewed and cloned with no account.',
    },
    {
      icon: Sparkles,
      title: 'No account required',
      description:
        'Start creating right away in guest mode. When you decide to sign up, import your work into your account in one click.',
    },
    {
      icon: Download,
      title: 'Productivity & export',
      description:
        'Lasso multi-selection, duplicate (Ctrl+D), search (Ctrl+F), 30-level Undo/Redo, and export to PNG, SVG, or JSON.',
    },
  ],
};

const STEPS_BY_LOCALE: Record<
  Locale,
  { step: string; title: string; description: string }[]
> = {
  fr: [
    {
      step: '1',
      title: 'Démarrez vite',
      description:
        'Ouvrez un canevas vierge ou choisissez un modèle prêt à l’emploi (Mindmap, Kanban, Flowchart).',
    },
    {
      step: '2',
      title: 'Organisez et reliez',
      description:
        'Appuyez sur N pour créer une carte, C pour passer en mode Relier, ou faites un clic droit sur le canevas.',
    },
    {
      step: '3',
      title: 'Partagez ou exportez',
      description:
        'Générez un lien de partage, lancez une session collaborative en temps réel ou téléchargez votre board en PNG/SVG/JSON.',
    },
  ],
  en: [
    {
      step: '1',
      title: 'Start fast',
      description:
        'Open a blank canvas or pick a ready-made starter template (Mindmap, Kanban, Flowchart).',
    },
    {
      step: '2',
      title: 'Organize & connect',
      description:
        'Press N to create a card, C to toggle Connect mode, or right-click anywhere on the canvas.',
    },
    {
      step: '3',
      title: 'Share or export',
      description:
        'Generate a share link, start a real-time collaborative session, or export your board to PNG, SVG, or JSON.',
    },
  ],
};

const SHORTCUTS_BY_LOCALE: Record<Locale, { key: string; label: string }[]> = {
  fr: [
    { key: 'N', label: 'Nouvelle carte' },
    { key: 'C / V', label: 'Mode Relier / Classique' },
    { key: 'G', label: 'Grille magnétique' },
    { key: 'P', label: 'Personnalisation' },
    { key: 'Ctrl+F', label: 'Rechercher une carte' },
    { key: 'Ctrl+D', label: 'Dupliquer la sélection' },
    { key: 'Ctrl+Z / Y', label: 'Annuler / Rétablir' },
    { key: '?', label: 'Tous les raccourcis' },
  ],
  en: [
    { key: 'N', label: 'New card' },
    { key: 'C / V', label: 'Connect / Select mode' },
    { key: 'G', label: 'Magnetic grid' },
    { key: 'P', label: 'Customization' },
    { key: 'Ctrl+F', label: 'Search cards' },
    { key: 'Ctrl+D', label: 'Duplicate selection' },
    { key: 'Ctrl+Z / Y', label: 'Undo / Redo' },
    { key: '?', label: 'All shortcuts' },
  ],
};

export default function PageAPropos({
  isGuest,
  onCreerProjet,
  onOpenAuth,
}: PageAProposProps) {
  const { t, locale } = useI18n();
  const features = FEATURES_BY_LOCALE[locale];
  const steps = STEPS_BY_LOCALE[locale];
  const shortcuts = SHORTCUTS_BY_LOCALE[locale];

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
            onClick={() => void onCreerProjet('Mindmap', 'mindmap')}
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
          {features.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="bg-white rounded-xl border border-gray-200 p-5 hover:shadow-md transition-shadow space-y-2.5"
            >
              <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
              <h4 className="font-semibold text-gray-900">{title}</h4>
              <p className="text-sm text-gray-600 leading-relaxed">{description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Bien démarrer en 3 étapes */}
      <section className="bg-white rounded-2xl border border-gray-200 p-6 md:p-8 space-y-6">
        <h3 className="text-xl font-bold text-gray-900">{t('about.stepsTitle')}</h3>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {steps.map(({ step, title, description }) => (
            <div key={step} className="space-y-2">
              <div className="w-8 h-8 rounded-full bg-indigo-600 text-white text-sm font-bold flex items-center justify-center">
                {step}
              </div>
              <h4 className="font-semibold text-gray-900">{title}</h4>
              <p className="text-sm text-gray-600 leading-relaxed">{description}</p>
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
          {shortcuts.map(({ key, label }) => (
            <div
              key={key}
              className="flex items-center justify-between gap-2 rounded-lg bg-gray-50 border border-gray-200 px-3 py-2 text-xs"
            >
              <span className="text-gray-700 font-medium">{label}</span>
              <kbd className="px-2 py-0.5 rounded bg-white border border-gray-300 font-mono text-[11px] text-gray-800 shadow-2xs shrink-0">
                {key}
              </kbd>
            </div>
          ))}
        </div>
      </section>

      {/* Pied de page technique */}
      <footer className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-t border-gray-200 pt-6 text-xs text-gray-500">
        <div>
          {locale === 'fr'
            ? 'Construit avec React, TypeScript, Tailwind CSS, DaisyUI, Django REST Framework et Channels WebSockets.'
            : 'Built with React, TypeScript, Tailwind CSS, DaisyUI, Django REST Framework, and Channels WebSockets.'}
        </div>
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
