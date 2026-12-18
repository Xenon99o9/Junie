import { memo, useSyncExternalStore } from "react"
import type { CursorStore } from "./useCollabSocket"

type Props = {
  store?: CursorStore
  zoom?: number
}

const EMPTY_CURSORS: ReturnType<CursorStore["getSnapshot"]> = []
const noopSubscribe = () => () => {}
const emptySnapshot = () => EMPTY_CURSORS

const RemoteCursors = memo(({ store, zoom = 1 }: Props) => {
  const cursors = useSyncExternalStore(
    store ? store.subscribe : noopSubscribe,
    store ? store.getSnapshot : emptySnapshot,
  )

  if (cursors.length === 0) return null

  const invScale = 1 / Math.max(zoom, 0.1)

  return (
    <>
      {cursors.map((cursor) => (
        <div
          key={cursor.id}
          style={{
            left: `${cursor.x}px`,
            top: `${cursor.y}px`,
            transform: `scale(${invScale})`,
            transformOrigin: "0 0",
          }}
          className="absolute z-50 pointer-events-none transition-all duration-75"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 20 20"
            className="-translate-x-0.5 -translate-y-0.5 drop-shadow"
          >
            <path
              d="M2 2 L16 9 L10 11 L8 17 Z"
              fill={cursor.color}
              stroke="#ffffff"
              strokeWidth="1.5"
            />
          </svg>
          <span
            style={{ backgroundColor: cursor.color }}
            className="inline-block ml-3 -mt-1 px-2 py-0.5 rounded-full text-[11px] font-semibold text-white shadow whitespace-nowrap"
          >
            {cursor.name}
          </span>
        </div>
      ))}
    </>
  )
})

RemoteCursors.displayName = "RemoteCursors"

export default RemoteCursors
