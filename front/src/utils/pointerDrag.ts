export function attachWindowPointerDrag(
  onMove: (event: PointerEvent) => void,
  onUp?: (event: PointerEvent) => void,
): () => void {
  let active = true

  const cleanup = () => {
    if (!active) return
    active = false
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", handleEnd)
    window.removeEventListener("pointercancel", handleEnd)
  }

  const handleEnd = (event: PointerEvent) => {
    cleanup()
    onUp?.(event)
  }

  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", handleEnd)
  window.addEventListener("pointercancel", handleEnd)

  return cleanup
}
