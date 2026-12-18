import { useCallback, useEffect, useRef, useState } from "react"
import { History, Loader2, RotateCcw, Save, X } from "lucide-react"
import { createProjectSnapshot, fetchProjectSnapshots, restoreProjectSnapshot } from "./fetch"
import { useI18n } from "./i18nContext"
import ProjectPreview from "./ProjectPreview"
import type { ProjectRestoredPayload, ProjectSnapshotItem, Projet } from "./types"

type Props = {
  project: Projet
  canEdit: boolean
  onClose: () => void
  onRestored: (payload: ProjectRestoredPayload) => void
  onToast: (message: string, kind?: "success" | "error" | "info") => void
}

function sortSnapshots(list: ProjectSnapshotItem[]): ProjectSnapshotItem[] {
  return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at))
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

export default function VersionHistoryPanel({
  project,
  canEdit,
  onClose,
  onRestored,
  onToast,
}: Props) {
  const { t, locale } = useI18n()
  const panelRef = useRef<HTMLDivElement>(null)
  const [snapshots, setSnapshots] = useState<ProjectSnapshotItem[]>([])
  const [loading, setLoading] = useState(true)
  const [label, setLabel] = useState("")
  const [saving, setSaving] = useState(false)
  const [confirmId, setConfirmId] = useState<number | null>(null)
  const [restoringId, setRestoringId] = useState<number | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await fetchProjectSnapshots(project.id)
      setSnapshots(sortSnapshots(Array.isArray(data) ? data : []))
    } catch (err) {
      onToast(errorText(err, t("history.loadError")), "error")
    }
  }, [project.id, onToast, t])

  useEffect(() => {
    let active = true
    fetchProjectSnapshots(project.id)
      .then((data) => {
        if (active) setSnapshots(sortSnapshots(Array.isArray(data) ? data : []))
      })
      .catch((err: unknown) => {
        if (active) onToast(errorText(err, t("history.loadError")), "error")
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [project.id, onToast, t])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        if (confirmId !== null) setConfirmId(null)
        else onClose()
      }
    }
    const onPointer = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest("[data-history-toggle]")) return
      if (panelRef.current && target && !panelRef.current.contains(target)) onClose()
    }
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("pointerdown", onPointer, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("pointerdown", onPointer, true)
    }
  }, [confirmId, onClose])

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setSaving(true)
    try {
      await createProjectSnapshot(project.id, label.trim())
      setLabel("")
      onToast(t("history.saved"), "success")
      await load()
    } catch (err) {
      onToast(errorText(err, t("history.saveError")), "error")
    } finally {
      setSaving(false)
    }
  }

  const handleRestore = async (snapshotId: number) => {
    setRestoringId(snapshotId)
    try {
      const payload = await restoreProjectSnapshot(project.id, snapshotId)
      setConfirmId(null)
      onRestored(payload)
      onToast(t("history.restored"), "success")
      await load()
    } catch (err) {
      onToast(errorText(err, t("history.restoreError")), "error")
    } finally {
      setRestoringId(null)
    }
  }

  const formatDate = (iso: string) => {
    const d = new Date(iso)
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleString(locale === "en" ? "en-GB" : "fr-FR", {
          dateStyle: "medium",
          timeStyle: "short",
        })
  }

  const snapLabel = (s: ProjectSnapshotItem) =>
    s.is_auto ? t("history.auto") : s.label || t("history.untitled")

  return (
    <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("history.title")}
      className="fixed right-3 top-16 bottom-3 z-[1200] flex w-[min(24rem,calc(100vw-1.5rem))] flex-col rounded-2xl border border-base-300 bg-base-100 shadow-2xl"
    >
      <div className="flex items-center gap-2 border-b border-base-300 px-4 py-3">
        <History className="h-4 w-4 text-primary" />
        <h2 className="flex-1 text-sm font-semibold">{t("history.title")}</h2>
        <button
          type="button"
          className="btn btn-ghost btn-xs btn-square"
          onClick={onClose}
          aria-label={t("history.close")}
          title={t("history.close")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {canEdit && (
        <form onSubmit={handleSave} className="flex flex-col gap-2 border-b border-base-300 p-3">
          <input
            type="text"
            value={label}
            maxLength={120}
            onChange={(e) => setLabel(e.target.value)}
            placeholder={t("history.labelPlaceholder")}
            className="input input-sm input-bordered w-full"
          />
          <button type="submit" disabled={saving} className="btn btn-primary btn-sm gap-1.5">
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            {saving ? t("history.saving") : t("history.save")}
          </button>
        </form>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-base-content/60">
            <Loader2 className="h-4 w-4 animate-spin" /> {t("history.loading")}
          </p>
        ) : snapshots.length === 0 ? (
          <p className="text-sm text-base-content/60">{t("history.empty")}</p>
        ) : (
          snapshots.map((snap) => (
            <div key={snap.id} className="rounded-xl border border-base-300 bg-base-200/40 p-2.5">
              <div className="mb-2 h-28 overflow-hidden rounded-lg border border-base-300 bg-base-100">
                {snap.preview_cards.length > 0 ? (
                  <ProjectPreview
                    project={{
                      ...project,
                      preview_cards: snap.preview_cards,
                      preview_wires: snap.preview_wires,
                    }}
                    className="h-full w-full"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center text-xs text-base-content/50">
                    {t("history.previewEmpty")}
                  </div>
                )}
              </div>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {snap.is_auto ? (
                    <span className="badge badge-ghost badge-sm">{snapLabel(snap)}</span>
                  ) : (
                    <p className="truncate text-sm font-medium" title={snapLabel(snap)}>
                      {snapLabel(snap)}
                    </p>
                  )}
                  <p className="mt-0.5 text-xs text-base-content/60">
                    {formatDate(snap.created_at)}
                    {snap.created_by_info &&
                      ` · ${t("history.by", { name: snap.created_by_info.username })}`}
                  </p>
                  <p className="text-xs text-base-content/60">
                    {t("history.counts", { cards: snap.cards_count, wires: snap.wires_count })}
                  </p>
                </div>
                {canEdit && confirmId !== snap.id && (
                  <button
                    type="button"
                    className="btn btn-outline btn-xs shrink-0 gap-1"
                    onClick={() => setConfirmId(snap.id)}
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t("history.restore")}
                  </button>
                )}
              </div>
              {canEdit && confirmId === snap.id && (
                <div role="alertdialog" className="mt-2 rounded-lg border border-warning/50 bg-warning/10 p-2">
                  <p className="text-xs font-semibold">{t("history.restoreTitle")}</p>
                  <p className="mt-1 text-xs text-base-content/80">
                    {t("history.restoreMessage", { label: snapLabel(snap) })}
                  </p>
                  <div className="mt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs"
                      disabled={restoringId !== null}
                      onClick={() => setConfirmId(null)}
                    >
                      {t("common.cancel")}
                    </button>
                    <button
                      type="button"
                      className="btn btn-warning btn-xs"
                      disabled={restoringId !== null}
                      onClick={() => void handleRestore(snap.id)}
                    >
                      {restoringId === snap.id && <Loader2 className="h-3 w-3 animate-spin" />}
                      {t("history.restoreConfirm")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
