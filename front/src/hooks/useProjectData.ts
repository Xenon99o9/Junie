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
  hasStoredSession,
} from "../fetch"
import type { Locale } from "../i18nContext"
import type { ProjectDetailsPatch } from "../ProjectSettingsModal"
import { navigateRoute, type AppRoute } from "../router"
import { DEFAULT_THEME } from "../stickers"
import { getTemplateById, type TemplateId } from "../templates"
import type { ToastItem } from "../ToastAndDialog"
import type { ArrowMode, Card, CardType, Projet, Side, Wire } from "../types"
import { parseImportedBoardJson } from "../utils/exportBoard"
import { pickPreviousFields, useCanvasHistory } from "./useCanvasHistory"

export const GUEST_PROJECT_ID = -1
const GUEST_CANVAS_STORAGE_KEY = "junie_guest_canvas_v1"
const MAX_GUEST_IMAGE_BYTES = 5 * 1024 * 1024

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result)
      } else {
        reject(new Error("Impossible de lire le fichier image"))
      }
    }
    reader.onerror = () => reject(new Error("Impossible de lire le fichier image"))
    reader.readAsDataURL(file)
  })
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl)
  return res.blob()
}

export const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback

const createDefaultGuestProject = (): Projet => ({
  id: GUEST_PROJECT_ID,
  title: "Canevas invité (non sauvegardé)",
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
    return createDefaultGuestProject()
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
      setProjectError(getErrorMessage(error, "Erreur lors du chargement des projets"))
    }
  }, [])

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
          setProjectError(getErrorMessage(error, "Erreur lors du chargement des projets"))
        }
      })

    return () => {
      active = false
    }
  }, [isAuthenticated])

  useEffect(() => {
    if (!sharedToken) return
    let active = true

    fetch(`${API_BASE_URL}shared/${sharedToken}/`)
      .then(async (res) => {
        if (!res.ok) {
          throw new Error("Lien de partage invalide ou projet introuvable.")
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
          setProjectError(getErrorMessage(error, "Impossible de charger le projet partagé"))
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
          throw new Error("Lien collaboratif invalide ou projet introuvable.")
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
            getErrorMessage(error, "Impossible de rejoindre la session collaborative"),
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
          reportError(getErrorMessage(error, "Erreur lors du chargement du projet"))
          setLoadedRouteKey(`project:${targetProjectId}`)
        }
      })

    return () => {
      active = false
    }
  }, [isAuthenticated, route, reportError])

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
      const template = getTemplateById(templateId)

      if (isGuest) {
        const nextTitle = (title ?? "").trim() || `${template.defaultTitle} (non sauvegardé)`
        setGuestProject({
          ...createDefaultGuestProject(),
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
          ? `Nouveau projet ${projects.length + 1}`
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
        setProjectError(getErrorMessage(error, "Erreur lors de la création du projet"))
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
        setProjectError(getErrorMessage(error, "Erreur lors du renommage du projet"))
      }
    },
    [isGuest],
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
        setProjectError(getErrorMessage(error, "Erreur lors de la mise à jour du projet"))
      }
    },
    [isGuest],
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
          getErrorMessage(error, "Erreur lors du changement de visibilité du projet"),
        )
      }
    },
    [isGuest],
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
        setProjectError(getErrorMessage(error, "Erreur lors de la copie du projet public"))
      }
    },
    [locale],
  )

  const deleteProject = useCallback(
    async (projectId: number) => {
      if (isGuest || projectId === GUEST_PROJECT_ID) {
        clearGuestCanvasStorage()
        setGuestProject(createDefaultGuestProject())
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
        setProjectError(getErrorMessage(error, "Erreur lors de la suppression du projet"))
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
        reportError(getErrorMessage(error, "Erreur lors de la suppression du wire"))
      }
    },
    [isLocalOnly, setSelectedWire, pushHistory, trackSave, reportError],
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
        reportError(getErrorMessage(error, "Erreur lors de la mise à jour de la card"))
      })
    },
    [isLocalOnly, trackSave, reportError],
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
      pushHistory({
        target: "cards_move",
        previous: previousPositions,
        next: nextPositions,
      })
      for (const pos of nextPositions) {
        saveCardPatch(pos.id, { x: pos.x, y: pos.y })
      }
    },
    [pushHistory, saveCardPatch],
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
        if (file.size > MAX_GUEST_IMAGE_BYTES) {
          reportError("L'image dépasse la taille maximale autorisée (5 Mo).")
          return
        }
        try {
          const dataUrl = await readFileAsDataUrl(file)
          patchCardLocal(id, { image: dataUrl, image_url: null })
        } catch (error) {
          reportError(getErrorMessage(error, "Erreur lors de la lecture de l'image"))
        }
        return
      }
      const formData = new FormData()
      formData.append("image", file)
      try {
        const updated: Card = await trackSave(apiFetchPatchFormData("cards", id, formData))
        setCards((prevCards) => prevCards.map((card) => (card.id === id ? updated : card)))
      } catch (error) {
        reportError(getErrorMessage(error, "Erreur lors de l'envoi de l'image"))
      }
    },
    [isLocalOnly, patchCardLocal, trackSave, reportError],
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
            getErrorMessage(error, "Erreur lors de la mise à jour du style du projet"),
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
        reportError(getErrorMessage(error, "Erreur lors de la mise à jour du wire"))
      })
    },
    [pushHistory, isLocalOnly, trackSave, reportError],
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
        reportError(getErrorMessage(error, "Erreur lors de la mise à jour du wire"))
      })
    },
    [pushHistory, isLocalOnly, trackSave, reportError],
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
        reportError(getErrorMessage(error, "Erreur lors de l'ajout du sticker"))
      }
    },
    [activeProjectId, isLocalOnly, nextLocalId, setSelectedIds, pushHistory, trackSave, reportError],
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
      const defaultCard = {
        project: activeProjectId,
        card_type: cardType,
        text: cardType === "image" ? "" : "Text",
        x: position?.x ?? 0,
        y: position?.y ?? 0,
        width: isImageCard ? 220 : 120,
        height: cardType === "image_text" ? 220 : isImageCard ? 160 : 100,
        index: 10,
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
        reportError(getErrorMessage(error, "Erreur lors de l'enregistrement de la card"))
      }
    },
    [activeProjectId, isLocalOnly, nextLocalId, pushHistory, trackSave, reportError],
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
      const nextIndex = Math.max(1, target.index + delta)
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
          reportError(getErrorMessage(error, "Erreur lors de la duplication"))
        }
      }
    }
    if (createdIds.length > 0) {
      setSelectedIds(createdIds)
    }
  }, [activeProjectId, selectedIds, isLocalOnly, nextLocalId, setSelectedIds, pushHistory, trackSave, reportError])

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
        reportError(getErrorMessage(error, "Erreur lors de la suppression de la card"))
      }
    },
    [isLocalOnly, setSelectedIds, setSelectedWire, pushHistory, trackSave, reportError],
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
        reportError(getErrorMessage(error, "Erreur lors de l'enregistrement du wire"))
      }
    },
    [activeProjectId, defaultArrowMode, isLocalOnly, nextLocalId, pushHistory, trackSave, reportError],
  )

  const importGuestCanvas = useCallback(
    async (guestSnap: Projet, guestCards: Card[], guestWires: Wire[]) => {
      try {
        const created: Projet = await apiFetchPost("projects/", {
          title: guestSnap.title.replace(" (non sauvegardé)", "") || "Projet importé",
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
        setGuestProject(createDefaultGuestProject())
        setCards(savedCards)
        setWires(savedWires)
        setLoadedRouteKey(`project:${created.id}`)
        navigateRoute({ kind: "project", projectId: created.id }, locale, true)
      } catch (error) {
        setProjectError(getErrorMessage(error, "Erreur lors de l'import du canevas invité"))
      }
    },
    [locale],
  )

  const cloneSharedProject = useCallback(
    async (token: string, projectSnap: Projet, cardsSnap: Card[], wiresSnap: Wire[]) => {
      try {
        const cloned = (await apiFetchPost(`shared/${token}/clone/`, {
          title: `${projectSnap.title} (copie)`,
          project: {
            title: `${projectSnap.title} (copie)`,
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
        setProjectError(getErrorMessage(error, "Erreur lors du clonage du projet partagé"))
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
        pushToast(`${createdCards.length} carte(s) importée(s) depuis JSON.`, "success")
      } catch (error) {
        reportError(getErrorMessage(error, "Erreur lors de l'import JSON"))
      } finally {
        setIsImportingJson(false)
      }
    },
    [activeProjectId, isLocalOnly, nextLocalId, pushToast, trackSave, reportError],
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
