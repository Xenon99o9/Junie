import { Compass } from "lucide-react"
import { LanguageToggle } from "./i18n"
import { useI18n } from "./i18nContext"

interface NotFoundPageProps {
  path: string
  onBackHome: () => void
}

export default function NotFoundPage({ path, onBackHome }: NotFoundPageProps) {
  const { t } = useI18n()

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-6 text-center">
      <div className="bg-white rounded-2xl border border-gray-200 shadow-lg p-10 max-w-md w-full space-y-5">
        <div className="flex justify-end">
          <LanguageToggle compact />
        </div>
        <div className="w-14 h-14 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
          <Compass className="w-7 h-7" />
        </div>
        <div className="space-y-1.5">
          <p className="text-sm font-bold text-indigo-600 tracking-wide">404</p>
          <h1 className="text-2xl font-bold text-gray-900">{t("notFound.title")}</h1>
          <p className="text-sm text-gray-500">{t("notFound.body")}</p>
          <p className="text-xs font-mono text-gray-400 pt-1 break-all">{path}</p>
        </div>
        <button
          type="button"
          onClick={onBackHome}
          className="px-5 py-2.5 bg-indigo-600 text-white rounded-xl text-sm font-semibold hover:bg-indigo-700 transition-colors shadow-sm"
        >
          {t("notFound.backHome")}
        </button>
      </div>
    </div>
  )
}
