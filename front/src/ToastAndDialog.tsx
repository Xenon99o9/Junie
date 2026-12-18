import { useState, useEffect, useRef } from "react"
import { CheckCircle2, AlertCircle, Info, X } from "lucide-react"
import { useI18n } from "./i18nContext"

export type ToastItem = {
  id: number
  kind: "success" | "error" | "info"
  message: string
}

export type DialogRequest =
  | {
      kind: "confirm"
      title: string
      message: string
      confirmLabel?: string
      danger?: boolean
      onConfirm: () => void
    }
  | {
      kind: "prompt"
      title: string
      message?: string
      initialValue: string
      placeholder?: string
      confirmLabel?: string
      onConfirm: (value: string) => void
    }

export function ToastStack({
  toasts,
  onDismiss,
  inline = false,
}: {
  toasts: ToastItem[]
  onDismiss: (id: number) => void
  inline?: boolean
}) {
  const { t } = useI18n()
  if (toasts.length === 0) return null

  return (
    <div
      className={
        inline
          ? "flex flex-col gap-2 items-center pointer-events-none"
          : "fixed bottom-4 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-2 items-center pointer-events-none"
      }
    >
      {toasts.map((toast) => {
        const Icon =
          toast.kind === "success"
            ? CheckCircle2
            : toast.kind === "error"
              ? AlertCircle
              : Info
        const colorClass =
          toast.kind === "success"
            ? "bg-emerald-600 text-white"
            : toast.kind === "error"
              ? "bg-red-600 text-white"
              : "bg-slate-800 text-white"

        return (
          <div
            key={toast.id}
            role="status"
            className={`pointer-events-auto flex items-center gap-2.5 rounded-xl px-4 py-2.5 text-sm font-medium shadow-xl ${colorClass}`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              aria-label={t("toast.dismiss")}
              className="opacity-80 hover:opacity-100 ml-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}

export function DialogModal({
  dialog,
  onClose,
}: {
  dialog: DialogRequest
  onClose: () => void
}) {
  const { t } = useI18n()
  const [inputValue, setInputValue] = useState(
    dialog.kind === "prompt" ? dialog.initialValue : "",
  )
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (dialog.kind === "prompt") {
      inputRef.current?.focus()
      inputRef.current?.select()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [dialog.kind, onClose])

  const handleConfirm = () => {
    if (dialog.kind === "confirm") {
      dialog.onConfirm()
    } else {
      dialog.onConfirm(inputValue)
    }
    onClose()
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-base-100 text-base-content rounded-2xl shadow-2xl border border-base-300 w-full max-w-md p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold">{dialog.title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="btn btn-ghost btn-xs btn-circle"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {dialog.message && <p className="text-sm opacity-80">{dialog.message}</p>}

        {dialog.kind === "prompt" && (
          <input
            ref={inputRef}
            type="text"
            value={inputValue}
            placeholder={dialog.placeholder}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault()
                handleConfirm()
              }
            }}
            className="input input-bordered w-full text-sm"
          />
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">
            {t("common.cancel")}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className={`btn btn-sm ${
              dialog.kind === "confirm" && dialog.danger ? "btn-error" : "btn-primary"
            }`}
          >
            {dialog.confirmLabel || t("common.confirm")}
          </button>
        </div>
      </div>
    </div>
  )
}
