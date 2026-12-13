import { useI18n } from "./i18nContext"

interface ProjectPreloaderProps {
  projectTitle?: string
}

export default function ProjectPreloader({ projectTitle }: ProjectPreloaderProps) {
  const { t } = useI18n()

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-base-100/95 backdrop-blur-sm"
    >
      <div className="flex flex-col items-center gap-5 max-w-sm text-center px-6">
        <div className="relative flex items-center justify-center">
          <div className="w-16 h-16 rounded-2xl bg-indigo-100 animate-pulse" />
          <div className="absolute w-10 h-10 rounded-full border-4 border-indigo-200 border-t-indigo-600 animate-spin" />
        </div>

        <div className="space-y-1.5">
          <p className="text-lg font-bold text-base-content">
            {projectTitle
              ? `${t("preloader.openingNamed")} "${projectTitle}"`
              : t("preloader.opening")}
          </p>
          <p className="text-sm text-base-content/60">{t("preloader.subtitle")}</p>
        </div>

        <div className="flex gap-3 opacity-60">
          <div className="w-16 h-12 rounded-lg bg-base-300 animate-pulse" />
          <div className="w-20 h-12 rounded-lg bg-base-300 animate-pulse delay-100" />
          <div className="w-14 h-12 rounded-lg bg-base-300 animate-pulse delay-200" />
        </div>
      </div>
    </div>
  )
}
