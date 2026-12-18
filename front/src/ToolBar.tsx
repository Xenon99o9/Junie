import { useState, useRef } from "react"
import {
  PanelLeftClose,
  PanelLeftOpen,
  Undo2,
  Redo2,
  Share2,
  Check,
  Users,
  Magnet,
  Copy,
  Search,
  Download,
  Upload,
  Keyboard,
  Loader2,
} from "lucide-react"
import type { CardType, Mode } from "./types"
import { PROJECT_THEMES } from "./stickers"
import { LanguageToggle } from "./i18n"
import { useI18n } from "./i18nContext"

type Props = {
  addCard: (cardType?: CardType) => void
  mode: Mode
  setMode: (mode: Mode) => void
  clearSelection: () => void
  selectedCount: number
  onDuplicateSelected: () => void
  snapToGrid: boolean
  onToggleSnapToGrid: () => void
  collapsed: boolean
  onToggleCollapsed: () => void
  onOpenShortcuts: () => void
  onOpenSearch: () => void
  onExportPng: () => void
  onExportSvg: () => void
  onExportJson: () => void
  onImportJson: (file: File) => void
  isImportingJson?: boolean
  onRetourMenu: () => void
  theme: string
  onChangeTheme: (theme: string) => void
  stylePanelOpen: boolean
  onToggleStylePanel: () => void
  undoCount: number
  redoCount: number
  onUndo: () => void
  onRedo: () => void
  shareToken?: string
  collabToken?: string
}

const ToolBar = ({
  addCard,
  mode,
  setMode,
  clearSelection,
  selectedCount,
  onDuplicateSelected,
  snapToGrid,
  onToggleSnapToGrid,
  collapsed,
  onToggleCollapsed,
  onOpenShortcuts,
  onOpenSearch,
  onExportPng,
  onExportSvg,
  onExportJson,
  onImportJson,
  isImportingJson = false,
  onRetourMenu,
  theme,
  onChangeTheme,
  stylePanelOpen,
  onToggleStylePanel,
  undoCount,
  redoCount,
  onUndo,
  onRedo,
  shareToken,
  collabToken,
}: Props) => {
  const { t, locale } = useI18n()
  const [shareCopied, setShareCopied] = useState(false)
  const [collabCopied, setCollabCopied] = useState(false)
  const importInputRef = useRef<HTMLInputElement | null>(null)

  const closeActiveDropdown = () => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur()
    }
  }

  const handleCopyShare = async () => {
    if (!shareToken) return
    const sharePath = locale === "en" ? `/en/share/${shareToken}` : `/fr/partage/${shareToken}`
    const url = `${window.location.origin}${sharePath}`
    try {
      await navigator.clipboard.writeText(url)
      setShareCopied(true)
      window.setTimeout(() => setShareCopied(false), 2000)
    } catch {
      window.prompt("Share link:", url)
    }
  }

  const handleCopyCollab = async () => {
    if (!collabToken) return
    const url = `${window.location.origin}/${locale}/collab/${collabToken}`
    try {
      await navigator.clipboard.writeText(url)
      setCollabCopied(true)
      window.setTimeout(() => setCollabCopied(false), 2000)
    } catch {
      window.prompt("Lien collaboratif :", url)
    }
  }

  const changeMode = () => {
    if (mode === "connect") {
      setMode("select")
    } else {
      setMode("connect")
      clearSelection()
    }
  }

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={onToggleCollapsed}
        title={t("toolbar.tools")}
        aria-label={t("toolbar.tools")}
        className="btn btn-primary btn-sm fixed top-4 left-4 z-30 shadow-lg rounded-lg gap-1.5"
      >
        <PanelLeftOpen className="w-4 h-4" />
        {t("toolbar.tools")}
      </button>
    )
  }

  return (
    <div className="flex flex-col gap-2 absolute top-0 left-0 w-60 h-screen z-20 overflow-y-auto bg-base-100/95 backdrop-blur border-r border-base-300 text-base-content p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <button className="btn btn-outline btn-primary btn-sm rounded-lg flex-1" onClick={onRetourMenu}>
          {t("toolbar.backMenu")}
        </button>
        <button
          type="button"
          onClick={onToggleCollapsed}
          title="Masquer la barre d'outils (H)"
          aria-label="Masquer la barre d'outils"
          className="btn btn-ghost btn-sm btn-square"
        >
          <PanelLeftClose className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-1.5">
        <button
          type="button"
          disabled={undoCount === 0}
          onClick={onUndo}
          title="Annuler (Ctrl+Z)"
          className="btn btn-sm btn-ghost border border-base-300 rounded-lg gap-1"
        >
          <Undo2 className="w-3.5 h-3.5" />
          {undoCount > 0 ? `(${undoCount})` : "Undo"}
        </button>
        <button
          type="button"
          disabled={redoCount === 0}
          onClick={onRedo}
          title="Rétablir (Ctrl+Y)"
          className="btn btn-sm btn-ghost border border-base-300 rounded-lg gap-1"
        >
          <Redo2 className="w-3.5 h-3.5" />
          {redoCount > 0 ? `(${redoCount})` : "Redo"}
        </button>
      </div>

      {selectedCount > 0 && (
        <button
          type="button"
          onClick={onDuplicateSelected}
          title={`${t("toolbar.duplicate")} (Ctrl+D)`}
          className="btn btn-sm btn-primary rounded-lg gap-1.5"
        >
          <Copy className="w-3.5 h-3.5" />
          {t("toolbar.duplicate")} ({selectedCount})
        </button>
      )}

      <button
        type="button"
        onClick={onToggleSnapToGrid}
        title={`${t("toolbar.grid")} 20px (G)`}
        className={`btn btn-sm rounded-lg gap-1.5 justify-between ${
          snapToGrid ? "btn-primary" : "btn-ghost border border-base-300"
        }`}
      >
        <span className="flex items-center gap-1.5">
          <Magnet className="w-3.5 h-3.5" />
          {t("toolbar.grid")} : {snapToGrid ? "ON" : "OFF"}
        </span>
        <kbd className="kbd kbd-xs opacity-70">G</kbd>
      </button>

      <div className="flex flex-col gap-1.5">
        <button
          className="btn btn-primary btn-sm rounded-lg justify-between"
          title={`${t("toolbar.addText")} (N)`}
          onClick={() => addCard("text")}
        >
          <span>{t("toolbar.addText")}</span>
          <kbd className="kbd kbd-xs bg-primary-content/20 border-0 text-primary-content">N</kbd>
        </button>
        <button className="btn btn-outline btn-primary btn-sm rounded-lg" onClick={() => addCard("image")}>
          {t("toolbar.addImage")}
        </button>
        <button className="btn btn-outline btn-primary btn-sm rounded-lg" onClick={() => addCard("image_text")}>
          {t("toolbar.addImageText")}
        </button>
      </div>

      <button
        title={`${t("toolbar.connect")} (C / V)`}
        className={`btn btn-sm rounded-lg justify-between ${
          mode === "connect" ? "btn-accent" : "btn-ghost border border-base-300"
        }`}
        onClick={changeMode}
      >
        <span>{mode === "connect" ? t("toolbar.connectActive") : t("toolbar.connect")}</span>
        <kbd className="kbd kbd-xs opacity-75">C</kbd>
      </button>

      <button
        title={`${t("toolbar.customize")} (P)`}
        className={`btn btn-sm rounded-lg justify-between ${
          stylePanelOpen ? "btn-accent" : "btn-ghost border border-base-300"
        }`}
        onClick={onToggleStylePanel}
      >
        <span>{t("toolbar.customize")}</span>
        <kbd className="kbd kbd-xs opacity-75">P</kbd>
      </button>

      {shareToken && (
        <button
          type="button"
          onClick={() => void handleCopyShare()}
          className="btn btn-sm btn-ghost border border-base-300 rounded-lg gap-1.5"
        >
          {shareCopied ? <Check className="w-4 h-4 text-success" /> : <Share2 className="w-4 h-4" />}
          {shareCopied ? t("toolbar.shareCopied") : t("toolbar.share")}
        </button>
      )}

      {collabToken && (
        <button
          type="button"
          onClick={() => void handleCopyCollab()}
          className="btn btn-sm btn-ghost border border-base-300 rounded-lg gap-1.5"
        >
          {collabCopied ? <Check className="w-4 h-4 text-success" /> : <Users className="w-4 h-4" />}
          {collabCopied ? t("toolbar.collabCopied") : t("toolbar.collab")}
        </button>
      )}

      <div className="dropdown">
        <div tabIndex={0} role="button" className="btn btn-sm btn-ghost border border-base-300 w-full justify-between rounded-lg">
          <span>
            {t("toolbar.theme")} : {theme}
          </span>
          <svg
            width="12px"
            height="12px"
            className="inline-block h-2 w-2 fill-current opacity-60"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 2048 2048"
          >
            <path d="M1799 349l242 241-1017 1017L7 590l242-241 775 775 775-775z" />
          </svg>
        </div>
        <ul
          tabIndex={-1}
          className="rounded-lg dropdown-content bg-base-100 border border-base-300 rounded-box z-10 w-52 max-h-64 overflow-y-auto p-2 shadow-2xl mt-1"
        >
          {PROJECT_THEMES.map(({ label, value }) => (
            <li key={value}>
              <button
                type="button"
                onClick={() => {
                  onChangeTheme(value)
                  closeActiveDropdown()
                }}
                className={`w-full btn btn-sm btn-block justify-start ${
                  theme === value ? "btn-primary" : "btn-ghost"
                }`}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <button
        type="button"
        onClick={onOpenSearch}
        className="btn btn-sm btn-ghost border border-base-300 rounded-lg gap-1.5"
      >
        <Search className="w-3.5 h-3.5" />
        {t("toolbar.search")}
      </button>

      <div className="dropdown">
        <div tabIndex={0} role="button" className="btn btn-sm btn-ghost border border-base-300 w-full rounded-lg gap-1.5">
          {isImportingJson ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          {isImportingJson ? t("toolbar.importingJson") : t("toolbar.exportImport")}
        </div>
        <ul
          tabIndex={-1}
          className="rounded-lg dropdown-content bg-base-100 border border-base-300 rounded-box z-20 w-52 p-2 shadow-2xl mt-1 space-y-1"
        >
          <li>
            <button
              type="button"
              onClick={() => {
                onExportPng()
                closeActiveDropdown()
              }}
              className="btn btn-ghost btn-xs w-full justify-start"
            >
              {t("toolbar.exportPng")}
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                onExportSvg()
                closeActiveDropdown()
              }}
              className="btn btn-ghost btn-xs w-full justify-start"
            >
              {t("toolbar.exportSvg")}
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => {
                onExportJson()
                closeActiveDropdown()
              }}
              className="btn btn-ghost btn-xs w-full justify-start"
            >
              {t("toolbar.exportJson")}
            </button>
          </li>
          <li className="border-t border-base-300 pt-1">
            <button
              type="button"
              disabled={isImportingJson}
              onClick={() => {
                closeActiveDropdown()
                importInputRef.current?.click()
              }}
              className="btn btn-ghost btn-xs w-full justify-start gap-1.5"
            >
              {isImportingJson ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              {isImportingJson ? t("toolbar.importingJson") : t("toolbar.importJson")}
            </button>
          </li>
        </ul>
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

      <div className="mt-auto pt-4 space-y-2">
        <div className="flex justify-center">
          <LanguageToggle compact />
        </div>
        <button
          type="button"
          onClick={onOpenShortcuts}
          className="btn btn-xs btn-ghost border border-base-300 w-full justify-between rounded-lg"
        >
          <span className="flex items-center gap-1.5">
            <Keyboard className="w-3.5 h-3.5" />
            {t("toolbar.shortcuts")}
          </span>
          <kbd className="kbd kbd-xs">?</kbd>
        </button>
      </div>
    </div>
  )
}

export default ToolBar
