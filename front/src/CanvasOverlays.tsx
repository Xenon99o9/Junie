import { AlertCircle, CheckCircle2, Eye, Loader2, Palette, Trash2, WifiOff, X } from "lucide-react"
import { useI18n } from "./i18nContext"
import { ToastStack, type ToastItem } from "./ToastAndDialog"
import type { ArrowMode, Mode, Projet, Wire, WireStyle } from "./types"
import type { ConnectionStatus, RemoteParticipant } from "./useCollabSocket"

type Props = {
  activeProject: Projet | null
  activeSelectedWire: Wire | null
  mode: Mode
  defaultArrowMode: ArrowMode
  isReadOnly?: boolean
  isCollabView: boolean
  isSharedView: boolean
  isGuest: boolean
  isLocalOnly: boolean
  hasLiveSocket: boolean
  collabParticipants: string[]
  collabConnected: boolean
  collabStatus: ConnectionStatus
  followedCollaborator?: RemoteParticipant | null
  onStopFollowing?: () => void
  saveStatus: "idle" | "saving" | "saved" | "error"
  toasts: ToastItem[]
  onDismissToast: (id: number) => void
  onChangeDefaultArrowMode: (mode: ArrowMode) => void
  onExitConnectMode: () => void
  onRequestCloneShared: () => void
  onOpenAuth: () => void
  onUpdateWireStyle: (id: number, patch: Partial<Wire>) => void
  onRemoveWire: (id: number) => void
  onOpenStylePanel: () => void
}

const CanvasOverlays = ({
  activeProject,
  activeSelectedWire,
  mode,
  defaultArrowMode,
  isReadOnly = false,
  isCollabView,
  isSharedView,
  isGuest,
  isLocalOnly,
  hasLiveSocket,
  collabParticipants,
  collabConnected,
  collabStatus,
  followedCollaborator = null,
  onStopFollowing,
  saveStatus,
  toasts,
  onDismissToast,
  onChangeDefaultArrowMode,
  onExitConnectMode,
  onRequestCloneShared,
  onOpenAuth,
  onUpdateWireStyle,
  onRemoveWire,
  onOpenStylePanel,
}: Props) => {
  const { t } = useI18n()

  const arrowOptions: { value: ArrowMode; symbol: string; label: string }[] = [
    { value: "none", symbol: "—", label: t("style.arrowLine") },
    { value: "end", symbol: "→", label: t("style.arrowSingle") },
    { value: "both", symbol: "↔", label: t("style.arrowDouble") },
  ]

  const wireStyleOptions: { value: WireStyle; label: string }[] = [
    { value: "curved", label: t("style.wireCurved") },
    { value: "straight", label: t("style.wireStraight") },
    { value: "dashed", label: t("style.wireDashed") },
  ]

  const showConnectionBanner = hasLiveSocket && collabStatus !== "connected"

  return (
    <>
      <div className="fixed top-16 left-1/2 -translate-x-1/2 z-30 flex flex-col items-center gap-1.5 pointer-events-none max-w-[calc(100vw-2rem)]">
        {isReadOnly && (
          <div
            role="status"
            className="pointer-events-auto flex items-center gap-2 rounded-full bg-amber-50 border border-amber-300 px-4 py-1.5 text-xs font-medium text-amber-950 shadow-lg"
          >
            <Eye className="w-3.5 h-3.5 text-amber-700 shrink-0" />
            <span>{t("readonly.banner")}</span>
          </div>
        )}

        {isCollabView || collabParticipants.length > 1 ? (
          <div className="pointer-events-auto flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-300 px-4 py-1.5 text-xs font-medium text-emerald-900 shadow-lg">
            <span
              className={`w-2 h-2 rounded-full ${
                collabConnected
                  ? "bg-emerald-500"
                  : collabStatus === "reconnecting"
                    ? "bg-amber-400 animate-pulse"
                    : "bg-red-500"
              }`}
            />
            <span>
              {t("collab.session")} ({collabParticipants.length} {t("collab.connected")})
            </span>
            {collabParticipants.length > 0 && (
              <span className="opacity-75">
                : {collabParticipants.slice(0, 4).join(", ")}
                {collabParticipants.length > 4 ? ` +${collabParticipants.length - 4}` : ""}
              </span>
            )}
          </div>
        ) : isSharedView ? (
          <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-indigo-100 border border-indigo-300 px-4 py-1.5 text-xs font-medium text-indigo-900 shadow-lg">
            <span>{t("shared.banner")}</span>
            <button
              type="button"
              onClick={onRequestCloneShared}
              className="rounded-full bg-indigo-600 px-3 py-1 text-white font-semibold hover:bg-indigo-700 transition-colors"
            >
              {t("shared.clone")}
            </button>
          </div>
        ) : (
          isGuest && (
            <div className="pointer-events-auto flex items-center gap-3 rounded-full bg-amber-100 border border-amber-300 px-4 py-1.5 text-xs font-medium text-amber-900 shadow-lg">
              <span>{t("guest.bannerShort")}</span>
              <button
                type="button"
                onClick={onOpenAuth}
                className="rounded-full bg-indigo-600 px-3 py-1 text-white font-semibold hover:bg-indigo-700 transition-colors"
              >
                {t("guest.loginToSave")}
              </button>
            </div>
          )
        )}

        {followedCollaborator && (
          <div
            role="status"
            style={{ borderColor: followedCollaborator.color }}
            className="pointer-events-auto flex items-center gap-2 rounded-full bg-base-100/95 backdrop-blur-md border-2 px-3.5 py-1 text-xs font-semibold text-base-content shadow-lg"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <span
              style={{ backgroundColor: followedCollaborator.color }}
              className="w-2.5 h-2.5 rounded-full animate-pulse shrink-0"
            />
            <span>
              {t("collab.following")} {followedCollaborator.name}
            </span>
            <button
              type="button"
              onClick={onStopFollowing}
              className="btn btn-xs btn-ghost rounded-full gap-1 px-2 text-xs font-semibold"
            >
              <X className="w-3 h-3" />
              <span>{t("collab.stopFollowing")}</span>
            </button>
          </div>
        )}
      </div>

      {/* Unified bottom-center vertical stack: avoids collisions with Minimap and between banners */}
      <div className="fixed bottom-44 sm:bottom-4 left-4 right-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-40 flex flex-col items-center gap-2 pointer-events-none sm:max-w-[calc(100vw-26rem)]">
        <ToastStack toasts={toasts} onDismiss={onDismissToast} inline />

        {showConnectionBanner && (
          <div
            role="status"
            className={`pointer-events-auto flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-medium shadow-lg border ${
              collabStatus === "reconnecting"
                ? "bg-amber-50 border-amber-300 text-amber-900"
                : "bg-red-50 border-red-300 text-red-900"
            }`}
          >
            {collabStatus === "reconnecting" ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-600 shrink-0" />
                <span>{t("collab.reconnecting")}</span>
              </>
            ) : collabStatus === "revoked" ? (
              <>
                <AlertCircle className="w-3.5 h-3.5 text-red-600 shrink-0" />
                <span>{t("collab.revoked")}</span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-red-600 shrink-0" />
                <span>{t("collab.disconnected")}</span>
              </>
            )}
          </div>
        )}

        {mode === "connect" && (
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-full bg-accent text-accent-content px-4 py-1.5 text-xs font-semibold shadow-lg">
            <span>{t("connect.pill")}</span>
            <div className="inline-flex items-center rounded-full bg-black/15 p-0.5 gap-0.5">
              {arrowOptions.map(({ value, symbol, label }) => (
                <button
                  key={value}
                  type="button"
                  title={label}
                  onClick={() => onChangeDefaultArrowMode(value)}
                  className={`px-2 py-0.5 rounded-full transition-colors ${
                    defaultArrowMode === value
                      ? "bg-base-100 text-base-content shadow-xs"
                      : "hover:bg-white/15"
                  }`}
                >
                  {symbol} {label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onExitConnectMode}
              className="underline opacity-90 hover:opacity-100 ml-1"
            >
              {t("connect.quit")}
            </button>
          </div>
        )}

        {activeSelectedWire && mode !== "connect" && !isReadOnly && (
          <div
            className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-full bg-base-100 text-base-content border border-base-300 px-3 py-1.5 text-xs font-medium shadow-xl"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="inline-flex items-center gap-1">
              {arrowOptions.map(({ value, symbol, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onUpdateWireStyle(activeSelectedWire.id, { arrow_mode: value })}
                  className={`btn btn-xs rounded-full ${
                    (activeSelectedWire.arrow_mode || "end") === value
                      ? "btn-primary"
                      : "btn-ghost"
                  }`}
                >
                  {symbol} {label}
                </button>
              ))}
            </div>
            <span className="w-px h-4 bg-base-300" />
            <div className="inline-flex items-center gap-1">
              {wireStyleOptions.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => onUpdateWireStyle(activeSelectedWire.id, { style: value })}
                  className={`btn btn-xs rounded-full ${
                    (activeSelectedWire.style || activeProject?.wire_style || "curved") === value
                      ? "btn-secondary"
                      : "btn-ghost"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="w-px h-4 bg-base-300" />
            <button
              type="button"
              title={t("toolbar.customize")}
              onClick={onOpenStylePanel}
              className="btn btn-xs btn-ghost btn-circle"
            >
              <Palette className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              title={t("common.delete")}
              onClick={() => onRemoveWire(activeSelectedWire.id)}
              className="btn btn-xs btn-ghost btn-circle text-error"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {!isLocalOnly && saveStatus !== "idle" && (
        <div className="fixed bottom-14 left-3 z-30 flex items-center gap-1.5 rounded-full bg-base-100/95 backdrop-blur border border-base-300 px-3 py-1.5 text-xs font-medium shadow-md">
          {saveStatus === "saving" && (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              <span>{t("save.saving")}</span>
            </>
          )}
          {saveStatus === "saved" && (
            <>
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>{t("save.saved")}</span>
            </>
          )}
          {saveStatus === "error" && (
            <>
              <AlertCircle className="w-3.5 h-3.5 text-red-600" />
              <span className="text-red-600">{t("save.error")}</span>
            </>
          )}
        </div>
      )}
    </>
  )
}

export default CanvasOverlays
