import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { Globe } from "lucide-react"

export type Locale = "fr" | "en"

const STORAGE_KEY = "junie_locale"

function detectInitialLocale(): Locale {
  const saved = localStorage.getItem(STORAGE_KEY)
  if (saved === "fr" || saved === "en") return saved
  const browserLangs = navigator.languages?.length ? navigator.languages : [navigator.language]
  const first = (browserLangs[0] || "en").toLowerCase()
  return first.startsWith("fr") ? "fr" : "en"
}

const MESSAGES: Record<Locale, Record<string, string>> = {
  fr: {
    "nav.home": "Accueil",
    "nav.projects": "Mes projets",
    "nav.community": "Communauté & Amis",
    "nav.about": "À propos",
    "nav.login": "Se connecter",
    "nav.logout": "Déconnexion",
    "nav.loginOrSignup": "Se connecter / Créer un compte",
    "header.dashboard": "Tableau de bord",
    "header.projects": "Gestion des projets",
    "header.community": "Communauté & Amis",
    "header.about": "À propos de Junie",
    "guest.banner":
      "Mode invité : vous pouvez explorer et créer librement, vos modifications ne sont pas sauvegardées.",
    "guest.bannerShort": "Mode invité (non sauvegardé)",
    "guest.loginToSave": "Se connecter pour sauvegarder",
    "shared.banner": "Projet partagé — modifications locales non sauvegardées sur l'original",
    "shared.clone": "Cloner dans mes projets",
    "collab.session": "Session collaborative",
    "collab.connected": "connecté(s)",
    "home.heroTitle": "Que voulez-vous créer aujourd'hui ?",
    "home.heroSubtitle":
      "Démarrez sur un canevas vierge ou utilisez un modèle prêt à l'emploi.",
    "home.newBlank": "Nouveau projet vierge",
    "home.templates": "Modèles de départ",
    "home.recent": "Projets récents",
    "projects.title": "Tous mes projets",
    "projects.new": "Nouveau",
    "projects.empty":
      'Aucun projet pour le moment. Cliquez sur "Nouveau" pour démarrer.',
    "projects.modified": "Modifié le",
    "projects.deleteTitle": "Supprimer le projet",
    "projects.deleteConfirm": "Voulez-vous supprimer définitivement",
    "common.cancel": "Annuler",
    "common.delete": "Supprimer",
    "common.save": "Enregistrer",
    "common.close": "Fermer",
    "auth.welcomeBack": "Bon retour !",
    "auth.createAccount": "Créer un compte",
    "auth.loginSubtitle": "Connectez-vous pour accéder à vos projets",
    "auth.registerSubtitle": "Rejoignez-nous pour commencer à créer",
    "auth.usernameOrEmail": "Nom d'utilisateur ou email",
    "auth.username": "Nom d'utilisateur",
    "auth.email": "Adresse email",
    "auth.password": "Mot de passe",
    "auth.signIn": "Se connecter",
    "auth.signUp": "S'inscrire",
    "auth.noAccount": "Pas encore de compte ?",
    "auth.hasAccount": "Déjà un compte ?",
    "auth.continueGuest": "Continuer sans compte (mode invité)",
    "auth.or": "ou",
    "auth.googleLogin": "Continuer avec Google",
    "auth.googleSignup": "S'inscrire avec Google",
    "auth.githubLogin": "Continuer avec GitHub",
    "auth.githubSignup": "S'inscrire avec GitHub",
    "toolbar.backMenu": "Retour au menu",
    "toolbar.tools": "Outils",
    "toolbar.grid": "Grille",
    "toolbar.addText": "+ Card Texte",
    "toolbar.addImage": "+ Card Image",
    "toolbar.addImageText": "+ Card Image & Texte",
    "toolbar.connectActive": "Mode : Relier",
    "toolbar.connect": "Relier des cartes",
    "toolbar.customize": "Personnalisation",
    "toolbar.share": "Partager le projet",
    "toolbar.shareCopied": "Lien copié !",
    "toolbar.collab": "Inviter à collaborer",
    "toolbar.collabCopied": "Lien collab copié !",
    "toolbar.theme": "Thème",
    "toolbar.search": "Rechercher (Ctrl+F)",
    "toolbar.exportImport": "Export / Import",
    "toolbar.exportPng": "Exporter en PNG",
    "toolbar.exportSvg": "Exporter en SVG",
    "toolbar.exportJson": "Exporter en JSON",
    "toolbar.importJson": "Importer un JSON",
    "toolbar.shortcuts": "Raccourcis clavier",
    "toolbar.duplicate": "Dupliquer",
    "connect.pill": "Mode : Relier les cartes — glissez entre deux pastilles",
    "connect.quit": "Quitter (V / Échap)",
    "save.saving": "Sauvegarde...",
    "save.saved": "Enregistré",
    "save.error": "Erreur de sauvegarde",
    "preloader.opening": "Ouverture du projet",
    "preloader.openingNamed": "Ouverture de",
    "preloader.subtitle": "Chargement des cartes, connexions et styles du canevas...",
    "search.placeholder": "Rechercher une carte par texte...",
    "search.empty": "Aucune carte correspondante.",
    "about.badge": "À propos de Junie",
    "about.heroTitle":
      "Votre espace visuel infini pour réfléchir, relier vos idées et collaborer.",
    "about.heroBody":
      "Junie réunit la simplicité d'un tableau blanc, la puissance d'un éditeur de diagrammes et la fluidité du temps réel — accessible immédiatement sans inscription obligatoire.",
    "about.ctaBlank": "Essayer un canevas vierge",
    "about.ctaMindmap": "Tester avec une Mindmap",
    "about.ctaAccount": "Créer un compte gratuit",
    "about.featuresTitle": "Ce que vous pouvez faire avec Junie",
    "about.featuresSubtitle":
      "Tout le nécessaire pour passer d'une idée brute à un schéma structuré et partageable.",
    "about.stepsTitle": "Bien démarrer en 3 étapes",
    "about.shortcutsTitle": "Raccourcis clavier essentiels",
    "about.githubLink": "Voir le projet sur GitHub",
    "community.guestBody":
      "Connectez-vous pour rechercher des utilisateurs, gérer votre liste d'amis et copier leurs projets publics.",
  },
  en: {
    "nav.home": "Home",
    "nav.projects": "My projects",
    "nav.community": "Community & Friends",
    "nav.about": "About",
    "nav.login": "Sign in",
    "nav.logout": "Sign out",
    "nav.loginOrSignup": "Sign in / Create account",
    "header.dashboard": "Dashboard",
    "header.projects": "Project management",
    "header.community": "Community & Friends",
    "header.about": "About Junie",
    "guest.banner":
      "Guest mode: explore and create freely, your changes are not saved to the cloud.",
    "guest.bannerShort": "Guest mode (unsaved)",
    "guest.loginToSave": "Sign in to save",
    "shared.banner": "Shared project — local edits are not saved to the original",
    "shared.clone": "Clone to my projects",
    "collab.session": "Collaborative session",
    "collab.connected": "online",
    "home.heroTitle": "What will you create today?",
    "home.heroSubtitle":
      "Start on a blank infinite canvas or jump in with a ready-made template.",
    "home.newBlank": "New blank project",
    "home.templates": "Starter templates",
    "home.recent": "Recent projects",
    "projects.title": "All my projects",
    "projects.new": "New",
    "projects.empty": 'No projects yet. Click "New" to get started.',
    "projects.modified": "Updated",
    "projects.deleteTitle": "Delete project",
    "projects.deleteConfirm": "Permanently delete",
    "common.cancel": "Cancel",
    "common.delete": "Delete",
    "common.save": "Save",
    "common.close": "Close",
    "auth.welcomeBack": "Welcome back!",
    "auth.createAccount": "Create an account",
    "auth.loginSubtitle": "Sign in to access your saved projects",
    "auth.registerSubtitle": "Join Junie to start creating and collaborating",
    "auth.usernameOrEmail": "Username or email",
    "auth.username": "Username",
    "auth.email": "Email address",
    "auth.password": "Password",
    "auth.signIn": "Sign in",
    "auth.signUp": "Sign up",
    "auth.noAccount": "Don't have an account?",
    "auth.hasAccount": "Already have an account?",
    "auth.continueGuest": "Continue without an account (guest mode)",
    "auth.or": "or",
    "auth.googleLogin": "Continue with Google",
    "auth.googleSignup": "Sign up with Google",
    "auth.githubLogin": "Continue with GitHub",
    "auth.githubSignup": "Sign up with GitHub",
    "toolbar.backMenu": "Back to menu",
    "toolbar.tools": "Tools",
    "toolbar.grid": "Grid",
    "toolbar.addText": "+ Text Card",
    "toolbar.addImage": "+ Image Card",
    "toolbar.addImageText": "+ Image & Text",
    "toolbar.connectActive": "Mode: Connect",
    "toolbar.connect": "Connect cards",
    "toolbar.customize": "Customize",
    "toolbar.share": "Share project",
    "toolbar.shareCopied": "Link copied!",
    "toolbar.collab": "Invite to collaborate",
    "toolbar.collabCopied": "Collab link copied!",
    "toolbar.theme": "Theme",
    "toolbar.search": "Search (Ctrl+F)",
    "toolbar.exportImport": "Export / Import",
    "toolbar.exportPng": "Export as PNG",
    "toolbar.exportSvg": "Export as SVG",
    "toolbar.exportJson": "Export as JSON",
    "toolbar.importJson": "Import JSON",
    "toolbar.shortcuts": "Keyboard shortcuts",
    "toolbar.duplicate": "Duplicate",
    "connect.pill": "Mode: Connect cards — drag between two anchors",
    "connect.quit": "Exit (V / Esc)",
    "save.saving": "Saving...",
    "save.saved": "Saved",
    "save.error": "Save error",
    "preloader.opening": "Opening project",
    "preloader.openingNamed": "Opening",
    "preloader.subtitle": "Loading cards, wires, and canvas styles...",
    "search.placeholder": "Search cards by text...",
    "search.empty": "No matching cards.",
    "about.badge": "About Junie",
    "about.heroTitle":
      "Your infinite visual workspace to brainstorm, connect ideas, and collaborate.",
    "about.heroBody":
      "Junie combines the simplicity of a whiteboard, the power of a diagram editor, and real-time collaboration — usable immediately with no account required.",
    "about.ctaBlank": "Try a blank canvas",
    "about.ctaMindmap": "Try a Mindmap template",
    "about.ctaAccount": "Create a free account",
    "about.featuresTitle": "What you can do with Junie",
    "about.featuresSubtitle":
      "Everything you need to turn raw ideas into structured, shareable visual boards.",
    "about.stepsTitle": "Get started in 3 steps",
    "about.shortcutsTitle": "Essential keyboard shortcuts",
    "about.githubLink": "View project on GitHub",
    "community.guestBody":
      "Sign in to search users, manage your friends list, and copy their public projects.",
  },
}

interface I18nContextValue {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: string) => string
}

const I18nContext = createContext<I18nContextValue>({
  locale: "fr",
  setLocale: () => {},
  t: (key) => MESSAGES.fr[key] ?? key,
})

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => detectInitialLocale())

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  const setLocale = (next: Locale) => {
    localStorage.setItem(STORAGE_KEY, next)
    setLocaleState(next)
  }

  const t = (key: string) => MESSAGES[locale][key] ?? MESSAGES.fr[key] ?? key

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>{children}</I18nContext.Provider>
  )
}

export function useI18n() {
  return useContext(I18nContext)
}

export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale } = useI18n()

  return (
    <div
      className="inline-flex items-center rounded-lg border border-base-300 bg-base-100 p-0.5 text-xs font-semibold"
      title={locale === "fr" ? "Changer de langue" : "Switch language"}
    >
      {!compact && <Globe className="w-3.5 h-3.5 mx-1.5 opacity-60" />}
      <button
        type="button"
        onClick={() => setLocale("fr")}
        className={`px-2 py-1 rounded-md transition-colors ${
          locale === "fr"
            ? "bg-indigo-600 text-white"
            : "text-gray-600 hover:bg-gray-100"
        }`}
      >
        FR
      </button>
      <button
        type="button"
        onClick={() => setLocale("en")}
        className={`px-2 py-1 rounded-md transition-colors ${
          locale === "en"
            ? "bg-indigo-600 text-white"
            : "text-gray-600 hover:bg-gray-100"
        }`}
      >
        EN
      </button>
    </div>
  )
}
