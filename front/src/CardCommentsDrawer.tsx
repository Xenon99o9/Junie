import { useCallback, useEffect, useRef, useState } from "react"
import { Check, Loader2, MessageSquare, RotateCcw, Send, Trash2, X } from "lucide-react"
import {
  createCardComment,
  deleteCardComment,
  fetchCardComments,
  resolveCardComment,
} from "./fetch"
import { useI18n } from "./i18nContext"
import type { CardCommentItem, ProjectRole } from "./types"

type Props = {
  cardId: number
  cardLabel: string
  currentUserId: number | null
  role: ProjectRole | undefined
  /** Bumped by the parent when a realtime comment event hits this card. */
  refreshKey: number
  onClose: () => void
  onCountChange: (cardId: number, unresolved: number) => void
  onToast: (message: string, kind?: "success" | "error" | "info") => void
}

function errorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

export default function CardCommentsDrawer({
  cardId,
  cardLabel,
  currentUserId,
  role,
  refreshKey,
  onClose,
  onCountChange,
  onToast,
}: Props) {
  const { t, locale } = useI18n()
  const drawerRef = useRef<HTMLDivElement>(null)
  const [comments, setComments] = useState<CardCommentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [draft, setDraft] = useState("")
  const [sending, setSending] = useState(false)
  const [showResolved, setShowResolved] = useState(false)
  const [busyId, setBusyId] = useState<number | null>(null)

  const apply = useCallback(
    (list: CardCommentItem[]) => {
      setComments(list)
      onCountChange(cardId, list.filter((c) => !c.resolved).length)
    },
    [cardId, onCountChange],
  )

  useEffect(() => {
    let active = true
    fetchCardComments(cardId)
      .then((data) => {
        if (active) apply(Array.isArray(data) ? data : [])
      })
      .catch((err: unknown) => {
        if (active) onToast(errorText(err, t("comments.loadError")), "error")
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [cardId, refreshKey, apply, onToast, t])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation()
        onClose()
      }
    }
    const onPointer = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null
      if (target?.closest("[data-comments-toggle]")) return
      if (drawerRef.current && target && !drawerRef.current.contains(target)) onClose()
    }
    window.addEventListener("keydown", onKey, true)
    window.addEventListener("pointerdown", onPointer, true)
    return () => {
      window.removeEventListener("keydown", onKey, true)
      window.removeEventListener("pointerdown", onPointer, true)
    }
  }, [onClose])

  const isPrivileged = role === "owner" || role === "editor"
  const canResolve = (c: CardCommentItem) => isPrivileged || c.author === currentUserId
  const canDelete = (c: CardCommentItem) => role === "owner" || c.author === currentUserId

  const submit = async () => {
    const content = draft.trim()
    if (!content || sending) return
    setSending(true)
    try {
      const created = await createCardComment(cardId, content)
      setDraft("")
      setComments((prev) => {
        const next = prev.some((c) => c.id === created.id) ? prev : [...prev, created]
        onCountChange(cardId, next.filter((c) => !c.resolved).length)
        return next
      })
    } catch (err) {
      onToast(errorText(err, t("comments.sendError")), "error")
    } finally {
      setSending(false)
    }
  }

  const toggleResolved = async (c: CardCommentItem) => {
    setBusyId(c.id)
    try {
      const updated = await resolveCardComment(cardId, c.id, !c.resolved)
      apply(comments.map((x) => (x.id === c.id ? updated : x)))
    } catch (err) {
      onToast(errorText(err, t("comments.actionError")), "error")
    } finally {
      setBusyId(null)
    }
  }

  const remove = async (c: CardCommentItem) => {
    if (!window.confirm(t("comments.deleteConfirm"))) return
    setBusyId(c.id)
    try {
      await deleteCardComment(cardId, c.id)
      apply(comments.filter((x) => x.id !== c.id))
    } catch (err) {
      onToast(errorText(err, t("comments.actionError")), "error")
    } finally {
      setBusyId(null)
    }
  }

  const formatDate = (iso: string) => {
    const d = new Date(iso)
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleString(locale === "en" ? "en-GB" : "fr-FR", {
          dateStyle: "short",
          timeStyle: "short",
        })
  }

  const unresolved = comments.filter((c) => !c.resolved)
  const resolved = comments.filter((c) => c.resolved)
  const visible = showResolved ? [...unresolved, ...resolved] : unresolved

  return (
    <div
      ref={drawerRef}
      role="dialog"
      aria-modal="true"
      aria-label={t("comments.title")}
      className="fixed right-3 top-16 bottom-3 z-[1200] flex w-[min(22rem,calc(100vw-1.5rem))] flex-col rounded-2xl border border-base-300 bg-base-100 shadow-2xl"
    >
      <div className="flex items-center gap-2 border-b border-base-300 px-4 py-3">
        <MessageSquare className="h-4 w-4 text-primary" />
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold">{t("comments.title")}</h2>
          {cardLabel && <p className="truncate text-xs text-base-content/60">{cardLabel}</p>}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-xs btn-square"
          onClick={onClose}
          aria-label={t("comments.close")}
          title={t("comments.close")}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-base-content/60">
            <Loader2 className="h-4 w-4 animate-spin" /> {t("comments.loading")}
          </p>
        ) : (
          <>
            {visible.length === 0 && (
              <p className="text-sm text-base-content/60">{t("comments.empty")}</p>
            )}
            {visible.map((c) => (
              <div
                key={c.id}
                className={`rounded-xl border border-base-300 p-2.5 ${
                  c.resolved ? "bg-base-200/30 opacity-70" : "bg-base-200/60"
                }`}
              >
                <div className="flex items-center gap-2 text-xs text-base-content/60">
                  <span className="font-semibold text-base-content">{c.author_info.username}</span>
                  <span>{formatDate(c.created_at)}</span>
                  {c.resolved && <span className="badge badge-success badge-xs">{t("comments.resolvedBadge")}</span>}
                </div>
                <p className="mt-1 whitespace-pre-wrap break-words text-sm">{c.content}</p>
                <div className="mt-1.5 flex justify-end gap-1">
                  {canResolve(c) && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs gap-1"
                      disabled={busyId === c.id}
                      onClick={() => void toggleResolved(c)}
                    >
                      {c.resolved ? <RotateCcw className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                      {c.resolved ? t("comments.reopen") : t("comments.resolve")}
                    </button>
                  )}
                  {canDelete(c) && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-xs gap-1 text-error"
                      disabled={busyId === c.id}
                      onClick={() => void remove(c)}
                    >
                      <Trash2 className="h-3 w-3" />
                      {t("comments.delete")}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {resolved.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-xs w-full"
                onClick={() => setShowResolved((v) => !v)}
              >
                {showResolved
                  ? t("comments.hideResolved")
                  : t("comments.showResolved", { count: resolved.length })}
              </button>
            )}
          </>
        )}
      </div>

      <form
        className="flex items-end gap-2 border-t border-base-300 p-3"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <textarea
          value={draft}
          rows={2}
          maxLength={2000}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault()
              void submit()
            }
          }}
          placeholder={t("comments.placeholder")}
          className="textarea textarea-bordered textarea-sm flex-1 resize-none"
        />
        <button
          type="submit"
          className="btn btn-primary btn-sm btn-square"
          disabled={sending || !draft.trim()}
          aria-label={t("comments.send")}
          title={t("comments.send")}
        >
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        </button>
      </form>
    </div>
  )
}
