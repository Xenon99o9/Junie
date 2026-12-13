export function attachWindowPointerDrag(
  onMove: (event: PointerEvent) => void,
  onUp?: (event: PointerEvent) => void,
) {
  const handlePointerUp = (event: PointerEvent) => {
    window.removeEventListener("pointermove", onMove)
    window.removeEventListener("pointerup", handlePointerUp)
    onUp?.(event)
  }

  window.addEventListener("pointermove", onMove)
  window.addEventListener("pointerup", handlePointerUp)
}
