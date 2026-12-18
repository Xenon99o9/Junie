import { useState, useRef, useEffect } from "react"
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileCode2,
  FileJson,
  Globe,
  History,
  Image as ImageIcon,
  Keyboard,
  Loader2,
  MoreHorizontal,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Share2,
  SlidersHorizontal,
  Upload,
  Users,
  X,
} from "lucide-react"
import { getThemeLabel, PROJECT_THEMES } from "./stickers"
import { useI18n } from "./i18nContext"
import type { ConnectionStatus, RemoteParticipant } from "./useCollabSocket"

export type TopBarProps = {
  readOnly?: boolean
  projectTitle: string
  onRenameProject?: (nextTitle: string) => void
  onRetourMenu: () => void
  theme: string
  onChangeTheme: (theme: string) => void
  stylePanelOpen: boolean
  onToggleStylePanel: () => void
  collapsed: boolean
  onToggleCollapsed: () => void
  onOpenShortcuts: () => void
  onExportPng: () => void
  onExportSvg: () => void
  onExportJson: () => void
  onImportJson: (file: File) => void
  isImportingJson?: boolean
  shareToken?: string
  collabToken?: string
  collabParticipants?: string[]
  remoteParticipants?: RemoteParticipant[]
  followingChannel?: string | null
  onToggleFollow?: (channel: string) => void
  collabConnected?: boolean
  collabStatus?: ConnectionStatus
  onSelectParticipant?: (name: string) => void
  fileMenuOpen: boolean
  shareMenuOpen: boolean
  onToggleFileMenu: () => void
  onToggleShareMenu: () => void
  onClosePopovers: () => void
  onToggleHistory?: () => void
  historyOpen?: boolean
}

const AVATAR_PALETTE = [
  "#4f46e5",
  "#0891b2",
  "#059669",
  "#d97706",
  "#dc2626",
  "#9333ea",
  "#db2777",
  "#2563eb",
]

function getAvatarColor(name: string): string {
  let hash = 0
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length]
}

function getInitials(name: string): string {
  const cleaned = name.trim()
  if (!cleaned) return "?"
  const parts = cleaned.split(/[\s._-]+/).filter(Boolean)
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase()
  }
  return cleaned.slice(0, 2).toUpperCase()
}

export default function TopBar({
  readOnly = false,
  projectTitle,
  onRenameProject,
  onRetourMenu,
  theme,
  onChangeTheme,
  stylePanelOpen,
  onToggleStylePanel,
  collapsed,
  onToggleCollapsed,
  onOpenShortcuts,
  onExportPng,
  onExportSvg,
  onExportJson,
  onImportJson,
  isImportingJson = false,
  shareToken,
  collabToken,
  collabParticipants = [],
  remoteParticipants = [],
  followingChannel = null,
  onToggleFollow,
  collabConnected = false,
  collabStatus = "disconnected",
  onSelectParticipant,
  fileMenuOpen,
  shareMenuOpen,
  onToggleFileMenu,
  onToggleShareMenu,
  onClosePopovers,
  onToggleHistory,
  historyOpen = false,
}: TopBarProps) {
  const { t, locale, setLocale } = useI18n()
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [draftTitle, setDraftTitle] = useState(projectTitle)
  const [themesExpanded, setThemesExpanded] = useState(false)
  const [shareCopied, setShareCopied] = useState(false)
  const [collabCopied, setCollabCopied] = useState(false)
  const titleInputRef = useRef<HTMLInputElement | null>(null)
  const importInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (isEditingTitle) {
      titleInputRef.current?.focus()
      titleInputRef.current?.select()
    }
  }, [isEditingTitle])

  const beginEditTitle = () => {
    if (readOnly || !onRenameProject) return
    setDraftTitle(projectTitle)
    setIsEditingTitle(true)
  }

  const commitTitle = () => {
    setIsEditingTitle(false)
    const trimmed = draftTitle.trim()
    if (trimmed && trimmed !== projectTitle && onRenameProject) {
      onRenameProject(trimmed)
    }
  }

  const cancelEditTitle = () => {
    setIsEditingTitle(false)
    setDraftTitle(projectTitle)
  }

  const shareUrl = shareToken
    ? `${window.location.origin}${locale === "en" ? `/en/share/${shareToken}` : `/fr/partage/${shareToken}`}`
    : ""
  const collabUrl = collabToken
    ? `${window.location.origin}/${locale}/collab/${collabToken}`
    : ""

  const handleCopyShare = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      setShareCopied(true)
      window.setTimeout(() => setShareCopied(false), 2000)
    } catch {
      window.prompt(t("toolbar.shareLinkPrompt"), shareUrl)
    }
  }

  const handleCopyCollab = async () => {
    if (!collabUrl) return
    try {
      await navigator.clipboard.writeText(collabUrl)
      setCollabCopied(true)
      window.setTimeout(() => setCollabCopied(false), 2000)
    } catch {
      window.prompt(t("toolbar.collabLinkPrompt"), collabUrl)
    }
  }

  const lightThemes = PROJECT_THEMES.filter((th) => th.group === "light")
  const darkThemes = PROJECT_THEMES.filter((th) => th.group === "dark")
  const currentThemeItem = PROJECT_THEMES.find((th) => th.value === theme)
  const currentThemeLabel = currentThemeItem ? getThemeLabel(currentThemeItem, locale) : theme

  return (
    <header
      className="fixed top-2 left-2 right-2 sm:top-3 sm:left-3 sm:right-3 z-30 pointer-events-none flex items-start justify-between gap-1.5 sm:gap-2 select-none"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Left floating island: Home + Logo + Inline Title + File Menu */}
      <div className="pointer-events-auto relative flex items-center gap-0.5 sm:gap-1 rounded-2xl bg-base-100/95 backdrop-blur-md border border-base-300/80 text-base-content shadow-lg px-1.5 sm:px-2 py-1.5 min-w-0 max-w-[calc(100vw-7.25rem)] sm:max-w-[54vw]">
        <button
          type="button"
          onClick={onRetourMenu}
          title={t("toolbar.backMenu")}
          aria-label={t("toolbar.backMenu")}
          className="btn btn-ghost btn-sm btn-square rounded-xl shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>

        <div
          className="hidden sm:flex w-7 h-7 rounded-lg bg-primary text-primary-content font-extrabold text-sm items-center justify-center shadow-xs shrink-0"
          aria-hidden="true"
        >
          J
        </div>

        {isEditingTitle ? (
          <input
            ref={titleInputRef}
            type="text"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                commitTitle()
              } else if (e.key === "Escape") {
                e.preventDefault()
                e.stopPropagation()
                cancelEditTitle()
              }
            }}
            aria-label={t("toolbar.renameTitle")}
            className="input input-bordered input-xs h-7 text-sm font-semibold w-28 sm:w-52 min-w-0 bg-base-100 text-base-content"
          />
        ) : (
          <button
            type="button"
            onClick={beginEditTitle}
            title={!readOnly && onRenameProject ? t("toolbar.renameTitle") : projectTitle}
            className={`px-1.5 sm:px-2 py-1 rounded-lg text-sm font-semibold truncate min-w-0 max-w-[120px] sm:max-w-[220px] text-left transition-colors ${
              !readOnly && onRenameProject ? "hover:bg-base-200/80 cursor-text" : "cursor-default"
            }`}
          >
            {projectTitle || "Junie"}
          </button>
        )}

        <div className="w-px h-5 bg-base-300 mx-0.5 shrink-0" />

        {/* File & settings menu trigger */}
        <div className="relative" data-toolbar-popover="file">
          <button
            type="button"
            onClick={onToggleFileMenu}
            title={t("toolbar.menu")}
            aria-label={t("toolbar.menu")}
            aria-expanded={fileMenuOpen}
            aria-haspopup="menu"
            className={`btn btn-sm btn-square rounded-xl ${
              fileMenuOpen ? "btn-primary" : "btn-ghost"
            }`}
          >
            {isImportingJson ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <MoreHorizontal className="w-4 h-4" />
            )}
          </button>

          {fileMenuOpen && (
            <div
              role="menu"
              className="fixed left-2 right-2 top-14 sm:absolute sm:left-0 sm:right-auto sm:top-full sm:mt-2 sm:w-72 sm:max-w-[calc(100vw-1.5rem)] rounded-2xl bg-base-100 text-base-content border border-base-300 shadow-2xl p-2 space-y-1.5 z-50"
            >
              <div className="px-2 pt-1 text-[11px] font-semibold uppercase tracking-wider opacity-60">
                {t("toolbar.fileSection")}
              </div>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportPng()
                  onClosePopovers()
                }}
                className="btn btn-ghost btn-sm w-full justify-start gap-2.5 font-normal rounded-xl"
              >
                <ImageIcon className="w-4 h-4 opacity-70" />
                <span>{t("toolbar.exportPng")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportSvg()
                  onClosePopovers()
                }}
                className="btn btn-ghost btn-sm w-full justify-start gap-2.5 font-normal rounded-xl"
              >
                <FileCode2 className="w-4 h-4 opacity-70" />
                <span>{t("toolbar.exportSvg")}</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportJson()
                  onClosePopovers()
                }}
                className="btn btn-ghost btn-sm w-full justify-start gap-2.5 font-normal rounded-xl"
              >
                <FileJson className="w-4 h-4 opacity-70" />
                <span>{t("toolbar.exportJson")}</span>
              </button>
              {!readOnly && (
                <button
                  type="button"
                  role="menuitem"
                  disabled={isImportingJson}
                  onClick={() => {
                    onClosePopovers()
                    importInputRef.current?.click()
                  }}
                  className="btn btn-ghost btn-sm w-full justify-start gap-2.5 font-normal rounded-xl"
                >
                  {isImportingJson ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Upload className="w-4 h-4 opacity-70" />
                  )}
                  <span>{isImportingJson ? t("toolbar.importingJson") : t("toolbar.importJson")}</span>
                </button>
              )}

              <div className="h-px bg-base-300 my-1" />

              {/* Theme picker */}
              {!readOnly && (
                <>
                  <button
                    type="button"
                    onClick={() => setThemesExpanded((prev) => !prev)}
                    aria-expanded={themesExpanded}
                    className="btn btn-ghost btn-sm w-full justify-between font-normal rounded-xl"
                  >
                    <span className="flex items-center gap-2.5 truncate">
                      <Palette className="w-4 h-4 opacity-70 shrink-0" />
                      <span className="truncate">
                        {t("toolbar.theme")}: <strong className="font-semibold">{currentThemeLabel}</strong>
                      </span>
                    </span>
                    {themesExpanded ? (
                      <ChevronDown className="w-4 h-4 opacity-60 shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 opacity-60 shrink-0" />
                    )}
                  </button>

                  {themesExpanded && (
                    <div className="max-h-52 overflow-y-auto rounded-xl bg-base-200/60 border border-base-300/70 p-1.5 space-y-2">
                      <div>
                        <div className="px-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider opacity-60">
                          {t("style.lightThemes")}
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {lightThemes.map((th) => (
                            <button
                              key={th.value}
                              type="button"
                              onClick={() => {
                                onChangeTheme(th.value)
                                onClosePopovers()
                              }}
                              className={`btn btn-xs justify-between rounded-lg px-2 ${
                                theme === th.value ? "btn-primary" : "btn-ghost"
                              }`}
                            >
                              <span className="truncate">{getThemeLabel(th, locale)}</span>
                              {theme === th.value && <Check className="w-3 h-3 shrink-0" />}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="px-1.5 pb-1 text-[10px] font-semibold uppercase tracking-wider opacity-60">
                          {t("style.darkThemes")}
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {darkThemes.map((th) => (
                            <button
                              key={th.value}
                              type="button"
                              onClick={() => {
                                onChangeTheme(th.value)
                                onClosePopovers()
                              }}
                              className={`btn btn-xs justify-between rounded-lg px-2 ${
                                theme === th.value ? "btn-primary" : "btn-ghost"
                              }`}
                            >
                              <span className="truncate">{getThemeLabel(th, locale)}</span>
                              {theme === th.value && <Check className="w-3 h-3 shrink-0" />}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Language switcher */}
              <div className="flex items-center justify-between px-3 py-1.5 rounded-xl">
                <span className="flex items-center gap-2.5 text-sm">
                  <Globe className="w-4 h-4 opacity-70" />
                  <span>{t("toolbar.language")}</span>
                </span>
                <div className="inline-flex items-center rounded-lg border border-base-300 bg-base-200/70 p-0.5 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      setLocale("fr")
                      onClosePopovers()
                    }}
                    className={`px-2 py-0.5 rounded-md transition-colors ${
                      locale === "fr"
                        ? "bg-primary text-primary-content"
                        : "text-base-content/75 hover:bg-base-300/60"
                    }`}
                  >
                    FR
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setLocale("en")
                      onClosePopovers()
                    }}
                    className={`px-2 py-0.5 rounded-md transition-colors ${
                      locale === "en"
                        ? "bg-primary text-primary-content"
                        : "text-base-content/75 hover:bg-base-300/60"
                    }`}
                  >
                    EN
                  </button>
                </div>
              </div>

              <div className="h-px bg-base-300 my-1" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onOpenShortcuts()
                  onClosePopovers()
                }}
                className="btn btn-ghost btn-sm w-full justify-between font-normal rounded-xl"
              >
                <span className="flex items-center gap-2.5">
                  <Keyboard className="w-4 h-4 opacity-70" />
                  <span>{t("toolbar.shortcuts")}</span>
                </span>
                <kbd className="kbd kbd-xs">?</kbd>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onToggleCollapsed()
                  onClosePopovers()
                }}
                className="btn btn-ghost btn-sm w-full justify-between font-normal rounded-xl"
              >
                <span className="flex items-center gap-2.5">
                  {collapsed ? (
                    <PanelLeftOpen className="w-4 h-4 opacity-70" />
                  ) : (
                    <PanelLeftClose className="w-4 h-4 opacity-70" />
                  )}
                  <span>{collapsed ? t("toolbar.showDock") : t("toolbar.hideDock")}</span>
                </span>
                <kbd className="kbd kbd-xs">H</kbd>
              </button>
            </div>
          )}
        </div>

        <input
          ref={importInputRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (file) {
              onImportJson(file)
            }
            e.target.value = ""
          }}
        />
      </div>

      {/* Right floating island: Collab avatars + Unified Share + Style toggle */}
      <div className="pointer-events-auto relative flex items-center gap-1 sm:gap-1.5 rounded-2xl bg-base-100/95 backdrop-blur-md border border-base-300/80 text-base-content shadow-lg px-1.5 sm:px-2 py-1.5 shrink-0">
        {(collabParticipants.length > 0 || remoteParticipants.length > 0) && (
          <>
            <div className="hidden sm:flex items-center gap-1.5 pl-1 pr-1">
              <span
                title={t("toolbar.online")}
                className={`w-2 h-2 rounded-full shrink-0 ${
                  collabConnected
                    ? "bg-emerald-500"
                    : collabStatus === "reconnecting"
                      ? "bg-amber-400 animate-pulse"
                      : "bg-red-500"
                }`}
              />
              <div className="flex items-center -space-x-1.5">
                {remoteParticipants.length > 0
                  ? (
                    <>
                      {remoteParticipants.slice(0, 4).map((participant) => {
                        const isFollowing = followingChannel === participant.channel
                        const title = isFollowing
                          ? `${t("collab.following")} ${participant.name} (${t("collab.clickToStopFollowing")})`
                          : `${t("collab.follow")} ${participant.name}`
                        return (
                          <button
                            key={participant.channel}
                            type="button"
                            title={title}
                            aria-label={title}
                            aria-pressed={isFollowing}
                            onClick={() => onToggleFollow?.(participant.channel)}
                            style={{ backgroundColor: participant.color }}
                            className={`relative w-7 h-7 rounded-full text-[11px] font-bold text-white flex items-center justify-center hover:scale-110 hover:z-10 transition-transform cursor-pointer ${
                              isFollowing
                                ? "ring-2 ring-offset-2 ring-primary z-10 scale-105"
                                : "ring-2 ring-base-100"
                            }`}
                          >
                            {getInitials(participant.name)}
                            {isFollowing && (
                              <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-primary border-2 border-base-100 animate-pulse" />
                            )}
                          </button>
                        )
                      })}
                      {remoteParticipants.length > 4 && (
                        <span className="w-7 h-7 rounded-full bg-base-300 text-base-content text-[11px] font-semibold ring-2 ring-base-100 flex items-center justify-center">
                          +{remoteParticipants.length - 4}
                        </span>
                      )}
                    </>
                  )
                  : (
                    <>
                      {collabParticipants.slice(0, 4).map((name, idx) => (
                        <button
                          key={`${name}-${idx}`}
                          type="button"
                          title={name}
                          onClick={() => onSelectParticipant?.(name)}
                          style={{ backgroundColor: getAvatarColor(name) }}
                          className="w-7 h-7 rounded-full text-[11px] font-bold text-white ring-2 ring-base-100 flex items-center justify-center hover:scale-110 hover:z-10 transition-transform cursor-pointer"
                        >
                          {getInitials(name)}
                        </button>
                      ))}
                      {collabParticipants.length > 4 && (
                        <span className="w-7 h-7 rounded-full bg-base-300 text-base-content text-[11px] font-semibold ring-2 ring-base-100 flex items-center justify-center">
                          +{collabParticipants.length - 4}
                        </span>
                      )}
                    </>
                  )}
              </div>
            </div>
            <div className="hidden sm:block w-px h-5 bg-base-300 shrink-0" />
          </>
        )}

        {onToggleHistory && (
          <button
            type="button"
            data-history-toggle
            onClick={onToggleHistory}
            aria-expanded={historyOpen}
            aria-haspopup="dialog"
            title={t("history.open")}
            aria-label={t("history.open")}
            className={`btn btn-sm btn-square sm:w-auto sm:px-3 rounded-xl gap-1.5 ${
              historyOpen ? "btn-active btn-neutral" : "btn-ghost"
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t("history.open")}</span>
          </button>
        )}

        {/* Unified Share popover */}
        <div className="relative" data-toolbar-popover="share">
          <button
            type="button"
            onClick={onToggleShareMenu}
            aria-expanded={shareMenuOpen}
            aria-haspopup="dialog"
            title={t("toolbar.share")}
            aria-label={t("toolbar.share")}
            className={`btn btn-sm btn-square sm:w-auto sm:px-3 rounded-xl gap-1.5 ${
              shareMenuOpen ? "btn-primary" : "btn-primary"
            }`}
          >
            <Share2 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t("toolbar.shareBtn")}</span>
          </button>

          {shareMenuOpen && (
            <div
              role="dialog"
              aria-label={t("toolbar.shareModalTitle")}
              className="fixed left-2 right-2 top-14 sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-80 sm:max-w-[calc(100vw-1.5rem)] rounded-2xl bg-base-100 text-base-content border border-base-300 shadow-2xl p-4 space-y-3.5 z-50"
            >
              <div className="flex items-center justify-between border-b border-base-300 pb-2">
                <span className="text-sm font-bold flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-primary" />
                  {t("toolbar.shareModalTitle")}
                </span>
                <button
                  type="button"
                  onClick={onClosePopovers}
                  aria-label={t("common.close")}
                  className="btn btn-ghost btn-xs btn-circle"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {!shareToken && !collabToken ? (
                <p className="text-xs opacity-75 leading-relaxed">
                  {t("toolbar.shareUnavailable")}
                </p>
              ) : (
                <div className="space-y-3">
                  {shareToken && (
                    <div className="rounded-xl bg-base-200/70 border border-base-300/80 p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        <Download className="w-3.5 h-3.5 text-primary rotate-180" />
                        <span>{t("toolbar.shareReadOnlyTitle")}</span>
                      </div>
                      <p className="text-[11px] opacity-70 leading-snug">
                        {t("toolbar.shareReadOnlyDesc")}
                      </p>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          readOnly
                          value={shareUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="input input-bordered input-xs flex-1 font-mono text-[11px] bg-base-100"
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopyShare()}
                          className={`btn btn-xs rounded-lg gap-1 shrink-0 ${
                            shareCopied ? "btn-success" : "btn-primary"
                          }`}
                        >
                          {shareCopied ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {shareCopied ? t("toolbar.shareCopied") : t("toolbar.copyLink")}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}

                  {collabToken && (
                    <div className="rounded-xl bg-base-200/70 border border-base-300/80 p-3 space-y-2">
                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        <Users className="w-3.5 h-3.5 text-accent" />
                        <span>{t("toolbar.shareCollabTitle")}</span>
                      </div>
                      <p className="text-[11px] opacity-70 leading-snug">
                        {t("toolbar.shareCollabDesc")}
                      </p>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          readOnly
                          value={collabUrl}
                          onFocus={(e) => e.currentTarget.select()}
                          className="input input-bordered input-xs flex-1 font-mono text-[11px] bg-base-100"
                        />
                        <button
                          type="button"
                          onClick={() => void handleCopyCollab()}
                          className={`btn btn-xs rounded-lg gap-1 shrink-0 ${
                            collabCopied ? "btn-success" : "btn-accent"
                          }`}
                        >
                          {collabCopied ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {collabCopied ? t("toolbar.collabCopied") : t("toolbar.copyLink")}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Style / Inspector toggle */}
        <button
          type="button"
          disabled={readOnly}
          onClick={onToggleStylePanel}
          title={`${t("toolbar.customize")} (P)`}
          aria-label={t("toolbar.customize")}
          aria-pressed={!readOnly && stylePanelOpen}
          className={`btn btn-sm btn-square sm:w-auto sm:px-3 rounded-xl gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed ${
            !readOnly && stylePanelOpen ? "btn-accent" : "btn-ghost border border-base-300/80"
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span className="hidden md:inline">{t("toolbar.styleToggle")}</span>
          <kbd
            className={`kbd kbd-xs hidden md:inline-flex ${
              stylePanelOpen ? "bg-accent-content/20 border-0 text-accent-content" : "opacity-75"
            }`}
          >
            P
          </kbd>
        </button>
      </div>
    </header>
  )
}
