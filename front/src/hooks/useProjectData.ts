import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react"
import {
  API_BASE_URL,
  apiFetchDelete,
  apiFetchGet,
  apiFetchPatchFormData,
  apiFetchPost,
  apiFetchUpdate,
  bulkUpdateCards,
  hasStoredSession,
} from "../fetch"
import { translate, type Locale } from "../i18nContext"
import type { ProjectDetailsPatch } from "../ProjectSettingsModal"
import { navigateRoute, type AppRoute } from "../router"
import { DEFAULT_THEME } from "../stickers"
import { getLocalizedTemplate, type TemplateId } from "../templates"
import type { ToastItem } from "../ToastAndDialog"
import type { ArrowMode, Card, CardType, Projet, Side, Wire } from "../types"
import { parseImportedBoardJson } from "../utils/exportBoard"
import {
  computeAlignUpdates,
  computeDistributeUpdates,
  type AlignAction,
  type DistributeAction,
} from "../utils/alignCards"
import { pickPreviousFields, useCanvasHistory } from "./useCanvasHistory"

export const GUEST_PROJECT_ID = -1
const GUEST_CANVAS_STORAGE_KEY = "junie_guest_canvas_v1"
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const ALLOWED_IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
])

function getOppositeSide(side: Side): Side {
  switch (side) {
    case "n":
      return "s"
    case "s":
      return "n"
    case "e":
      return "w"
    case "w":
      return "e"
  }
}

function measureImageDimensions(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const fallback = { width: 240, height: 180 }
    if (typeof window === "undefined" || typeof URL === "undefined") {
      resolve(fallback)
      return
    }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const nw = img.naturalWidth || fallback.width
      const nh = img.naturalHeight || fallback.height
      URL.revokeObjectURL(url)
      const maxDim = 280
      const minDim = 120
      const scale = Math.min(maxDim / nw, maxDim / nh, 1)
      const width = Math.max(minDim, Math.round(nw * scale))
      const height = Math.max(minDim, Math.round(nh * scale))
      resolve({ width, height })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(fallback)
    }
    img.src = url
  })
}

function rectsOverlap(
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
  margin = 16,
): boolean {
  return (
    Math.abs(ax - bx) < (aw + bw) / 2 + margin &&
    Math.abs(ay - by) < (ah + bh) / 2 + margin
  )
}

function findNonOverlappingY(
  cards: Card[],
  x: number,
  startY: number,
  width: number,
  height: number,
): number {
  let y = startY
  let attempts = 0
  while (
    attempts < 40 &&
    cards.some((c) => rectsOverlap(x, y, width, height, c.x, c.y, c.width, c.height, 14))
  ) {
    y += height + 24
    attempts += 1
  }
  return Math.round(y)
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result)
      } else {
        reject(new Error(translate("error.readImage")))
      }
    }
    reader.onerror = () => reject(new Error(translate("error.readImage")))
    reader.readAsDataURL(file)
  })
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl)
  return res.blob()
}

export const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback

const createDefaultGuestProject = (locale?: Locale): Projet => ({
  id: GUEST_PROJECT_ID,
  title: translate("guest.defaultProjectTitle", undefined, locale),
  description: "",
  public: false,
  theme: DEFAULT_THEME,
  background_color: "",
  background_pattern: "dots",
  wire_color: "",
  wire_style: "curved",
})

interface SavedGuestCanvas {
  project: Projet
  cards: Card[]
  wires: Wire[]
}

function loadGuestCanvas(): SavedGuestCanvas | null {
  try {
    const raw = localStorage.getItem(GUEST_CANVAS_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedGuestCanvas>
    if (
      !parsed ||
      typeof parsed.project !== "object" ||
      parsed.project === null ||
      !Array.isArray(parsed.cards) ||
      !Array.isArray(parsed.wires)
    ) {
      return null
    }
    return {
      project: { ...createDefaultGuestProject(), ...parsed.project, id: GUEST_PROJECT_ID },
      cards: parsed.cards,
      wires: parsed.wires,
    }
  } catch {
    return null
  }
}

function clearGuestCanvasStorage() {
  try {
    localStorage.removeItem(GUEST_CANVAS_STORAGE_KEY)
  } catch {
    // Ignore storage errors (private browsing / quota)
  }
}

export type PendingCloneTask = {
  token: string
  project: Projet
  cards: Card[]
  wires: Wire[]
}

type UseProjectDataOptions = {
  route: AppRoute
  locale: Locale
  isAuthenticated: boolean
  selectedIds: number[]
  defaultArrowMode: ArrowMode
  setSelectedIds: Dispatch<SetStateAction<number[]>>
  setSelectedWire: Dispatch<SetStateAction<number | null>>
  pushToast: (message: string, kind?: ToastItem["kind"]) => void
}

export function useProjectData({
  route,
  locale,
  isAuthenticated,
  selectedIds,
  defaultArrowMode,
  setSelectedIds,
  setSelectedWire,
  pushToast,
}: UseProjectDataOptions) {
  const [projects, setProjects] = useState<Projet[]>([])
  const [guestProject, setGuestProject] = useState<Projet>(() => {
    if (!hasStoredSession()) {
      const saved = loadGuestCanvas()
      if (saved) return saved.project
    }
    return createDefaultGuestProject(locale)
  })
  const [sharedProject, setSharedProject] = useState<Projet | null>(null)
  const [collabProject, setCollabProject] = useState<Projet | null>(null)
  const [pendingCloneAfterLogin, setPendingCloneAfterLogin] = useState<PendingCloneTask | null>(
    null,
  )
  const [loadedRouteKey, setLoadedRouteKey] = useState<string | null>(null)
  const [projectError, setProjectError] = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle")
  const [isCreatingProject, setIsCreatingProject] = useState(false)
  const [isImportingJson, setIsImportingJson] = useState(false)
  const inFlightSavesRef = useRef(0)
  const hadSaveErrorRef = useRef(false)
  const clipboardRef = useRef<{
    cards: Card[]
    wires: Wire[]
    pasteCount: number
    lastTargetKey: string | null
  } | null>(null)

  const [cards, setCards] = useState<Card[]>(() => {
    if (!hasStoredSession()) {
      return loadGuestCanvas()?.cards ?? []
    }
    return []
  })
  const [wires, setWires] = useState<Wire[]>(() => {
    if (!hasStoredSession()) {
      return loadGuestCanvas()?.wires ?? []
    }
    return []
  })

  const cardsRef = useRef(cards)
  const wiresRef = useRef(wires)
  useEffect(() => {
    cardsRef.current = cards
  }, [cards])
  useEffect(() => {
    wiresRef.current = wires
  }, [wires])

  const localIdCounterRef = useRef(
    (() => {
      if (hasStoredSession()) return -1
      const saved = loadGuestCanvas()
      if (!saved) return -1
      const allIds = [...saved.cards.map((c) => c.id), ...saved.wires.map((w) => w.id)]
      const minId = allIds.reduce((acc, id) => Math.min(acc, id), 0)
      return minId - 1
    })(),
  )
  const nextLocalId = useCallback(() => {
    const id = localIdCounterRef.current
    localIdCounterRef.current -= 1
    return id
  }, [])

  const sharedToken = route.kind === "shared" ? route.token : null
  const collabToken = route.kind === "collab" ? route.token : null
  const activeProjectId: number | null =
    route.kind === "project"
      ? route.projectId
      : route.kind === "guest_canvas"
        ? GUEST_PROJECT_ID
        : route.kind === "shared"
          ? (sharedProject?.id ?? null)
          : route.kind === "collab"
            ? (collabProject?.id ?? null)
            : null

  const currentLoadKey =
    route.kind === "shared"
      ? `shared:${route.token}`
      : route.kind === "collab"
        ? `collab:${route.token}`
        : route.kind === "project" && isAuthenticated
          ? `project:${route.projectId}`
          : null

  const isLoadingProject = Boolean(currentLoadKey && loadedRouteKey !== currentLoadKey)
  const isGuest = !isAuthenticated
  const isSharedView = Boolean(sharedToken && sharedProject)
  const isCollabView = Boolean(collabToken && collabProject)
  const isLocalOnly = !isCollabView && (isGuest || activeProjectId === GUEST_PROJECT_ID || isSharedView)

  const reportError = useCallback(
    (message: string) => {
      pushToast(message, "error")
    },
    [pushToast],
  )

  const trackSave = useCallback(async <T,>(promise: Promise<T>): Promise<T> => {
    inFlightSavesRef.current += 1
    setSaveStatus("saving")
    try {
      const result = await promise
      inFlightSavesRef.current = Math.max(0, inFlightSavesRef.current - 1)
      if (inFlightSavesRef.current === 0) {
        setSaveStatus(hadSaveErrorRef.current ? "error" : "saved")
        hadSaveErrorRef.current = false
      }
      return result
    } catch (error) {
      inFlightSavesRef.current = Math.max(0, inFlightSavesRef.current - 1)
      hadSaveErrorRef.current = true
      if (inFlightSavesRef.current === 0) {
        setSaveStatus("error")
        hadSaveErrorRef.current = false
      }
      throw error
    }
  }, [])

  const { undoCount, redoCount, pushHistory, clearHistory, handleUndo, handleRedo } =
    useCanvasHistory({
      isLocalOnly,
      isSharedView,
      isCollabView,
      setCards,
      setWires,
      setProjects,
      setGuestProject,
      setSharedProject,
      setCollabProject,
      setSelectedIds,
      setSelectedWire,
      trackSave,
      onError: reportError,
    })

  // Auto-save guest canvas to localStorage so F5 never loses local work
  useEffect(() => {
    if (!isGuest || isSharedView || isCollabView) return
    if (cards.length === 0 && wires.length === 0) {
      clearGuestCanvasStorage()
      return
    }
    try {
      const payload: SavedGuestCanvas = { project: guestProject, cards, wires }
      localStorage.setItem(GUEST_CANVAS_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // Ignore quota / storage errors
    }
  }, [isGuest, isSharedView, isCollabView, guestProject, cards, wires])

  // Warn before unloading a shared project that has unsaved local edits
  useEffect(() => {
    if (!isSharedView || undoCount === 0) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [isSharedView, undoCount])

  const loadProjects = useCallback(async () => {
    try {
      const data: Projet[] = await apiFetchGet("projects/")
      setProjects(data)
      setProjectError(null)
    } catch (error) {
      setProjectError(getErrorMessage(error, translate("error.loadProjects", undefined, locale)))
    }
  }, [locale])

  useEffect(() => {
    if (!isAuthenticated) return
    let active = true

    apiFetchGet("projects/")
      .then((data: Projet[]) => {
        if (active) {
          setProjects(data)
          setProjectError(null)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setProjectError(
            getErrorMessage(error, translate("error.loadProjects", undefined, locale)),
          )
        }
      })

    return () => {
      active = false
    }
  }, [isAuthenticated, locale])

  useEffect(() => {
    if (!sharedToken) return
    let active = true

    fetch(`${API_BASE_URL}shared/${sharedToken}/`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(translate("error.sharedInvalid", undefined, locale))
        }
        return (await res.json()) as { project: Projet; cards: Card[]; wires: Wire[] }
      })
      .then((data) => {
        if (!active) return
        setSharedProject(data.project)
        setCards(data.cards)
        setWires(data.wires)
        setProjectError(null)
        setLoadedRouteKey(`shared:${sharedToken}`)
      })
      .catch((error: unknown) => {
        if (active) {
          setProjectError(getErrorMessage(error, translate("error.sharedLoad", undefined, locale)))
          navigateRoute({ kind: "dashboard", tab: "accueil" }, locale, true)
        }
      })

    return () => {
      active = false
    }
  }, [sharedToken, locale])

  useEffect(() => {
    if (!collabToken) return
    let active = true

    fetch(`${API_BASE_URL}collab/${collabToken}/`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(translate("error.collabInvalid", undefined, locale))
        }
        return (await res.json()) as { project: Projet; cards: Card[]; wires: Wire[] }
      })
      .then((data) => {
        if (!active) return
        setCollabProject(data.project)
        setCards(data.cards)
        setWires(data.wires)
        setProjectError(null)
        setLoadedRouteKey(`collab:${collabToken}`)
      })
      .catch((error: unknown) => {
        if (active) {
          setProjectError(
            getErrorMessage(error, translate("error.collabLoad", undefined, locale)),
          )
          navigateRoute({ kind: "dashboard", tab: "accueil" }, locale, true)
        }
      })

    return () => {
      active = false
    }
  }, [collabToken, locale])

  useEffect(() => {
    if (!isAuthenticated || route.kind !== "project") return
    const targetProjectId = route.projectId
    let active = true

    Promise.all([
      apiFetchGet(`wires/?project=${targetProjectId}`),
      apiFetchGet(`cards/?project=${targetProjectId}`),
    ])
      .then(([wiresData, cardsData]: [Wire[], Card[]]) => {
        if (!active) return
        setWires(wiresData)
        setCards(cardsData)
        setLoadedRouteKey(`project:${targetProjectId}`)
      })
      .catch((error: unknown) => {
        if (active) {
          reportError(getErrorMessage(error, translate("error.loadProject", undefined, locale)))
          setLoadedRouteKey(`project:${targetProjectId}`)
        }
      })

    return () => {
      active = false
    }
  }, [isAuthenticated, route, reportError, locale])

  const resetSessionData = useCallback(() => {
    setProjects([])
    setCards([])
    setWires([])
    setSelectedIds([])
    setSelectedWire(null)
    clearHistory()
  }, [setSelectedIds, setSelectedWire, clearHistory])

  const clearRemoteProjectView = useCallback(() => {
    setSharedProject(null)
    setCollabProject(null)
    setCards([])
    setWires([])
  }, [])

  const openProject = useCallback(
    (projectId: number) => {
      if (projectId !== activeProjectId) {
        if (projectId >= 0) {
          setCards([])
          setWires([])
        }
        setSelectedIds([])
        setSelectedWire(null)
        clearHistory()
      }
      navigateRoute(
        projectId === GUEST_PROJECT_ID
          ? { kind: "guest_canvas" }
          : { kind: "project", projectId },
        locale,
      )
    },
    [activeProjectId, locale, setSelectedIds, setSelectedWire, clearHistory],
  )

  const createProject = useCallback(
    async (title?: string, templateId: TemplateId = "blank") => {
      const template = getLocalizedTemplate(templateId, locale)

      if (isGuest) {
        const unsavedSuffix = translate("guest.unsavedSuffix", undefined, locale)
        const nextTitle = (title ?? "").trim() || `${template.defaultTitle} (${unsavedSuffix})`
        setGuestProject({
          ...createDefaultGuestProject(locale),
          title: nextTitle,
          theme: template.theme,
          background_pattern: template.background_pattern,
          wire_style: template.wire_style,
        })
        const tempToLocal = new globalThis.Map<number, number>()
        const newCards: Card[] = template.cards.map((spec) => {
          const id = nextLocalId()
          tempToLocal.set(spec.tempId, id)
          const { tempId: _ignored, ...rest } = spec
          return { id, project: GUEST_PROJECT_ID, ...rest }
        })
        const newWires: Wire[] = template.wires
          .map((w) => {
            const fromId = tempToLocal.get(w.fromTempId)
            const toId = tempToLocal.get(w.toTempId)
            if (!fromId || !toId) return null
            const wireObj: Wire = {
              id: nextLocalId(),
              project: GUEST_PROJECT_ID,
              fromId,
              fromSide: w.fromSide,
              toId,
              toSide: w.toSide,
              label: w.label || "",
              arrow_mode: w.arrow_mode || "end",
              style: w.style ?? "",
              color: w.color || "",
            }
            return wireObj
          })
          .filter((w): w is NonNullable<typeof w> => w !== null)

        setCards(newCards)
        setWires(newWires)
        setSelectedIds([])
        setSelectedWire(null)
        clearHistory()
        navigateRoute({ kind: "guest_canvas" }, locale)
        return
      }

      const nextTitle =
        (title ?? "").trim() ||
        (templateId === "blank"
          ? translate("projects.defaultNameNumbered", { n: projects.length + 1 }, locale)
          : `${template.defaultTitle} ${projects.length + 1}`)
      setIsCreatingProject(true)
      try {
        const created: Projet = await apiFetchPost("projects/", {
          title: nextTitle,
          description: "",
          public: false,
          theme: template.theme,
          background_pattern: template.background_pattern,
          wire_style: template.wire_style,
        })
        setProjects((prev) => [created, ...prev])
        setProjectError(null)

        if (template.cards.length > 0) {
          const tempToSaved = new globalThis.Map<number, number>()
          const savedCards: Card[] = []
          for (const spec of template.cards) {
            const { tempId, ...rest } = spec
            const saved: Card = await apiFetchPost("cards/", {
              project: created.id,
              ...rest,
            })
            tempToSaved.set(tempId, saved.id)
            savedCards.push(saved)
          }
          const savedWires: Wire[] = []
          for (const w of template.wires) {
            const fromId = tempToSaved.get(w.fromTempId)
            const toId = tempToSaved.get(w.toTempId)
            if (fromId && toId) {
              const saved: Wire = await apiFetchPost("wires/", {
                project: created.id,
                fromId,
                fromSide: w.fromSide,
                toId,
                toSide: w.toSide,
                label: w.label || "",
                arrow_mode: w.arrow_mode || "end",
                style: w.style || "",
                color: w.color || "",
              })
              savedWires.push(saved)
            }
          }
          setCards(savedCards)
          setWires(savedWires)
        }

        openProject(created.id)
      } catch (error) {
        setProjectError(getErrorMessage(error, translate("error.createProject", undefined, locale)))
      } finally {
        setIsCreatingProject(false)
      }
    },
    [isGuest, projects.length, openProject, locale, nextLocalId, setSelectedIds, setSelectedWire, clearHistory],
  )

  const renameProject = useCallback(
    async (projectId: number, title: string) => {
      const trimmed = title.trim()
      if (!trimmed) return
      if (isGuest || projectId === GUEST_PROJECT_ID) {
        setGuestProject((prev) => ({ ...prev, title: trimmed }))
        return
      }
      try {
        const updated: Projet = await apiFetchUpdate("projects", projectId, { title: trimmed })
        setProjects((prev) => prev.map((p) => (p.id === projectId ? updated : p)))
        setProjectError(null)
      } catch (error) {
        setProjectError(getErrorMessage(error, translate("error.renameProject", undefined, locale)))
      }
    },
    [isGuest, locale],
  )

  const updateProjectDetails = useCallback(
    async (projectId: number, patch: ProjectDetailsPatch) => {
      if (isGuest || projectId === GUEST_PROJECT_ID) {
        setGuestProject((prev) => ({
          ...prev,
          title: patch.title ?? prev.title,
          description: patch.description !== undefined ? patch.description : prev.description,
          theme: patch.theme ?? prev.theme,
          background_pattern: patch.background_pattern ?? prev.background_pattern,
          background_color:
            patch.background_color !== undefined ? patch.background_color : prev.background_color,
        }))
        return
      }
      try {
        const updated: Projet = await apiFetchUpdate("projects", projectId, patch)
        setProjects((prev) => prev.map((p) => (p.id === projectId ? updated : p)))
        setProjectError(null)
      } catch (error) {
        setProjectError(getErrorMessage(error, translate("error.updateProject", undefined, locale)))
      }
    },
    [isGuest, locale],
  )

  const toggleProjectPublic = useCallback(
    async (projectId: number, nextPublic: boolean) => {
      if (isGuest || projectId === GUEST_PROJECT_ID) return
      try {
        const updated: Projet = await apiFetchUpdate("projects", projectId, {
          public: nextPublic,
        })
        setProjects((prev) => prev.map((p) => (p.id === projectId ? updated : p)))
        setProjectError(null)
      } catch (error) {
        setProjectError(
          getErrorMessage(error, translate("error.togglePublic", undefined, locale)),
        )
      }
    },
    [isGuest, locale],
  )

  const copyPublicProject = useCallback(
    async (projectId: number) => {
      try {
        const copied = (await apiFetchPost(`projects/${projectId}/copy/`, {})) as {
          project: Projet
          cards: Card[]
          wires: Wire[]
        }
        setProjects((prev) => [copied.project, ...prev])
        setCards(copied.cards)
        setWires(copied.wires)
        setLoadedRouteKey(`project:${copied.project.id}`)
        navigateRoute({ kind: "project", projectId: copied.project.id }, locale)
        setProjectError(null)
      } catch (error) {
        setProjectError(
          getErrorMessage(error, translate("error.copyPublicProject", undefined, locale)),
        )
      }
    },
    [locale],
  )

  const deleteProject = useCallback(
    async (projectId: number) => {
      if (isGuest || projectId === GUEST_PROJECT_ID) {
        clearGuestCanvasStorage()
        setGuestProject(createDefaultGuestProject(locale))
        setCards([])
        setWires([])
        clearHistory()
        return
      }
      try {
        await apiFetchDelete("projects", projectId)
        setProjects((prev) => prev.filter((p) => p.id !== projectId))
        if (activeProjectId === projectId) {
          setCards([])
          setWires([])
          navigateRoute({ kind: "dashboard", tab: "projets" }, locale)
        }
        setProjectError(null)
      } catch (error) {
        setProjectError(getErrorMessage(error, translate("error.deleteProject", undefined, locale)))
      }
    },
    [isGuest, activeProjectId, locale, clearHistory],
  )

  const removeWire = useCallback(
    async (id: number) => {
      const targetWire = wiresRef.current.find((wire) => wire.id === id)
      if (isLocalOnly) {
        setWires((prevWires) => prevWires.filter((wire) => wire.id !== id))
        setSelectedWire((selectedId) => (selectedId === id ? null : selectedId))
        if (targetWire) {
          pushHistory({ target: "wire_delete", wire: targetWire })
        }
        return
      }
      try {
        await trackSave(apiFetchDelete("wires", id))
        setWires((prevWires) => prevWires.filter((wire) => wire.id !== id))
        setSelectedWire((selectedId) => (selectedId === id ? null : selectedId))
        if (targetWire) {
          pushHistory({ target: "wire_delete", wire: targetWire })
        }
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.deleteWire", undefined, locale)))
      }
    },
    [isLocalOnly, setSelectedWire, pushHistory, trackSave, reportError, locale],
  )

  const patchCardLocal = useCallback((id: number, patch: Partial<Card>) => {
    setCards((prevCards) =>
      prevCards.map((card) => (card.id === id ? { ...card, ...patch } : card)),
    )
  }, [])

  const saveCardPatch = useCallback(
    (id: number, patch: Partial<Card>) => {
      if (isLocalOnly) return
      void trackSave(apiFetchUpdate("cards", id, patch)).catch((error: unknown) => {
        reportError(getErrorMessage(error, translate("error.updateCard", undefined, locale)))
      })
    },
    [isLocalOnly, trackSave, reportError, locale],
  )

  const updateCardsPositions = useCallback((positions: { id: number; x: number; y: number }[]) => {
    const byId = new globalThis.Map(positions.map((p) => [p.id, p]))
    setCards((prevCards) =>
      prevCards.map((card) => {
        const next = byId.get(card.id)
        return next ? { ...card, x: next.x, y: next.y } : card
      }),
    )
  }, [])

  const saveCardsPositions = useCallback(
    (
      nextPositions: { id: number; x: number; y: number }[],
      previousPositions: { id: number; x: number; y: number }[],
    ) => {
      if (nextPositions.length > 1) {
        // Déplacement groupé (multi-sélection / cadre) : un seul appel bulk + une seule entrée d'historique
        pushHistory({
          target: "cards_bulk_update",
          previous: previousPositions,
          next: nextPositions,
        })
        if (!isLocalOnly) {
          void trackSave(bulkUpdateCards(nextPositions)).catch((error: unknown) => {
            reportError(getErrorMessage(error, translate("error.bulkUpdateCards", undefined, locale)))
          })
        }
        return
      }
      pushHistory({
        target: "cards_move",
        previous: previousPositions,
        next: nextPositions,
      })
      for (const pos of nextPositions) {
        saveCardPatch(pos.id, { x: pos.x, y: pos.y })
      }
    },
    [pushHistory, saveCardPatch, isLocalOnly, trackSave, reportError, locale],
  )

  const updateCardText = useCallback(
    (id: number, text: string) => patchCardLocal(id, { text }),
    [patchCardLocal],
  )

  const saveCardText = useCallback(
    (id: number, text: string, previousText?: string) => {
      if (previousText !== undefined) {
        pushHistory({ target: "card", id, previous: { text: previousText }, next: { text } })
      }
      saveCardPatch(id, { text })
    },
    [pushHistory, saveCardPatch],
  )

  const uploadCardImage = useCallback(
    async (id: number, file: File) => {
      if (isLocalOnly) {
        if (file.size > MAX_IMAGE_BYTES) {
          reportError(translate("error.imageTooLarge", undefined, locale))
          return
        }
        try {
          const dataUrl = await readFileAsDataUrl(file)
          patchCardLocal(id, { image: dataUrl, image_url: null })
        } catch (error) {
          reportError(getErrorMessage(error, translate("error.readImageGeneric", undefined, locale)))
        }
        return
      }
      const formData = new FormData()
      formData.append("image", file)
      try {
        const updated: Card = await trackSave(apiFetchPatchFormData("cards", id, formData))
        setCards((prevCards) => prevCards.map((card) => (card.id === id ? updated : card)))
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.uploadImage", undefined, locale)))
      }
    },
    [isLocalOnly, patchCardLocal, trackSave, reportError, locale],
  )

  const saveCardImageUrl = useCallback(
    (id: number, imageUrl: string) => {
      patchCardLocal(id, { image_url: imageUrl || null, image: null })
      saveCardPatch(id, { image_url: imageUrl || null, image: null })
    },
    [patchCardLocal, saveCardPatch],
  )

  const previewCardStyle = useCallback(
    (id: number, patch: Partial<Card>) => {
      patchCardLocal(id, patch)
    },
    [patchCardLocal],
  )

  const commitCardStyle = useCallback(
    (id: number, patch: Partial<Card>, previous: Partial<Card>) => {
      pushHistory({ target: "card", id, previous, next: patch })
      patchCardLocal(id, patch)
      saveCardPatch(id, patch)
    },
    [pushHistory, patchCardLocal, saveCardPatch],
  )

  const updateCardStyle = useCallback(
    (id: number, patch: Partial<Card>) => {
      const current = cardsRef.current.find((c) => c.id === id)
      if (current) {
        pushHistory({
          target: "card",
          id,
          previous: pickPreviousFields(current, patch),
          next: patch,
        })
      }
      patchCardLocal(id, patch)
      saveCardPatch(id, patch)
    },
    [pushHistory, patchCardLocal, saveCardPatch],
  )

  const previewCardsBulk = useCallback((ids: number[], patch: Partial<Card>) => {
    const idSet = new Set(ids)
    setCards((prevCards) =>
      prevCards.map((card) => (idSet.has(card.id) ? { ...card, ...patch } : card)),
    )
  }, [])

  const commitCardsBulk = useCallback(
    (
      updates: Array<{ id: number } & Partial<Card>>,
      previous: Array<{ id: number } & Partial<Card>>,
    ) => {
      if (updates.length === 0) return
      pushHistory({
        target: "cards_bulk_update",
        previous,
        next: updates,
      })
      const byId = new globalThis.Map(updates.map((u) => [u.id, u]))
      setCards((prevCards) =>
        prevCards.map((card) => {
          const patch = byId.get(card.id)
          return patch ? { ...card, ...patch } : card
        }),
      )
      if (!isLocalOnly) {
        void trackSave(bulkUpdateCards(updates)).catch((error: unknown) => {
          reportError(getErrorMessage(error, translate("error.bulkUpdateCards", undefined, locale)))
        })
      }
    },
    [pushHistory, isLocalOnly, trackSave, reportError, locale],
  )

  const updateCardsStyleBulk = useCallback(
    (ids: number[], patch: Partial<Card>) => {
      if (ids.length === 0) return
      const idSet = new Set(ids)
      const targets = cardsRef.current.filter((c) => idSet.has(c.id))
      if (targets.length === 0) return
      const previous = targets.map((c) => ({ id: c.id, ...pickPreviousFields(c, patch) }))
      const next = targets.map((c) => ({ id: c.id, ...patch }))
      commitCardsBulk(next, previous)
    },
    [commitCardsBulk],
  )

  const alignSelectedCards = useCallback(
    (action: AlignAction) => {
      const targets = cardsRef.current.filter((c) => selectedIds.includes(c.id))
      const { next, previous } = computeAlignUpdates(targets, action)
      if (next.length > 0) {
        commitCardsBulk(next, previous)
      }
    },
    [selectedIds, commitCardsBulk],
  )

  const distributeSelectedCards = useCallback(
    (action: DistributeAction) => {
      const targets = cardsRef.current.filter((c) => selectedIds.includes(c.id))
      const { next, previous } = computeDistributeUpdates(targets, action)
      if (next.length > 0) {
        commitCardsBulk(next, previous)
      }
    },
    [selectedIds, commitCardsBulk],
  )

  const updateProjectStyle = useCallback(
    (patch: Partial<Projet>) => {
      if (activeProjectId === null) return
      if (isSharedView && sharedProject) {
        pushHistory({
          target: "project",
          id: sharedProject.id,
          previous: pickPreviousFields(sharedProject, patch),
          next: patch,
        })
        setSharedProject((prev) => (prev ? { ...prev, ...patch } : prev))
        return
      }
      if (isLocalOnly) {
        pushHistory({
          target: "project",
          id: activeProjectId,
          previous: pickPreviousFields(guestProject, patch),
          next: patch,
        })
        setGuestProject((prev) => ({ ...prev, ...patch }))
        return
      }
      const current =
        isCollabView && collabProject
          ? collabProject
          : projects.find((p) => p.id === activeProjectId)
      if (current) {
        pushHistory({
          target: "project",
          id: activeProjectId,
          previous: pickPreviousFields(current, patch),
          next: patch,
        })
      }
      if (isCollabView) {
        setCollabProject((prev) => (prev ? { ...prev, ...patch } : prev))
      } else {
        setProjects((prev) =>
          prev.map((p) => (p.id === activeProjectId ? { ...p, ...patch } : p)),
        )
      }
      void trackSave(apiFetchUpdate("projects", activeProjectId, patch))
        .then(() => setProjectError(null))
        .catch((error: unknown) => {
          reportError(
            getErrorMessage(error, translate("error.updateProjectStyle", undefined, locale)),
          )
        })
    },
    [
      activeProjectId,
      isSharedView,
      sharedProject,
      isLocalOnly,
      guestProject,
      isCollabView,
      collabProject,
      projects,
      pushHistory,
      trackSave,
      reportError,
      locale,
    ],
  )

  const previewWireStyle = useCallback((id: number, patch: Partial<Wire>) => {
    setWires((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)))
  }, [])

  const commitWireStyle = useCallback(
    (id: number, patch: Partial<Wire>, previous: Partial<Wire>) => {
      pushHistory({ target: "wire", id, previous, next: patch })
      setWires((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)))
      if (isLocalOnly) return
      void trackSave(apiFetchUpdate("wires", id, patch)).catch((error: unknown) => {
        reportError(getErrorMessage(error, translate("error.updateWire", undefined, locale)))
      })
    },
    [pushHistory, isLocalOnly, trackSave, reportError, locale],
  )

  const updateWireStyle = useCallback(
    (id: number, patch: Partial<Wire>) => {
      const current = wiresRef.current.find((w) => w.id === id)
      if (current) {
        pushHistory({
          target: "wire",
          id,
          previous: pickPreviousFields(current, patch),
          next: patch,
        })
      }
      setWires((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)))
      if (isLocalOnly) return
      void trackSave(apiFetchUpdate("wires", id, patch)).catch((error: unknown) => {
        reportError(getErrorMessage(error, translate("error.updateWire", undefined, locale)))
      })
    },
    [pushHistory, isLocalOnly, trackSave, reportError, locale],
  )

  const addSticker = useCallback(
    async (stickerId: string, defaultColor: string, coords?: { x: number; y: number }) => {
      if (activeProjectId === null) return
      const payload = {
        project: activeProjectId,
        card_type: "sticker" as const,
        sticker_name: stickerId,
        background_color: defaultColor,
        text: "",
        x: coords?.x ?? 0,
        y: coords?.y ?? 0,
        width: 96,
        height: 96,
        index: 15,
      }
      if (isLocalOnly) {
        const localCard: Card = { id: nextLocalId(), ...payload }
        setCards((prevCards) => [localCard, ...prevCards])
        setSelectedIds([localCard.id])
        pushHistory({ target: "card_create", card: localCard })
        return
      }
      try {
        const savedCard: Card = await trackSave(apiFetchPost("cards/", payload))
        setCards((prevCards) =>
          prevCards.some((c) => c.id === savedCard.id) ? prevCards : [savedCard, ...prevCards],
        )
        setSelectedIds([savedCard.id])
        pushHistory({ target: "card_create", card: savedCard })
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.addSticker", undefined, locale)))
      }
    },
    [activeProjectId, isLocalOnly, nextLocalId, setSelectedIds, pushHistory, trackSave, reportError, locale],
  )

  const updateCardPositionAndSize = useCallback(
    (id: number, x: number, y: number, width: number, height: number) =>
      patchCardLocal(id, { x, y, width, height }),
    [patchCardLocal],
  )

  const saveCardPositionAndSize = useCallback(
    (
      id: number,
      x: number,
      y: number,
      width: number,
      height: number,
      previous?: { x: number; y: number; width: number; height: number },
    ) => {
      if (previous) {
        pushHistory({ target: "card", id, previous, next: { x, y, width, height } })
      }
      saveCardPatch(id, { x, y, width, height })
    },
    [pushHistory, saveCardPatch],
  )

  const addCard = useCallback(
    async (cardType: CardType = "text", position?: { x: number; y: number }) => {
      if (activeProjectId === null) return
      const isImageCard = cardType === "image" || cardType === "image_text"
      const isFrame = cardType === "frame"
      const defaultCard = {
        project: activeProjectId,
        card_type: cardType,
        text: cardType === "image"
          ? ""
          : translate(isFrame ? "card.defaultFrameTitle" : "card.defaultText", undefined, locale),
        x: position?.x ?? 0,
        y: position?.y ?? 0,
        width: isFrame ? 340 : isImageCard ? 220 : 120,
        height: isFrame ? 440 : cardType === "image_text" ? 220 : isImageCard ? 160 : 100,
        index: isFrame ? -10 : 10,
        ...(isFrame
          ? { background_color: "#94a3b8", border_color: "#64748b", border_width: 2, border_radius: 16, shadow: "none" as const }
          : {}),
      }

      if (isLocalOnly) {
        const localCard: Card = { id: nextLocalId(), ...defaultCard }
        setCards((prevCards) => [localCard, ...prevCards])
        pushHistory({ target: "card_create", card: localCard })
        return
      }

      try {
        const savedCard: Card = await trackSave(apiFetchPost("cards/", defaultCard))
        setCards((prevCards) =>
          prevCards.some((c) => c.id === savedCard.id) ? prevCards : [savedCard, ...prevCards],
        )
        pushHistory({ target: "card_create", card: savedCard })
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.saveCard", undefined, locale)))
      }
    },
    [activeProjectId, isLocalOnly, nextLocalId, pushHistory, trackSave, reportError, locale],
  )

  const addCardAt = useCallback(
    (cardType: CardType, x: number, y: number) => {
      void addCard(cardType, { x, y })
    },
    [addCard],
  )

  const changeCardZIndex = useCallback(
    (id: number, delta: number) => {
      const target = cardsRef.current.find((card) => card.id === id)
      if (!target) return
      const isFrameCard = target.card_type === "frame"
      const nextIndex = isFrameCard
        ? Math.min(-1, Math.max(-1000, target.index + delta))
        : Math.max(1, target.index + delta)
      if (nextIndex === target.index) return
      pushHistory({
        target: "card",
        id,
        previous: { index: target.index },
        next: { index: nextIndex },
      })
      patchCardLocal(id, { index: nextIndex })
      saveCardPatch(id, { index: nextIndex })
    },
    [pushHistory, patchCardLocal, saveCardPatch],
  )

  const duplicateSelectedCards = useCallback(async () => {
    if (activeProjectId === null || selectedIds.length === 0) return
    const sources = cardsRef.current.filter((c) => selectedIds.includes(c.id))
    if (sources.length === 0) return

    const createdIds: number[] = []
    for (const src of sources) {
      const payload = {
        project: activeProjectId,
        card_type: src.card_type || "text",
        text: src.text || "",
        image_url: src.image_url || null,
        sticker_name: src.sticker_name || "",
        background_color: src.background_color || "",
        text_color: src.text_color || "",
        border_color: src.border_color || "",
        border_width: src.border_width ?? 2,
        border_radius: src.border_radius ?? 12,
        shape: src.shape || "rect",
        shadow: src.shadow || "md",
        text_align: src.text_align || "center",
        font_family: src.font_family || "sans",
        font_size: src.font_size ?? 16,
        font_bold: Boolean(src.font_bold),
        font_italic: Boolean(src.font_italic),
        font_underline: Boolean(src.font_underline),
        opacity: src.opacity ?? 1,
        x: src.x + 24,
        y: src.y + 24,
        width: src.width,
        height: src.height,
        index: src.index + 1,
      }
      if (isLocalOnly) {
        const localCard: Card = { id: nextLocalId(), ...payload }
        setCards((prev) => [localCard, ...prev])
        pushHistory({ target: "card_create", card: localCard })
        createdIds.push(localCard.id)
      } else {
        try {
          const saved: Card = await trackSave(apiFetchPost("cards/", payload))
          setCards((prev) => (prev.some((c) => c.id === saved.id) ? prev : [saved, ...prev]))
          pushHistory({ target: "card_create", card: saved })
          createdIds.push(saved.id)
        } catch (error) {
          reportError(getErrorMessage(error, translate("error.duplicateCards", undefined, locale)))
        }
      }
    }
    if (createdIds.length > 0) {
      setSelectedIds(createdIds)
    }
  }, [activeProjectId, selectedIds, isLocalOnly, nextLocalId, setSelectedIds, pushHistory, trackSave, reportError, locale])

  const removeCard = useCallback(
    async (id: number) => {
      const targetCard = cardsRef.current.find((card) => card.id === id)
      const attachedWires = wiresRef.current.filter(
        (wire) => wire.fromId === id || wire.toId === id,
      )
      if (isLocalOnly) {
        setCards((prevCards) => prevCards.filter((card) => card.id !== id))
        setSelectedIds((ids) => ids.filter((item) => item !== id))
        setSelectedWire((currentWireId) =>
          attachedWires.some((w) => w.id === currentWireId) ? null : currentWireId,
        )
        setWires((prevWires) => prevWires.filter((wire) => wire.fromId !== id && wire.toId !== id))
        if (targetCard) {
          pushHistory({ target: "card_delete", card: targetCard, wires: attachedWires })
        }
        return
      }
      try {
        await trackSave(apiFetchDelete("cards", id))
        setCards((prevCards) => prevCards.filter((card) => card.id !== id))
        setSelectedIds((ids) => ids.filter((item) => item !== id))
        setSelectedWire((currentWireId) =>
          attachedWires.some((w) => w.id === currentWireId) ? null : currentWireId,
        )
        // Backend cascades wire deletion; update local state without redundant DELETE requests
        setWires((prevWires) => prevWires.filter((wire) => wire.fromId !== id && wire.toId !== id))
        if (targetCard) {
          pushHistory({ target: "card_delete", card: targetCard, wires: attachedWires })
        }
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.deleteCard", undefined, locale)))
      }
    },
    [isLocalOnly, setSelectedIds, setSelectedWire, pushHistory, trackSave, reportError, locale],
  )

  const addWire = useCallback(
    async (fromId: number, fromSide: Side, toId: number, toSide: Side) => {
      if (activeProjectId === null) return
      const duplicate = wiresRef.current.some(
        (wire) =>
          (wire.fromId === fromId &&
            wire.fromSide === fromSide &&
            wire.toId === toId &&
            wire.toSide === toSide) ||
          (wire.fromId === toId &&
            wire.fromSide === toSide &&
            wire.toId === fromId &&
            wire.toSide === fromSide),
      )
      if (duplicate) return

      const payload = {
        project: activeProjectId,
        fromId,
        fromSide,
        toId,
        toSide,
        arrow_mode: defaultArrowMode,
      }
      if (isLocalOnly) {
        const localWire: Wire = { id: nextLocalId(), ...payload }
        setWires((prevWires) => [...prevWires, localWire])
        pushHistory({ target: "wire_create", wire: localWire })
        return
      }

      try {
        const savedWire: Wire = await trackSave(apiFetchPost("wires/", payload))
        setWires((prevWires) =>
          prevWires.some((w) => w.id === savedWire.id) ? prevWires : [...prevWires, savedWire],
        )
        pushHistory({ target: "wire_create", wire: savedWire })
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.saveWire", undefined, locale)))
      }
    },
    [activeProjectId, defaultArrowMode, isLocalOnly, nextLocalId, pushHistory, trackSave, reportError, locale],
  )

  const copySelectedCards = useCallback(() => {
    if (selectedIds.length === 0) return
    const idSet = new Set(selectedIds)
    const copiedCards = cardsRef.current.filter((c) => idSet.has(c.id))
    if (copiedCards.length === 0) return
    const copiedWires = wiresRef.current.filter(
      (w) => idSet.has(w.fromId) && idSet.has(w.toId),
    )
    clipboardRef.current = {
      cards: copiedCards.map((c) => ({ ...c })),
      wires: copiedWires.map((w) => ({ ...w })),
      pasteCount: 0,
      lastTargetKey: null,
    }
    pushToast(translate("toast.cardsCopied", { count: copiedCards.length }, locale), "info")
  }, [selectedIds, pushToast, locale])

  const hasClipboardCards = useCallback(() => {
    return Boolean(clipboardRef.current && clipboardRef.current.cards.length > 0)
  }, [])

  const pasteClipboard = useCallback(
    async (targetWorldPos?: { x: number; y: number } | null) => {
      const clip = clipboardRef.current
      if (!clip || clip.cards.length === 0 || activeProjectId === null) return

      const targetKey = targetWorldPos
        ? `${Math.round(targetWorldPos.x)},${Math.round(targetWorldPos.y)}`
        : null
      const sameTarget = targetKey !== null && targetKey === clip.lastTargetKey
      if (targetWorldPos && !sameTarget) {
        clip.pasteCount = 1
        clip.lastTargetKey = targetKey
      } else {
        clip.pasteCount += 1
        clip.lastTargetKey = targetKey
      }

      let minX = Infinity
      let maxX = -Infinity
      let minY = Infinity
      let maxY = -Infinity
      for (const c of clip.cards) {
        minX = Math.min(minX, c.x - c.width / 2)
        maxX = Math.max(maxX, c.x + c.width / 2)
        minY = Math.min(minY, c.y - c.height / 2)
        maxY = Math.max(maxY, c.y + c.height / 2)
      }
      const centerX = (minX + maxX) / 2
      const centerY = (minY + maxY) / 2

      const dx = targetWorldPos
        ? Math.round(targetWorldPos.x - centerX + (sameTarget ? (clip.pasteCount - 1) * 30 : 0))
        : 30 * clip.pasteCount
      const dy = targetWorldPos
        ? Math.round(targetWorldPos.y - centerY + (sameTarget ? (clip.pasteCount - 1) * 30 : 0))
        : 30 * clip.pasteCount

      const idMap = new globalThis.Map<number, number>()
      const createdCards: Card[] = []
      const createdWires: Wire[] = []

      const executePaste = async () => {
        for (const src of clip.cards) {
          const payload = {
            project: activeProjectId,
            card_type: src.card_type || "text",
            text: src.text || "",
            image_url: src.image_url || null,
            sticker_name: src.sticker_name || "",
            background_color: src.background_color || "",
            text_color: src.text_color || "",
            border_color: src.border_color || "",
            border_width: src.border_width ?? 2,
            border_radius: src.border_radius ?? 12,
            shape: src.shape || "rect",
            shadow: src.shadow || "md",
            text_align: src.text_align || "center",
            font_family: src.font_family || "sans",
            font_size: src.font_size ?? 16,
            font_bold: Boolean(src.font_bold),
            font_italic: Boolean(src.font_italic),
            font_underline: Boolean(src.font_underline),
            opacity: src.opacity ?? 1,
            x: Math.round(src.x + dx),
            y: Math.round(src.y + dy),
            width: src.width,
            height: src.height,
            index: src.index + 1,
          }
          if (isLocalOnly) {
            const localCard: Card = {
              id: nextLocalId(),
              ...payload,
              image: src.image ?? null,
            }
            idMap.set(src.id, localCard.id)
            createdCards.push(localCard)
          } else {
            const saved: Card = await apiFetchPost("cards/", payload)
            idMap.set(src.id, saved.id)
            createdCards.push(saved)
          }
        }

        for (const srcWire of clip.wires) {
          const mappedFrom = idMap.get(srcWire.fromId)
          const mappedTo = idMap.get(srcWire.toId)
          if (!mappedFrom || !mappedTo) continue
          const wirePayload = {
            project: activeProjectId,
            fromId: mappedFrom,
            fromSide: srcWire.fromSide,
            toId: mappedTo,
            toSide: srcWire.toSide,
            color: srcWire.color || "",
            style: srcWire.style ?? "",
            stroke_width: srcWire.stroke_width ?? 3,
            label: srcWire.label || "",
            arrow_mode: srcWire.arrow_mode || "end",
          }
          if (isLocalOnly) {
            createdWires.push({ id: nextLocalId(), ...wirePayload })
          } else {
            const savedWire: Wire = await apiFetchPost("wires/", wirePayload)
            createdWires.push(savedWire)
          }
        }
      }

      try {
        if (isLocalOnly) {
          await executePaste()
        } else {
          await trackSave(executePaste())
        }
        if (createdCards.length > 0) {
          setCards((prev) => {
            const existing = new Set(prev.map((c) => c.id))
            const uniqueNew = createdCards.filter((c) => !existing.has(c.id))
            return [...uniqueNew, ...prev]
          })
          if (createdWires.length > 0) {
            setWires((prev) => {
              const existing = new Set(prev.map((w) => w.id))
              const uniqueNew = createdWires.filter((w) => !existing.has(w.id))
              return [...prev, ...uniqueNew]
            })
          }
          setSelectedIds(createdCards.map((c) => c.id))
          setSelectedWire(null)
          pushHistory({ target: "batch_create", cards: createdCards, wires: createdWires })
        }
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.pasteItems", undefined, locale)))
      }
    },
    [
      activeProjectId,
      isLocalOnly,
      nextLocalId,
      trackSave,
      setSelectedIds,
      setSelectedWire,
      pushHistory,
      reportError,
      locale,
    ],
  )

  const addImageCardsFromFiles = useCallback(
    async (files: File[], coords?: { x: number; y: number }) => {
      if (activeProjectId === null || files.length === 0) return

      const validFiles: File[] = []
      let rejectedType = 0
      let rejectedSize = 0

      for (const file of files) {
        if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
          rejectedType += 1
          continue
        }
        if (file.size > MAX_IMAGE_BYTES) {
          rejectedSize += 1
          continue
        }
        validFiles.push(file)
      }

      if (rejectedType > 0) {
        reportError(translate("error.imageUnsupportedType", undefined, locale))
      }
      if (rejectedSize > 0) {
        reportError(translate("error.imageTooLarge", undefined, locale))
      }
      if (validFiles.length === 0) return

      const baseX = coords?.x ?? 0
      const baseY = coords?.y ?? 0
      const createdCards: Card[] = []

      const executeCreate = async () => {
        for (let i = 0; i < validFiles.length; i += 1) {
          const file = validFiles[i]
          const { width, height } = await measureImageDimensions(file)
          const x = Math.round(baseX + i * 32)
          const y = Math.round(baseY + i * 32)

          if (isLocalOnly) {
            const dataUrl = await readFileAsDataUrl(file)
            const localCard: Card = {
              id: nextLocalId(),
              project: activeProjectId,
              card_type: "image",
              text: "",
              image: dataUrl,
              image_url: null,
              x,
              y,
              width,
              height,
              index: 10,
            }
            createdCards.push(localCard)
          } else {
            const created: Card = await apiFetchPost("cards/", {
              project: activeProjectId,
              card_type: "image",
              text: "",
              x,
              y,
              width,
              height,
              index: 10,
            })
            const formData = new FormData()
            formData.append("image", file)
            const withImage: Card = await apiFetchPatchFormData("cards", created.id, formData)
            createdCards.push(withImage)
          }
        }
      }

      try {
        if (isLocalOnly) {
          await executeCreate()
        } else {
          await trackSave(executeCreate())
        }
        if (createdCards.length > 0) {
          setCards((prev) => {
            const existing = new Set(prev.map((c) => c.id))
            const uniqueNew = createdCards.filter((c) => !existing.has(c.id))
            return [...uniqueNew, ...prev]
          })
          setSelectedIds(createdCards.map((c) => c.id))
          setSelectedWire(null)
          if (createdCards.length === 1) {
            pushHistory({ target: "card_create", card: createdCards[0] })
          } else {
            pushHistory({ target: "batch_create", cards: createdCards, wires: [] })
          }
        }
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.importImage", undefined, locale)))
      }
    },
    [
      activeProjectId,
      isLocalOnly,
      locale,
      nextLocalId,
      trackSave,
      setSelectedIds,
      setSelectedWire,
      pushHistory,
      reportError,
    ],
  )

  const createConnectedTextCard = useCallback(
    async (
      fromCardId: number,
      fromSide: Side,
      toSide: Side,
      x: number,
      y: number,
      width = 140,
      height = 80,
    ): Promise<number | null> => {
      if (activeProjectId === null) return null
      const cardPayload = {
        project: activeProjectId,
        card_type: "text" as const,
        text: translate("card.defaultText", undefined, locale),
        x: Math.round(x),
        y: Math.round(y),
        width,
        height,
        index: 10,
      }

      if (isLocalOnly) {
        const localCard: Card = { id: nextLocalId(), ...cardPayload }
        const localWire: Wire = {
          id: nextLocalId(),
          project: activeProjectId,
          fromId: fromCardId,
          fromSide,
          toId: localCard.id,
          toSide,
          arrow_mode: defaultArrowMode,
        }
        setCards((prev) => [localCard, ...prev])
        setWires((prev) => [...prev, localWire])
        setSelectedIds([localCard.id])
        setSelectedWire(null)
        pushHistory({ target: "batch_create", cards: [localCard], wires: [localWire] })
        return localCard.id
      }

      try {
        const result = await trackSave(
          (async () => {
            const savedCard: Card = await apiFetchPost("cards/", cardPayload)
            const savedWire: Wire = await apiFetchPost("wires/", {
              project: activeProjectId,
              fromId: fromCardId,
              fromSide,
              toId: savedCard.id,
              toSide,
              arrow_mode: defaultArrowMode,
            })
            return { savedCard, savedWire }
          })(),
        )
        setCards((prev) =>
          prev.some((c) => c.id === result.savedCard.id) ? prev : [result.savedCard, ...prev],
        )
        setWires((prev) =>
          prev.some((w) => w.id === result.savedWire.id) ? prev : [...prev, result.savedWire],
        )
        setSelectedIds([result.savedCard.id])
        setSelectedWire(null)
        pushHistory({
          target: "batch_create",
          cards: [result.savedCard],
          wires: [result.savedWire],
        })
        return result.savedCard.id
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.createLinkedCard", undefined, locale)))
        return null
      }
    },
    [
      activeProjectId,
      defaultArrowMode,
      isLocalOnly,
      nextLocalId,
      trackSave,
      setSelectedIds,
      setSelectedWire,
      pushHistory,
      reportError,
      locale,
    ],
  )

  const quickConnectCreateCard = useCallback(
    async (fromCardId: number, fromSide: Side, x: number, y: number): Promise<number | null> => {
      return createConnectedTextCard(fromCardId, fromSide, getOppositeSide(fromSide), x, y)
    },
    [createConnectedTextCard],
  )

  const createMindmapChild = useCallback(
    async (parentId: number): Promise<number | null> => {
      const parent = cardsRef.current.find((c) => c.id === parentId)
      if (!parent) return null

      const newWidth = 140
      const newHeight = 80
      const childX = Math.round(parent.x + parent.width / 2 + 100 + newWidth / 2)

      const existingChildIds = new Set(
        wiresRef.current.filter((w) => w.fromId === parentId).map((w) => w.toId),
      )
      const existingChildren = cardsRef.current.filter((c) => existingChildIds.has(c.id))

      let startY = parent.y
      if (existingChildren.length > 0) {
        const maxBottom = existingChildren.reduce(
          (acc, c) => Math.max(acc, c.y + c.height / 2),
          -Infinity,
        )
        startY = maxBottom + 24 + newHeight / 2
      }
      const childY = findNonOverlappingY(cardsRef.current, childX, startY, newWidth, newHeight)

      return createConnectedTextCard(parentId, "e", "w", childX, childY, newWidth, newHeight)
    },
    [createConnectedTextCard],
  )

  const createMindmapSibling = useCallback(
    async (cardId: number): Promise<number | null> => {
      const incoming = wiresRef.current.find((w) => w.toId === cardId)
      if (!incoming) return null
      const current = cardsRef.current.find((c) => c.id === cardId)
      if (!current) return null

      const newWidth = 140
      const newHeight = 80
      const siblingX = current.x
      const startY = current.y + current.height / 2 + 24 + newHeight / 2
      const siblingY = findNonOverlappingY(cardsRef.current, siblingX, startY, newWidth, newHeight)

      return createConnectedTextCard(
        incoming.fromId,
        incoming.fromSide,
        incoming.toSide,
        siblingX,
        siblingY,
        newWidth,
        newHeight,
      )
    },
    [createConnectedTextCard],
  )

  const importGuestCanvas = useCallback(
    async (guestSnap: Projet, guestCards: Card[], guestWires: Wire[]) => {
      try {
        const cleanedTitle = guestSnap.title
          .replace(" (non sauvegardé)", "")
          .replace(" (unsaved)", "")
          .trim()
        const created: Projet = await apiFetchPost("projects/", {
          title: cleanedTitle || translate("guest.importedProjectFallback", undefined, locale),
          description: guestSnap.description || "",
          public: false,
          theme: guestSnap.theme || "default",
          background_color: guestSnap.background_color || "",
          background_pattern: guestSnap.background_pattern || "dots",
          wire_color: guestSnap.wire_color || "",
          wire_style: guestSnap.wire_style || "curved",
        })

        const idMap = new globalThis.Map<number, number>()
        const savedCards: Card[] = []
        for (const card of guestCards) {
          let saved: Card = await apiFetchPost("cards/", {
            project: created.id,
            card_type: card.card_type || "text",
            text: card.text || "",
            image_url: card.image_url || null,
            sticker_name: card.sticker_name || "",
            background_color: card.background_color || "",
            text_color: card.text_color || "",
            border_color: card.border_color || "",
            border_width: card.border_width ?? 2,
            border_radius: card.border_radius ?? 12,
            shape: card.shape || "rect",
            shadow: card.shadow || "md",
            text_align: card.text_align || "center",
            font_family: card.font_family || "sans",
            font_size: card.font_size ?? 16,
            font_bold: Boolean(card.font_bold),
            font_italic: Boolean(card.font_italic),
            font_underline: Boolean(card.font_underline),
            opacity: card.opacity ?? 1,
            x: card.x,
            y: card.y,
            width: card.width,
            height: card.height,
            index: card.index,
          })
          if (card.image && card.image.startsWith("data:")) {
            try {
              const blob = await dataUrlToBlob(card.image)
              const ext = blob.type.split("/")[1] || "png"
              const formData = new FormData()
              formData.append("image", blob, `guest-card-${saved.id}.${ext}`)
              saved = await apiFetchPatchFormData("cards", saved.id, formData)
            } catch {
              // Keep card even if image re-upload fails
            }
          }
          idMap.set(card.id, saved.id)
          savedCards.push(saved)
        }

        const savedWires: Wire[] = []
        for (const wire of guestWires) {
          const mappedFrom = idMap.get(wire.fromId)
          const mappedTo = idMap.get(wire.toId)
          if (mappedFrom && mappedTo) {
            const saved: Wire = await apiFetchPost("wires/", {
              project: created.id,
              fromId: mappedFrom,
              fromSide: wire.fromSide,
              toId: mappedTo,
              toSide: wire.toSide,
              color: wire.color || "",
              style: wire.style ?? "",
              stroke_width: wire.stroke_width ?? 3,
              label: wire.label || "",
              arrow_mode: wire.arrow_mode || "end",
            })
            savedWires.push(saved)
          }
        }

        setProjects((prev) => [created, ...prev])
        clearGuestCanvasStorage()
        setGuestProject(createDefaultGuestProject(locale))
        setCards(savedCards)
        setWires(savedWires)
        setLoadedRouteKey(`project:${created.id}`)
        navigateRoute({ kind: "project", projectId: created.id }, locale, true)
      } catch (error) {
        setProjectError(
          getErrorMessage(error, translate("error.importGuestCanvas", undefined, locale)),
        )
      }
    },
    [locale],
  )

  const cloneSharedProject = useCallback(
    async (token: string, projectSnap: Projet, cardsSnap: Card[], wiresSnap: Wire[]) => {
      try {
        const copySuffix = translate("projects.copySuffix", undefined, locale)
        const cloned = (await apiFetchPost(`shared/${token}/clone/`, {
          title: `${projectSnap.title} (${copySuffix})`,
          project: {
            title: `${projectSnap.title} (${copySuffix})`,
            description: projectSnap.description || "",
            theme: projectSnap.theme || "default",
            background_color: projectSnap.background_color || "",
            background_pattern: projectSnap.background_pattern || "dots",
            wire_color: projectSnap.wire_color || "",
            wire_style: projectSnap.wire_style || "curved",
          },
          cards: cardsSnap,
          wires: wiresSnap,
        })) as { project: Projet; cards: Card[]; wires: Wire[] }

        setSharedProject(null)
        setPendingCloneAfterLogin(null)
        setProjects((prev) => [cloned.project, ...prev])
        setCards(cloned.cards)
        setWires(cloned.wires)
        setLoadedRouteKey(`project:${cloned.project.id}`)
        navigateRoute({ kind: "project", projectId: cloned.project.id }, locale, true)
        setProjectError(null)
      } catch (error) {
        setProjectError(getErrorMessage(error, translate("error.cloneShared", undefined, locale)))
      }
    },
    [locale],
  )

  const handleRequestCloneShared = useCallback(() => {
    if (!sharedToken || !sharedProject) return
    if (!isAuthenticated) {
      setPendingCloneAfterLogin({
        token: sharedToken,
        project: sharedProject,
        cards,
        wires,
      })
      navigateRoute({ kind: "auth", mode: "login" }, locale)
      return
    }
    void cloneSharedProject(sharedToken, sharedProject, cards, wires)
  }, [sharedToken, sharedProject, isAuthenticated, cards, wires, locale, cloneSharedProject])

  const importBoardJson = useCallback(
    async (file: File) => {
      if (activeProjectId === null) return
      setIsImportingJson(true)
      try {
        const text = await file.text()
        const parsed = parseImportedBoardJson(text)
        const idMap = new globalThis.Map<number, number>()
        const createdCards: Card[] = []

        const runImport = async () => {
          for (const raw of parsed.cards) {
            const payload = {
              project: activeProjectId,
              card_type: raw.card_type || "text",
              text: raw.text || "",
              image_url: raw.image_url || null,
              sticker_name: raw.sticker_name || "",
              background_color: raw.background_color || "",
              text_color: raw.text_color || "",
              border_color: raw.border_color || "",
              border_width: raw.border_width ?? 2,
              border_radius: raw.border_radius ?? 12,
              shape: raw.shape || "rect",
              shadow: raw.shadow || "md",
              text_align: raw.text_align || "center",
              font_family: raw.font_family || "sans",
              font_size: raw.font_size ?? 16,
              font_bold: Boolean(raw.font_bold),
              font_italic: Boolean(raw.font_italic),
              font_underline: Boolean(raw.font_underline),
              opacity: raw.opacity ?? 1,
              x: Number(raw.x ?? 0),
              y: Number(raw.y ?? 0),
              width: Number(raw.width ?? 140),
              height: Number(raw.height ?? 100),
              index: Number(raw.index ?? 10),
            }
            if (isLocalOnly) {
              const local: Card = { id: nextLocalId(), ...payload }
              if (typeof raw.id === "number") idMap.set(raw.id, local.id)
              createdCards.push(local)
            } else {
              const saved: Card = await apiFetchPost("cards/", payload)
              if (typeof raw.id === "number") idMap.set(raw.id, saved.id)
              createdCards.push(saved)
            }
          }

          const createdWires: Wire[] = []
          for (const rawW of parsed.wires) {
            const mappedFrom = typeof rawW.fromId === "number" ? idMap.get(rawW.fromId) : undefined
            const mappedTo = typeof rawW.toId === "number" ? idMap.get(rawW.toId) : undefined
            if (!mappedFrom || !mappedTo) continue
            const payload = {
              project: activeProjectId,
              fromId: mappedFrom,
              fromSide: rawW.fromSide || "e",
              toId: mappedTo,
              toSide: rawW.toSide || "w",
              color: rawW.color || "",
              style: rawW.style ?? "",
              stroke_width: rawW.stroke_width ?? 3,
              label: rawW.label || "",
              arrow_mode: rawW.arrow_mode || "end",
            }
            if (isLocalOnly) {
              createdWires.push({ id: nextLocalId(), ...payload })
            } else {
              const saved: Wire = await apiFetchPost("wires/", payload)
              createdWires.push(saved)
            }
          }

          setCards((prev) => {
            const existingIds = new Set(prev.map((c) => c.id))
            const uniqueNew = createdCards.filter((c) => !existingIds.has(c.id))
            return [...uniqueNew, ...prev]
          })
          setWires((prev) => {
            const existingIds = new Set(prev.map((w) => w.id))
            const uniqueNew = createdWires.filter((w) => !existingIds.has(w.id))
            return [...prev, ...uniqueNew]
          })
        }

        if (isLocalOnly) {
          await runImport()
        } else {
          await trackSave(runImport())
        }
        pushToast(translate("toast.jsonImported", { count: createdCards.length }, locale), "success")
      } catch (error) {
        reportError(getErrorMessage(error, translate("error.importJson", undefined, locale)))
      } finally {
        setIsImportingJson(false)
      }
    },
    [activeProjectId, isLocalOnly, nextLocalId, pushToast, trackSave, reportError, locale],
  )

  const activeProject = isCollabView
    ? collabProject
    : isSharedView
      ? sharedProject
      : activeProjectId === GUEST_PROJECT_ID
        ? guestProject
        : (projects.find((p) => p.id === activeProjectId) ?? null)

  const displayedProjects = useMemo(() => {
    if (!isGuest) return projects
    if (cards.length === 0) return []
    const guestWithPreview: Projet = {
      ...guestProject,
      cards_count: cards.length,
      wires_count: wires.length,
      preview_cards: cards.map((c) => ({
        id: c.id,
        card_type: c.card_type,
        text: c.text,
        sticker_name: c.sticker_name,
        background_color: c.background_color,
        border_color: c.border_color,
        border_radius: c.border_radius,
        shape: c.shape,
        text_color: c.text_color,
        x: c.x,
        y: c.y,
        width: c.width,
        height: c.height,
        index: c.index,
      })),
      preview_wires: wires.map((w) => ({
        id: w.id,
        fromId: w.fromId,
        fromSide: w.fromSide,
        toId: w.toId,
        toSide: w.toSide,
        color: w.color,
        style: w.style,
        arrow_mode: w.arrow_mode,
      })),
    }
    return [guestWithPreview]
  }, [isGuest, projects, guestProject, cards, wires])

  return {
    projects,
    setProjects,
    guestProject,
    sharedProject,
    collabProject,
    setCollabProject,
    pendingCloneAfterLogin,
    cards,
    setCards,
    wires,
    setWires,
    projectError,
    saveStatus,
    isCreatingProject,
    isImportingJson,
    activeProjectId,
    activeProject,
    displayedProjects,
    isLoadingProject,
    isGuest,
    isSharedView,
    isCollabView,
    isLocalOnly,
    collabToken,
    undoCount,
    redoCount,
    handleUndo,
    handleRedo,
    loadProjects,
    resetSessionData,
    clearRemoteProjectView,
    openProject,
    createProject,
    renameProject,
    updateProjectDetails,
    toggleProjectPublic,
    copyPublicProject,
    deleteProject,
    importGuestCanvas,
    cloneSharedProject,
    handleRequestCloneShared,
    importBoardJson,
    addCard,
    addCardAt,
    addSticker,
    removeCard,
    updateCardsPositions,
    saveCardsPositions,
    updateCardText,
    saveCardText,
    uploadCardImage,
    saveCardImageUrl,
    previewCardStyle,
    commitCardStyle,
    updateCardStyle,
    previewCardsBulk,
    commitCardsBulk,
    updateCardsStyleBulk,
    alignSelectedCards,
    distributeSelectedCards,
    copySelectedCards,
    hasClipboardCards,
    pasteClipboard,
    addImageCardsFromFiles,
    quickConnectCreateCard,
    createMindmapChild,
    createMindmapSibling,
    updateCardPositionAndSize,
    saveCardPositionAndSize,
    changeCardZIndex,
    duplicateSelectedCards,
    addWire,
    removeWire,
    previewWireStyle,
    commitWireStyle,
    updateWireStyle,
    updateProjectStyle,
  }
}
