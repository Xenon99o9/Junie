import { useCallback, useEffect, useState, type ReactNode } from "react"
import { Globe } from "lucide-react"
import {
  detectInitialLocale,
  I18nContext,
  LOCALE_STORAGE_KEY,
  translate,
  useI18n,
  type Locale,
  type TranslationKey,
  type TranslationParams,
} from "./i18nContext"
import { buildRoutePath, navigateTo, parseLocation } from "./router"

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => detectInitialLocale())

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  useEffect(() => {
    const onPopState = () => {
      const { urlLocale } = parseLocation(window.location.pathname, window.location.search)
      if (urlLocale && urlLocale !== locale) {
        localStorage.setItem(LOCALE_STORAGE_KEY, urlLocale)
        setLocaleState(urlLocale)
      }
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key !== LOCALE_STORAGE_KEY) return
      if ((e.newValue === "fr" || e.newValue === "en") && e.newValue !== locale) {
        setLocaleState(e.newValue)
        const { route } = parseLocation(window.location.pathname, window.location.search)
        if (route.kind !== "not_found") {
          navigateTo(buildRoutePath(route, e.newValue), true)
        }
      }
    }
    window.addEventListener("popstate", onPopState)
    window.addEventListener("storage", onStorage)
    return () => {
      window.removeEventListener("popstate", onPopState)
      window.removeEventListener("storage", onStorage)
    }
  }, [locale])

  const setLocale = useCallback((next: Locale) => {
    localStorage.setItem(LOCALE_STORAGE_KEY, next)
    setLocaleState(next)
    const { route } = parseLocation(window.location.pathname, window.location.search)
    if (route.kind !== "not_found") {
      navigateTo(buildRoutePath(route, next), true)
    }
  }, [])

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(key, params, locale),
    [locale],
  )

  return (
    <I18nContext.Provider value={{ locale, setLocale, t }}>{children}</I18nContext.Provider>
  )
}

export function LanguageToggle({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, t } = useI18n()

  return (
    <div
      className="inline-flex items-center rounded-lg border border-base-300 bg-base-100 p-0.5 text-xs font-semibold"
      title={t("lang.switch")}
    >
      {!compact && <Globe className="w-3.5 h-3.5 mx-1.5 opacity-60" />}
      <button
        type="button"
        onClick={() => setLocale("fr")}
        className={`px-2 py-1 rounded-md transition-colors ${
          locale === "fr" ? "bg-indigo-600 text-white" : "text-gray-600 hover:bg-gray-100"
        }`}
      >
        FR
      </button>
      <button
        type="button"
        onClick={() => setLocale("en")}
        className={`px-2 py-1 rounded-md transition-colors ${
          locale === "en" ? "bg-indigo-600 text-white" : "text-gray-600 hover:bg-gray-100"
        }`}
      >
        EN
      </button>
    </div>
  )
}
