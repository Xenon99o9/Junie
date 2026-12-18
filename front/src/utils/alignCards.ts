import type { Card } from "../types"

export type AlignAction = "left" | "center-h" | "right" | "top" | "center-v" | "bottom"
export type DistributeAction = "horizontal" | "vertical"

export type CardPositionPatch = {
  id: number
  x?: number
  y?: number
}

export function computeAlignUpdates(
  cards: Card[],
  action: AlignAction,
): { next: CardPositionPatch[]; previous: CardPositionPatch[] } {
  if (cards.length < 2) {
    return { next: [], previous: [] }
  }

  let minLeft = Infinity
  let maxRight = -Infinity
  let minTop = Infinity
  let maxBottom = -Infinity

  for (const card of cards) {
    minLeft = Math.min(minLeft, card.x - card.width / 2)
    maxRight = Math.max(maxRight, card.x + card.width / 2)
    minTop = Math.min(minTop, card.y - card.height / 2)
    maxBottom = Math.max(maxBottom, card.y + card.height / 2)
  }

  const centerX = (minLeft + maxRight) / 2
  const centerY = (minTop + maxBottom) / 2

  const next: CardPositionPatch[] = []
  const previous: CardPositionPatch[] = []

  for (const card of cards) {
    let targetX = card.x
    let targetY = card.y

    switch (action) {
      case "left":
        targetX = Math.round(minLeft + card.width / 2)
        break
      case "center-h":
        targetX = Math.round(centerX)
        break
      case "right":
        targetX = Math.round(maxRight - card.width / 2)
        break
      case "top":
        targetY = Math.round(minTop + card.height / 2)
        break
      case "center-v":
        targetY = Math.round(centerY)
        break
      case "bottom":
        targetY = Math.round(maxBottom - card.height / 2)
        break
    }

    if (targetX !== card.x || targetY !== card.y) {
      const nextPatch: CardPositionPatch = { id: card.id }
      const prevPatch: CardPositionPatch = { id: card.id }
      if (targetX !== card.x) {
        nextPatch.x = targetX
        prevPatch.x = card.x
      }
      if (targetY !== card.y) {
        nextPatch.y = targetY
        prevPatch.y = card.y
      }
      next.push(nextPatch)
      previous.push(prevPatch)
    }
  }

  return { next, previous }
}

export function computeDistributeUpdates(
  cards: Card[],
  action: DistributeAction,
): { next: CardPositionPatch[]; previous: CardPositionPatch[] } {
  if (cards.length < 3) {
    return { next: [], previous: [] }
  }

  const next: CardPositionPatch[] = []
  const previous: CardPositionPatch[] = []

  if (action === "horizontal") {
    const sorted = [...cards].sort((a, b) => a.x - b.x)
    const first = sorted[0]
    const last = sorted[sorted.length - 1]
    const startEdge = first.x - first.width / 2
    const endEdge = last.x + last.width / 2
    const totalWidths = sorted.reduce((acc, card) => acc + card.width, 0)
    const gap = (endEdge - startEdge - totalWidths) / (sorted.length - 1)

    let cursor = startEdge
    for (const card of sorted) {
      const targetX = Math.round(cursor + card.width / 2)
      cursor += card.width + gap
      if (targetX !== card.x) {
        next.push({ id: card.id, x: targetX })
        previous.push({ id: card.id, x: card.x })
      }
    }
  } else {
    const sorted = [...cards].sort((a, b) => a.y - b.y)
    const first = sorted[0]
    const last = sorted[sorted.length - 1]
    const startEdge = first.y - first.height / 2
    const endEdge = last.y + last.height / 2
    const totalHeights = sorted.reduce((acc, card) => acc + card.height, 0)
    const gap = (endEdge - startEdge - totalHeights) / (sorted.length - 1)

    let cursor = startEdge
    for (const card of sorted) {
      const targetY = Math.round(cursor + card.height / 2)
      cursor += card.height + gap
      if (targetY !== card.y) {
        next.push({ id: card.id, y: targetY })
        previous.push({ id: card.id, y: card.y })
      }
    }
  }

  return { next, previous }
}
