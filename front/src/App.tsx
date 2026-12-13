import { useState, useEffect, useCallback, useRef } from "react"
import { CheckCircle2, Loader2, AlertCircle, Palette, Trash2 } from "lucide-react"
import Map from "./Map"
import ToolBar from "./ToolBar"
import StylePanel from "./StylePanel"
import SearchBar from "./SearchBar"
import ShortcutsModal from "./ShortcutsModal"
import NotFoundPage from "./NotFoundPage"
import ProjectPreloader from "./ProjectPreloader"
import DashboardLayout from "./DashboardLayout"
import type { ProjectDetailsPatch } from "./ProjectSettingsModal"
import {
  DialogModal,
  ToastStack,
  type DialogRequest,
  type ToastItem,
} from "./ToastAndDialog"
import { useCollabSocket, type CollabEvent } from "./useCollabSocket"
import { DEFAULT_THEME } from "./stickers"
import { getTemplateById, type TemplateId } from "./templates"
import {
  navigateRoute,
  useAppRoute,
  type DashboardTab,
} from "./router"
import { useI18n } from "./i18nContext"
import {
  exportBoardAsJson,
  exportBoardAsPng,
  exportBoardAsSvg,
  parseImportedBoardJson,
} from "./utils/exportBoard"
import type { ArrowMode, Card, CardType, Wire, WireStyle, Mode, Side, Projet, UserProfile } from "./types"
import {
  API_BASE_URL,
  apiFetchGet,
  apiFetchPost,
  apiFetchDelete,
  apiFetchUpdate,
  apiFetchPatch,
  apiFetchDeletePath,
  apiFetchPatchFormData,
  clearAuthTokens,
  hasStoredSession,
  setActiveCollabToken,
  setAuthExpiredListener,
} from "./fetch"
import AuthPage from "./AuthPage"

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback

const MAX_UNDO_HISTORY = 30
const GUEST_PROJECT_ID = -1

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

function hasOAuthRedirectParams(): boolean {
  const params = new URLSearchParams(window.location.search)
  const state = params.get("state")
  return Boolean(params.get("code") && (state === "oauth_google" || state === "oauth_github"))
}

type HistoryAction =
  | { target: "card"; id: number; previous: Partial<Card>; next: Partial<Card> }
  | {
      target: "cards_move"
      previous: { id: number; x: number; y: number }[]
      next: { id: number; x: number; y: number }[]
    }
  | { target: "project"; id: number; previous: Partial<Projet>; next: Partial<Projet> }
  | { target: "wire"; id: number; previous: Partial<Wire>; next: Partial<Wire> }

function pickPreviousFields<T extends Record<string, unknown>>(
  current: T,
  patch: Partial<T>,
): Partial<T> {
  const previous: Partial<T> = {}
  for (const key of Object.keys(patch) as (keyof T)[]) {
    previous[key] = current[key]
  }
  return previous
}

const GUEST_CANVAS_STORAGE_KEY = "junie_guest_canvas_v1"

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

function App() {
  const { t, locale } = useI18n()
  const route = useAppRoute(locale)
  const [isAuthenticated, setIsAuthenticated] = useState(() => hasStoredSession())
  const [user, setUser] = useState<UserProfile | null>(null)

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
  const [pendingCloneAfterLogin, setPendingCloneAfterLogin] = useState<{
    token: string
    project: Projet
    cards: Card[]
    wires: Wire[]
  } | null>(null)
  const [loadedRouteKey, setLoadedRouteKey] = useState<string | null>(null)
  const [projectError, setProjectError] = useState<string | null>(null)

  const showAuthView =
    !isAuthenticated && (route.kind === "auth" || hasOAuthRedirectParams())
  const modeMenu: "menu" | "canevas" =
    route.kind === "dashboard" || route.kind === "auth" ? "menu" : "canevas"
  const activeTab: DashboardTab = route.kind === "dashboard" ? route.tab : "accueil"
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
  const [mode, setMode] = useState<Mode>("select")
  const [defaultArrowMode, setDefaultArrowMode] = useState<ArrowMode>("end")

  const [selectedIds, setSelectedIds] = useState<number[]>([])
  const [selectedWire, setSelectedWire] = useState<number | null>(null)
  const [snapToGrid, setSnapToGrid] = useState(false)
  const [stylePanelOpen, setStylePanelOpen] = useState(false)
  const [toolbarCollapsed, setToolbarCollapsed] = useState(
    () => typeof window !== "undefined" && window.innerWidth < 768,
  )
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [focusTarget, setFocusTarget] = useState<{ x: number; y: number; seq: number } | null>(
    null,
  )
  const [cameraCommand, setCameraCommand] = useState<{
    kind: "zoom_in" | "zoom_out" | "zoom_reset" | "fit"
    seq: number
  } | null>(null)
  const [undoStack, setUndoStack] = useState<HistoryAction[]>([])
  const [redoStack, setRedoStack] = useState<HistoryAction[]>([])
  const [wireError, setWireError] = useState<string | null>(null)
  const [cardError, setCardError] = useState<string | null>(null)
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle")
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [dialog, setDialog] = useState<DialogRequest | null>(null)
  const toastIdRef = useRef(1)

  const pushToast = useCallback((message: string, kind: ToastItem["kind"] = "info") => {
    const id = toastIdRef.current++
    setToasts((prev) => {
      const filtered = prev.filter((t) => t.message !== message)
      return [...filtered.slice(-2), { id, kind, message }]
    })
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 2600)
  }, [])

  const trackSave = useCallback(async <T,>(promise: Promise<T>): Promise<T> => {
    setSaveStatus("saving")
    try {
      const result = await promise
      setSaveStatus("saved")
      return result
    } catch (error) {
      setSaveStatus("error")
      throw error
    }
  }, [])

  const toggleCardSelection = useCallback((id: number, shiftKey: boolean) => {
    setSelectedWire(null)
    if (shiftKey) {
      setSelectedIds((prev) =>
        prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
      )
    } else {
      setSelectedIds([id])
    }
  }, [])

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
  const nextLocalId = () => {
    const id = localIdCounterRef.current
    localIdCounterRef.current -= 1
    return id
  }

  const isGuest = !isAuthenticated
  const isSharedView = Boolean(sharedToken && sharedProject)
  const isCollabView = Boolean(collabToken && collabProject)
  const isLocalOnly = !isCollabView && (isGuest || activeProjectId === GUEST_PROJECT_ID || isSharedView)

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
    if (!isSharedView || undoStack.length === 0) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    return () => window.removeEventListener("beforeunload", onBeforeUnload)
  }, [isSharedView, undoStack.length])

  // Cross-tab authentication synchronization via storage events
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== "access_token") return
      if (!e.newValue) {
        setIsAuthenticated(false)
        setUser(null)
        setProjects([])
        setCards([])
        setWires([])
        setSelectedIds([])
        setSelectedWire(null)
        setUndoStack([])
        setRedoStack([])
        navigateRoute({ kind: "dashboard", tab: "accueil" }, locale, true)
      } else {
        setIsAuthenticated(true)
      }
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [locale])

  const pushHistory = useCallback((action: HistoryAction) => {
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_HISTORY - 1)), action])
    setRedoStack([])
  }, [])

  const handleLogout = useCallback(() => {
    clearAuthTokens()
    setIsAuthenticated(false)
    setUser(null)
    setProjects([])
    setCards([])
    setWires([])
    setSelectedIds([])
    setSelectedWire(null)
    setUndoStack([])
    setRedoStack([])
    navigateRoute({ kind: "dashboard", tab: "accueil" }, locale)
  }, [locale])

  useEffect(() => {
    setAuthExpiredListener(handleLogout)
    return () => setAuthExpiredListener(null)
  }, [handleLogout])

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

    apiFetchGet("me/")
      .then((profile: UserProfile) => {
        if (active) {
          setUser(profile)
        }
      })
      .catch(() => {
        // Handled by auth expiration listener if 401
      })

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
    setActiveCollabToken(collabToken)
    return () => setActiveCollabToken(null)
  }, [collabToken])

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
          setProjectError(getErrorMessage(error, "Impossible de rejoindre la session collaborative"))
          navigateRoute({ kind: "dashboard", tab: "accueil" }, locale, true)
        }
      })

    return () => {
      active = false
    }
  }, [collabToken, locale])

  const handleCollabEvent = useCallback((event: CollabEvent) => {
    switch (event.type) {
      case "card_created":
        setCards((prev) =>
          prev.some((c) => c.id === event.payload.id) ? prev : [event.payload, ...prev],
        )
        break
      case "card_updated":
        setCards((prev) =>
          prev.map((c) => (c.id === event.payload.id ? event.payload : c)),
        )
        break
      case "card_deleted":
        setCards((prev) => prev.filter((c) => c.id !== event.payload.id))
        break
      case "wire_created":
        setWires((prev) =>
          prev.some((w) => w.id === event.payload.id) ? prev : [...prev, event.payload],
        )
        break
      case "wire_updated":
        setWires((prev) =>
          prev.map((w) => (w.id === event.payload.id ? event.payload : w)),
        )
        break
      case "wire_deleted":
        setWires((prev) => prev.filter((w) => w.id !== event.payload.id))
        break
      case "project_updated":
        setCollabProject((prev) => (prev && prev.id === event.payload.id ? event.payload : prev))
        setProjects((prev) =>
          prev.map((p) => (p.id === event.payload.id ? event.payload : p)),
        )
        break
    }
  }, [])

  const liveSocketToken =
    modeMenu === "canevas"
      ? collabToken ||
        (!isLocalOnly
          ? projects.find((p) => p.id === activeProjectId)?.collab_token ?? null
          : null)
      : null

  const {
    participants: collabParticipants,
    remoteCursors,
    connected: collabConnected,
    sendCursor,
  } = useCollabSocket(liveSocketToken, user?.username || "Invité", handleCollabEvent)

  useEffect(() => {
    if (
      !isAuthenticated ||
      route.kind !== "project"
    ) {
      return
    }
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
        setWireError(null)
        setCardError(null)
        setLoadedRouteKey(`project:${targetProjectId}`)
      })
      .catch((error: unknown) => {
        if (active) {
          setCardError(getErrorMessage(error, "Erreur lors du chargement du projet"))
          setLoadedRouteKey(`project:${targetProjectId}`)
        }
      })

    return () => {
      active = false
    }
  }, [isAuthenticated, route])

  const openProject = useCallback(
    (projectId: number) => {
      if (projectId !== activeProjectId) {
        if (projectId >= 0) {
          setCards([])
          setWires([])
        }
        setSelectedIds([])
        setSelectedWire(null)
        setUndoStack([])
        setRedoStack([])
      }
      navigateRoute(
        projectId === GUEST_PROJECT_ID
          ? { kind: "guest_canvas" }
          : { kind: "project", projectId },
        locale,
      )
    },
    [activeProjectId, locale],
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
        setUndoStack([])
        setRedoStack([])
        navigateRoute({ kind: "guest_canvas" }, locale)
        return
      }

      const nextTitle =
        (title ?? "").trim() ||
        (templateId === "blank"
          ? `Nouveau projet ${projects.length + 1}`
          : `${template.defaultTitle} ${projects.length + 1}`)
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
      }
    },
    [isGuest, projects.length, openProject, locale],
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

  const copyPublicProject = useCallback(async (projectId: number) => {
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
  }, [locale])

  const deleteProject = useCallback(
    async (projectId: number) => {
      if (isGuest || projectId === GUEST_PROJECT_ID) {
        clearGuestCanvasStorage()
        setGuestProject(createDefaultGuestProject())
        setCards([])
        setWires([])
        setUndoStack([])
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
    [isGuest, activeProjectId, locale],
  )

  const removeWire = useCallback(
    async (id: number) => {
      if (isLocalOnly) {
        setWires((prevWires) => prevWires.filter((wire) => wire.id !== id))
        setSelectedWire((selectedId) => (selectedId === id ? null : selectedId))
        return
      }
      try {
        await apiFetchDelete("wires", id)
        setWires((prevWires) => prevWires.filter((wire) => wire.id !== id))
        setSelectedWire((selectedId) => (selectedId === id ? null : selectedId))
        setWireError(null)
      } catch (error) {
        setWireError(getErrorMessage(error, "Erreur lors de la suppression du wire"))
      }
    },
    [isLocalOnly],
  )

  const patchCardLocal = (id: number, patch: Partial<Card>) => {
    setCards((prevCards) =>
      prevCards.map((card) => (card.id === id ? { ...card, ...patch } : card)),
    )
  }

  const saveCardPatch = (id: number, patch: Partial<Card>) => {
    if (isLocalOnly) return
    void trackSave(apiFetchUpdate("cards", id, patch))
      .then(() => setCardError(null))
      .catch((error: unknown) => {
        setCardError(getErrorMessage(error, "Erreur lors de la mise à jour de la card"))
      })
  }

  const updateCardsPositions = (positions: { id: number; x: number; y: number }[]) => {
    const byId = new globalThis.Map(positions.map((p) => [p.id, p]))
    setCards((prevCards) =>
      prevCards.map((card) => {
        const next = byId.get(card.id)
        return next ? { ...card, x: next.x, y: next.y } : card
      }),
    )
  }

  const saveCardsPositions = (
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
  }

  const updateCardText = (id: number, text: string) =>
    patchCardLocal(id, { text })

  const saveCardText = (id: number, text: string, previousText?: string) => {
    if (previousText !== undefined) {
      pushHistory({ target: "card", id, previous: { text: previousText }, next: { text } })
    }
    saveCardPatch(id, { text })
  }

  const uploadCardImage = async (id: number, file: File) => {
    if (isLocalOnly) {
      const localUrl = URL.createObjectURL(file)
      patchCardLocal(id, { image: localUrl, image_url: null })
      return
    }
    const formData = new FormData()
    formData.append("image", file)
    try {
      const updated: Card = await apiFetchPatchFormData("cards", id, formData)
      setCards((prevCards) => prevCards.map((card) => (card.id === id ? updated : card)))
      setCardError(null)
    } catch (error) {
      setCardError(getErrorMessage(error, "Erreur lors de l'envoi de l'image"))
    }
  }

  const saveCardImageUrl = (id: number, imageUrl: string) => {
    patchCardLocal(id, { image_url: imageUrl || null, image: null })
    saveCardPatch(id, { image_url: imageUrl || null, image: null })
  }

  const updateCardStyle = (id: number, patch: Partial<Card>) => {
    const current = cards.find((c) => c.id === id)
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
  }

  const updateProjectStyle = (patch: Partial<Projet>) => {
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
    apiFetchUpdate("projects", activeProjectId, patch)
      .then(() => setProjectError(null))
      .catch((error: unknown) => {
        setProjectError(getErrorMessage(error, "Erreur lors de la mise à jour du style du projet"))
      })
  }

  const updateWireStyle = (id: number, patch: Partial<Wire>) => {
    const current = wires.find((w) => w.id === id)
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
    apiFetchUpdate("wires", id, patch)
      .then(() => setWireError(null))
      .catch((error: unknown) => {
        setWireError(getErrorMessage(error, "Erreur lors de la mise à jour du wire"))
      })
  }

  const addSticker = async (stickerId: string, defaultColor: string) => {
    if (activeProjectId === null) return
    const payload = {
      project: activeProjectId,
      card_type: "sticker" as const,
      sticker_name: stickerId,
      background_color: defaultColor,
      text: "",
      x: 0,
      y: 0,
      width: 96,
      height: 96,
      index: 15,
    }
    if (isLocalOnly) {
      const localCard: Card = { id: nextLocalId(), ...payload }
      setCards((prevCards) => [localCard, ...prevCards])
      setSelectedIds([localCard.id])
      return
    }
    try {
      const savedCard: Card = await apiFetchPost("cards/", payload)
      setCards((prevCards) => [savedCard, ...prevCards])
      setSelectedIds([savedCard.id])
      setCardError(null)
    } catch (error) {
      setCardError(getErrorMessage(error, "Erreur lors de l'ajout du sticker"))
    }
  }

  const updateCardPositionAndSize = (
    id: number,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => patchCardLocal(id, { x, y, width, height })

  const saveCardPositionAndSize = (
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
  }

  const addCard = async (cardType: CardType = "text", position?: { x: number; y: number }) => {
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
      return
    }

    try {
      const savedCard: Card = await apiFetchPost("cards/", defaultCard)
      setCards((prevCards) => [savedCard, ...prevCards])
      setCardError(null)
    } catch (error) {
      setCardError(getErrorMessage(error, "Erreur lors de l'enregistrement de la card"))
    }
  }

  const changeCardZIndex = (id: number, delta: number) => {
    const target = cards.find((card) => card.id === id)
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
  }

  const applyHistoryAction = useCallback(
    (action: HistoryAction, direction: "undo" | "redo") => {
      if (action.target === "card") {
        const patch = direction === "undo" ? action.previous : action.next
        setCards((currentCards) =>
          currentCards.map((card) => (card.id === action.id ? { ...card, ...patch } : card)),
        )
        if (!isLocalOnly) {
          apiFetchUpdate("cards", action.id, patch)
            .then(() => setCardError(null))
            .catch((error: unknown) => {
              setCardError(getErrorMessage(error, "Erreur lors de la synchronisation"))
            })
        }
      } else if (action.target === "cards_move") {
        const list = direction === "undo" ? action.previous : action.next
        const byId = new globalThis.Map(list.map((p) => [p.id, p]))
        setCards((currentCards) =>
          currentCards.map((card) => {
            const next = byId.get(card.id)
            return next ? { ...card, x: next.x, y: next.y } : card
          }),
        )
        if (!isLocalOnly) {
          for (const pos of list) {
            apiFetchUpdate("cards", pos.id, { x: pos.x, y: pos.y }).catch(() => {})
          }
        }
      } else if (action.target === "project") {
        const patch = direction === "undo" ? action.previous : action.next
        if (isSharedView) {
          setSharedProject((current) => (current ? { ...current, ...patch } : current))
        } else if (isLocalOnly) {
          setGuestProject((current) => ({ ...current, ...patch }))
        } else {
          if (isCollabView) {
            setCollabProject((current) => (current ? { ...current, ...patch } : current))
          } else {
            setProjects((currentProjects) =>
              currentProjects.map((project) =>
                project.id === action.id ? { ...project, ...patch } : project,
              ),
            )
          }
          apiFetchUpdate("projects", action.id, patch)
            .then(() => setProjectError(null))
            .catch((error: unknown) => {
              setProjectError(getErrorMessage(error, "Erreur lors de la synchronisation"))
            })
        }
      } else if (action.target === "wire") {
        const patch = direction === "undo" ? action.previous : action.next
        setWires((currentWires) =>
          currentWires.map((wire) => (wire.id === action.id ? { ...wire, ...patch } : wire)),
        )
        if (!isLocalOnly) {
          apiFetchUpdate("wires", action.id, patch)
            .then(() => setWireError(null))
            .catch((error: unknown) => {
              setWireError(getErrorMessage(error, "Erreur lors de la synchronisation"))
            })
        }
      }
    },
    [isLocalOnly, isSharedView, isCollabView],
  )

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev
      const action = prev[prev.length - 1]
      applyHistoryAction(action, "undo")
      setRedoStack((redoPrev) => [...redoPrev.slice(-(MAX_UNDO_HISTORY - 1)), action])
      return prev.slice(0, -1)
    })
  }, [applyHistoryAction])

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev
      const action = prev[prev.length - 1]
      applyHistoryAction(action, "redo")
      setUndoStack((undoPrev) => [...undoPrev.slice(-(MAX_UNDO_HISTORY - 1)), action])
      return prev.slice(0, -1)
    })
  }, [applyHistoryAction])

  const duplicateSelectedCards = useCallback(async () => {
    if (activeProjectId === null || selectedIds.length === 0) return
    const sources = cards.filter((c) => selectedIds.includes(c.id))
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
        createdIds.push(localCard.id)
      } else {
        try {
          const saved: Card = await apiFetchPost("cards/", payload)
          setCards((prev) => (prev.some((c) => c.id === saved.id) ? prev : [saved, ...prev]))
          createdIds.push(saved.id)
        } catch (error) {
          setCardError(getErrorMessage(error, "Erreur lors de la duplication"))
        }
      }
    }
    if (createdIds.length > 0) {
      setSelectedIds(createdIds)
    }
  }, [activeProjectId, selectedIds, cards, isLocalOnly])

  const openCardCustomization = (id: number) => {
    setSelectedIds([id])
    setSelectedWire(null)
    setStylePanelOpen(true)
  }

  const removeCard = useCallback(
    async (id: number) => {
      if (isLocalOnly) {
        setCards((prevCards) => prevCards.filter((card) => card.id !== id))
        setSelectedIds((ids) => ids.filter((item) => item !== id))
        setSelectedWire(null)
        setWires((prevWires) => prevWires.filter((wire) => wire.fromId !== id && wire.toId !== id))
        return
      }
      try {
        await apiFetchDelete("cards", id)
        setCards((prevCards) => prevCards.filter((card) => card.id !== id))
        setSelectedIds((ids) => ids.filter((item) => item !== id))
        setSelectedWire(null)
        wires
          .filter((wire) => wire.fromId === id || wire.toId === id)
          .forEach((wire) => void removeWire(wire.id))
        setCardError(null)
      } catch (error) {
        setCardError(getErrorMessage(error, "Erreur lors de la suppression de la card"))
      }
    },
    [isLocalOnly, wires, removeWire],
  )

  const triggerCameraCommand = useCallback(
    (kind: "zoom_in" | "zoom_out" | "zoom_reset" | "fit") => {
      setCameraCommand((prev) => ({ kind, seq: (prev?.seq ?? 0) + 1 }))
    },
    [],
  )

  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => {})

  useEffect(() => {
    keyHandlerRef.current = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return
      }

      const mod = event.ctrlKey || event.metaKey
      const key = event.key.toLowerCase()

      if (mod && key === "f") {
        event.preventDefault()
        setSearchOpen(true)
      } else if (mod && key === "a") {
        event.preventDefault()
        setSelectedIds(cards.map((c) => c.id))
        setSelectedWire(null)
      } else if (mod && key === "z" && !event.shiftKey) {
        event.preventDefault()
        handleUndo()
      } else if ((mod && key === "y") || (mod && key === "z" && event.shiftKey)) {
        event.preventDefault()
        handleRedo()
      } else if (mod && key === "d" && selectedIds.length > 0) {
        event.preventDefault()
        void duplicateSelectedCards()
      } else if (
        (event.key === "Delete" || event.key === "Backspace") &&
        selectedIds.length > 0 &&
        selectedWire === null
      ) {
        event.preventDefault()
        const toDelete = [...selectedIds]
        for (const id of toDelete) {
          void removeCard(id)
        }
      } else if (event.key === "Escape") {
        if (shortcutsOpen) {
          setShortcutsOpen(false)
        } else if (searchOpen) {
          setSearchOpen(false)
        } else if (mode === "connect") {
          setMode("select")
        } else if (selectedIds.length > 0 || selectedWire !== null) {
          setSelectedIds([])
          setSelectedWire(null)
        } else if (stylePanelOpen) {
          setStylePanelOpen(false)
        }
      } else if (!mod && !event.altKey) {
        if (key === "c") {
          event.preventDefault()
          const next = mode === "connect" ? "select" : "connect"
          setMode(next)
          if (next === "connect") {
            setSelectedIds([])
          }
        } else if (key === "v") {
          event.preventDefault()
          if (mode !== "select") {
            setMode("select")
          }
        } else if (key === "n") {
          event.preventDefault()
          void addCard("text")
        } else if (key === "g") {
          event.preventDefault()
          const next = !snapToGrid
          setSnapToGrid(next)
          pushToast(
            next ? "Aimantation grille activée (20px)." : "Aimantation grille désactivée.",
            "info",
          )
        } else if (key === "p") {
          event.preventDefault()
          setStylePanelOpen((prev) => !prev)
        } else if (key === "h") {
          event.preventDefault()
          setToolbarCollapsed((prev) => !prev)
        } else if (event.key === "?") {
          event.preventDefault()
          setShortcutsOpen((prev) => !prev)
        } else if (key === "f") {
          event.preventDefault()
          triggerCameraCommand("fit")
        } else if (event.key === "+" || event.key === "=") {
          event.preventDefault()
          triggerCameraCommand("zoom_in")
        } else if (event.key === "-") {
          event.preventDefault()
          triggerCameraCommand("zoom_out")
        } else if (event.key === "0") {
          event.preventDefault()
          triggerCameraCommand("zoom_reset")
        } else if (
          selectedIds.length > 0 &&
          ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key)
        ) {
          event.preventDefault()
          const step = snapToGrid ? 20 : event.shiftKey ? 1 : 10
          const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0
          const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0
          const moving = cards.filter((c) => selectedIds.includes(c.id))
          if (moving.length > 0) {
            const prevPositions = moving.map((c) => ({ id: c.id, x: c.x, y: c.y }))
            const nextPositions = moving.map((c) => ({
              id: c.id,
              x: c.x + dx,
              y: c.y + dy,
            }))
            updateCardsPositions(nextPositions)
            saveCardsPositions(nextPositions, prevPositions)
          }
        }
      }
    }
  })

  useEffect(() => {
    if (modeMenu !== "canevas") return
    const listener = (event: KeyboardEvent) => keyHandlerRef.current(event)
    window.addEventListener("keydown", listener)
    return () => window.removeEventListener("keydown", listener)
  }, [modeMenu])

  const addWire = async (fromId: number, fromSide: Side, toId: number, toSide: Side) => {
    if (activeProjectId === null) return
    const duplicate = wires.some(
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
      setWires((prevWires) => [...prevWires, { id: nextLocalId(), ...payload }])
      return
    }

    try {
      const savedWire: Wire = await apiFetchPost("wires/", payload)
      setWires((prevWires) => [...prevWires, savedWire])
      setWireError(null)
    } catch (error) {
      setWireError(getErrorMessage(error, "Erreur lors de l'enregistrement du wire"))
    }
  }

  useEffect(() => {
    if (selectedWire === null) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return

      event.preventDefault()
      event.stopImmediatePropagation()
      void removeWire(selectedWire)
    }

    window.addEventListener("keydown", handleKeyDown, true)
    return () => window.removeEventListener("keydown", handleKeyDown, true)
  }, [selectedWire, removeWire])

  const updateProfile = useCallback(async (data: { username: string; email: string }) => {
    const updated: UserProfile = await apiFetchPatch("me/", data)
    setUser(updated)
  }, [])

  const changePassword = useCallback(async (oldPassword: string, newPassword: string) => {
    await apiFetchPost("me/password/", {
      old_password: oldPassword,
      new_password: newPassword,
    })
  }, [])

  const deleteAccount = useCallback(async () => {
    await apiFetchDeletePath("me/")
    handleLogout()
  }, [handleLogout])

  const importGuestCanvas = async (
    guestSnap: Projet,
    guestCards: Card[],
    guestWires: Wire[],
  ) => {
    try {
      const created: Projet = await apiFetchPost("projects/", {
        title: guestSnap.title.replace(" (non sauvegardé)", "") || "Projet importé",
        description: guestSnap.description || "",
        public: false,
        theme: guestSnap.theme || "default",
        background_color: guestSnap.background_color || "",
        wire_color: guestSnap.wire_color || "",
      })

      const idMap = new globalThis.Map<number, number>()
      const savedCards: Card[] = []
      for (const card of guestCards) {
        const saved: Card = await apiFetchPost("cards/", {
          project: created.id,
          card_type: card.card_type || "text",
          text: card.text || "",
          image_url: card.image_url || null,
          sticker_name: card.sticker_name || "",
          background_color: card.background_color || "",
          text_color: card.text_color || "",
          font_family: card.font_family || "sans",
          font_size: card.font_size ?? 16,
          font_bold: Boolean(card.font_bold),
          font_italic: Boolean(card.font_italic),
          opacity: card.opacity ?? 1,
          x: card.x,
          y: card.y,
          width: card.width,
          height: card.height,
          index: card.index,
        })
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
  }

  const cloneSharedProject = async (
    token: string,
    projectSnap: Projet,
    cardsSnap: Card[],
    wiresSnap: Wire[],
  ) => {
    try {
      const cloned = (await apiFetchPost(`shared/${token}/clone/`, {
        title: `${projectSnap.title} (copie)`,
        project: {
          title: `${projectSnap.title} (copie)`,
          description: projectSnap.description || "",
          theme: projectSnap.theme || "default",
          background_color: projectSnap.background_color || "",
          wire_color: projectSnap.wire_color || "",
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
  }

  const handleRequestCloneShared = () => {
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
  }

  const handleLoginSuccess = () => {
    const hadGuestWork = cards.length > 0 && !sharedProject && !collabProject
    const guestSnap = guestProject
    const guestCards = cards
    const guestWires = wires
    const cloneTask = pendingCloneAfterLogin

    setIsAuthenticated(true)

    if (cloneTask) {
      void cloneSharedProject(cloneTask.token, cloneTask.project, cloneTask.cards, cloneTask.wires)
      return
    }

    if (hadGuestWork) {
      navigateRoute({ kind: "dashboard", tab: "projets" }, locale, true)
      setDialog({
        kind: "confirm",
        title: "Importer votre canevas invité ?",
        message:
          "Vous avez des éléments dans votre canevas invité. Voulez-vous les importer dans un nouveau projet sauvegardé ?",
        confirmLabel: "Importer",
        onConfirm: () => {
          void importGuestCanvas(guestSnap, guestCards, guestWires).then(() =>
            pushToast("Canevas invité importé dans votre compte.", "success"),
          )
        },
      })
    } else {
      navigateRoute({ kind: "dashboard", tab: "projets" }, locale, true)
    }
  }

  const importBoardJson = async (file: File) => {
    if (activeProjectId === null) return
    try {
      const text = await file.text()
      const parsed = parseImportedBoardJson(text)
      const idMap = new globalThis.Map<number, number>()
      const createdCards: Card[] = []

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

      setCards((prev) => [...createdCards, ...prev])
      setWires((prev) => [...prev, ...createdWires])
      setCardError(null)
      pushToast(`${createdCards.length} carte(s) importée(s) depuis JSON.`, "success")
    } catch (error) {
      setCardError(getErrorMessage(error, "Erreur lors de l'import JSON"))
    }
  }

  const activeProject = isCollabView
    ? collabProject
    : isSharedView
      ? sharedProject
      : activeProjectId === GUEST_PROJECT_ID
        ? guestProject
        : (projects.find((p) => p.id === activeProjectId) ?? null)

  useEffect(() => {
    let pageTitle = "Junie"
    if (route.kind === "not_found") {
      pageTitle = `404 — Junie`
    } else if (route.kind === "auth") {
      pageTitle = `${route.mode === "login" ? t("auth.signIn") : t("auth.signUp")} — Junie`
    } else if (route.kind === "dashboard") {
      const label =
        route.tab === "accueil"
          ? t("nav.home")
          : route.tab === "projets"
            ? t("nav.projects")
            : route.tab === "communaute"
              ? t("nav.community")
              : t("nav.about")
      pageTitle = `${label} — Junie`
    } else if (activeProject?.title) {
      pageTitle = `${activeProject.title} — Junie`
    }
    document.title = pageTitle
  }, [route, activeProject?.title, t])

  if (route.kind === "not_found") {
    return (
      <NotFoundPage
        path={route.path}
        onBackHome={() => navigateRoute({ kind: "dashboard", tab: "accueil" }, locale)}
      />
    )
  }

  if (showAuthView) {
    return (
      <AuthPage
        initialMode={route.kind === "auth" ? route.mode : "login"}
        onModeChange={(nextMode) =>
          navigateRoute({ kind: "auth", mode: nextMode }, locale, true)
        }
        onLoginSuccess={handleLoginSuccess}
        onCancel={() => navigateRoute({ kind: "dashboard", tab: "accueil" }, locale)}
      />
    )
  }

  if (route.kind === "project" && !isAuthenticated) {
    return (
      <AuthPage
        initialMode="login"
        onModeChange={(nextMode) =>
          navigateRoute({ kind: "auth", mode: nextMode }, locale, true)
        }
        onLoginSuccess={() => {
          setIsAuthenticated(true)
        }}
        onCancel={() => navigateRoute({ kind: "dashboard", tab: "accueil" }, locale)}
      />
    )
  }

  if (isLoadingProject && modeMenu === "menu") {
    return <ProjectPreloader />
  }

  if (modeMenu === "menu" || activeProjectId === null) {
    if (isLoadingProject) {
      return <ProjectPreloader />
    }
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
    const displayedProjects = isGuest ? (cards.length > 0 ? [guestWithPreview] : []) : projects
    return (
      <>
        <DashboardLayout
          activeTab={activeTab}
          onChangeTab={(tab) => navigateRoute({ kind: "dashboard", tab }, locale)}
          isGuest={isGuest}
          user={user}
          projets={displayedProjects}
          error={projectError}
          onOuvrirProjet={openProject}
          onCreerProjet={createProject}
          onRenommerProjet={renameProject}
          onUpdateProjectDetails={updateProjectDetails}
          onTogglePublic={toggleProjectPublic}
          onCopyPublicProject={copyPublicProject}
          onSupprimerProjet={deleteProject}
          onUpdateProfile={updateProfile}
          onChangePassword={changePassword}
          onDeleteAccount={deleteAccount}
          onOpenAuth={() => navigateRoute({ kind: "auth", mode: "login" }, locale)}
          onLogout={handleLogout}
        />
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
        />
        {dialog && <DialogModal dialog={dialog} onClose={() => setDialog(null)} />}
      </>
    )
  }
  const activeSelectedCard =
    selectedIds.length === 1 ? (cards.find((c) => c.id === selectedIds[0]) ?? null) : null
  const activeSelectedWire = wires.find((w) => w.id === selectedWire) ?? null

  const errorAlerts = [
    { key: "wire", message: wireError, topClass: "top-4" },
    { key: "card", message: cardError, topClass: "top-16" },
  ]

  return (
    <div
      data-theme={activeProject?.theme || DEFAULT_THEME}
      className="relative w-screen h-screen overflow-hidden"
    >
      {isLoadingProject && <ProjectPreloader projectTitle={activeProject?.title} />}
      {isCollabView || collabParticipants.length > 1 ? (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 rounded-full bg-emerald-50 border border-emerald-300 px-4 py-1.5 text-xs font-medium text-emerald-900 shadow-lg">
          <span
            className={`w-2 h-2 rounded-full ${collabConnected ? "bg-emerald-500" : "bg-amber-400"}`}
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
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-full bg-indigo-100 border border-indigo-300 px-4 py-1.5 text-xs font-medium text-indigo-900 shadow-lg">
          <span>{t("shared.banner")}</span>
          <button
            type="button"
            onClick={handleRequestCloneShared}
            className="rounded-full bg-indigo-600 px-3 py-1 text-white font-semibold hover:bg-indigo-700 transition-colors"
          >
            {t("shared.clone")}
          </button>
        </div>
      ) : (
        isGuest && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-full bg-amber-100 border border-amber-300 px-4 py-1.5 text-xs font-medium text-amber-900 shadow-lg">
            <span>{t("guest.bannerShort")}</span>
            <button
              type="button"
              onClick={() => navigateRoute({ kind: "auth", mode: "login" }, locale)}
              className="rounded-full bg-indigo-600 px-3 py-1 text-white font-semibold hover:bg-indigo-700 transition-colors"
            >
              {t("guest.loginToSave")}
            </button>
          </div>
        )
      )}
      {mode === "connect" && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-2 rounded-full bg-accent text-accent-content px-4 py-1.5 text-xs font-semibold shadow-lg">
          <span>{t("connect.pill")}</span>
          <div className="inline-flex items-center rounded-full bg-black/15 p-0.5 gap-0.5">
            {(
              [
                { value: "none", symbol: "—", label: t("style.arrowLine") },
                { value: "end", symbol: "→", label: t("style.arrowSingle") },
                { value: "both", symbol: "↔", label: t("style.arrowDouble") },
              ] as { value: ArrowMode; symbol: string; label: string }[]
            ).map(({ value, symbol, label }) => (
              <button
                key={value}
                type="button"
                title={label}
                onClick={() => setDefaultArrowMode(value)}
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
            onClick={() => setMode("select")}
            className="underline opacity-90 hover:opacity-100 ml-1"
          >
            {t("connect.quit")}
          </button>
        </div>
      )}
      {activeSelectedWire && mode !== "connect" && (
        <div
          className="fixed bottom-4 left-1/2 -translate-x-1/2 z-30 flex flex-wrap items-center justify-center gap-2 rounded-full bg-base-100 text-base-content border border-base-300 px-3 py-1.5 text-xs font-medium shadow-xl"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div className="inline-flex items-center gap-1">
            {(
              [
                { value: "none", symbol: "—", label: t("style.arrowLine") },
                { value: "end", symbol: "→", label: t("style.arrowSingle") },
                { value: "both", symbol: "↔", label: t("style.arrowDouble") },
              ] as { value: ArrowMode; symbol: string; label: string }[]
            ).map(({ value, symbol, label }) => (
              <button
                key={value}
                type="button"
                onClick={() => updateWireStyle(activeSelectedWire.id, { arrow_mode: value })}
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
            {(
              [
                { value: "curved", label: t("style.wireCurved") },
                { value: "straight", label: t("style.wireStraight") },
                { value: "dashed", label: t("style.wireDashed") },
              ] as { value: WireStyle; label: string }[]
            ).map(({ value, label }) => (
              <button
                key={value}
                type="button"
                onClick={() => updateWireStyle(activeSelectedWire.id, { style: value })}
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
            onClick={() => setStylePanelOpen(true)}
            className="btn btn-xs btn-ghost btn-circle"
          >
            <Palette className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            title={t("common.delete")}
            onClick={() => void removeWire(activeSelectedWire.id)}
            className="btn btn-xs btn-ghost btn-circle text-error"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      <Map
        cards={cards}
        selectedIds={selectedIds}
        setSelectedIds={setSelectedIds}
        toggleCardSelection={toggleCardSelection}
        snapToGrid={snapToGrid}
        addCardAt={(cardType, x, y) => void addCard(cardType, { x, y })}
        updateCardsPositions={updateCardsPositions}
        saveCardsPositions={saveCardsPositions}
        updateCardText={updateCardText}
        saveCardText={saveCardText}
        uploadCardImage={uploadCardImage}
        saveCardImageUrl={saveCardImageUrl}
        updateCardPositionAndSize={updateCardPositionAndSize}
        saveCardPositionAndSize={saveCardPositionAndSize}
        changeCardZIndex={changeCardZIndex}
        openCardCustomization={openCardCustomization}
        removeCard={removeCard}
        mode={mode}
        wires={wires}
        addWire={addWire}
        selectedWire={selectedWire}
        setSelectedWire={setSelectedWire}
        backgroundColor={activeProject?.background_color}
        backgroundPattern={activeProject?.background_pattern}
        defaultWireColor={activeProject?.wire_color}
        defaultWireStyle={activeProject?.wire_style}
        focusTarget={focusTarget}
        cameraCommand={cameraCommand}
        remoteCursors={Object.values(remoteCursors)}
        onPointerMoveWorld={liveSocketToken ? sendCursor : undefined}
        onRequestImageUrl={(cardId, currentUrl) => {
          setDialog({
            kind: "prompt",
            title: "URL de l'image",
            message: "Saisissez l'adresse d'une image publique (PNG, JPEG, WebP, GIF).",
            initialValue: currentUrl,
            placeholder: "https://...",
            confirmLabel: "Appliquer",
            onConfirm: (value) => {
              saveCardImageUrl(cardId, value.trim())
              pushToast("Image mise à jour.", "success")
            },
          })
        }}
      />
      {!isLocalOnly && saveStatus !== "idle" && (
        <div className="fixed bottom-4 left-4 z-30 flex items-center gap-1.5 rounded-full bg-base-100/95 backdrop-blur border border-base-300 px-3 py-1.5 text-xs font-medium shadow-md">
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
      {errorAlerts.map(
        ({ key, message, topClass }) =>
          message && (
            <div
              key={key}
              role="alert"
              className={`absolute left-4 ${topClass} z-50 rounded bg-red-100 px-4 py-2 text-red-800`}
            >
              {message}
            </div>
          ),
      )}
      <ToolBar
        addCard={addCard}
        mode={mode}
        setMode={setMode}
        clearSelection={() => setSelectedIds([])}
        selectedCount={selectedIds.length}
        onDuplicateSelected={() => void duplicateSelectedCards()}
        snapToGrid={snapToGrid}
        onToggleSnapToGrid={() => setSnapToGrid((prev) => !prev)}
        collapsed={toolbarCollapsed}
        onToggleCollapsed={() => setToolbarCollapsed((prev) => !prev)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenSearch={() => setSearchOpen(true)}
        onExportPng={() => {
          if (activeProject) {
            void exportBoardAsPng(activeProject, cards, wires)
              .then(() => pushToast("Export PNG téléchargé.", "success"))
              .catch((err: unknown) =>
                setCardError(getErrorMessage(err, "Erreur lors de l'export PNG")),
              )
          }
        }}
        onExportSvg={() => {
          if (activeProject) {
            void exportBoardAsSvg(activeProject, cards, wires)
            pushToast("Export SVG téléchargé.", "success")
          }
        }}
        onExportJson={() => {
          if (activeProject) {
            exportBoardAsJson(activeProject, cards, wires)
            pushToast("Export JSON téléchargé.", "success")
          }
        }}
        onImportJson={(file) => void importBoardJson(file)}
        onRetourMenu={() => {
          if (isSharedView || isCollabView) {
            setSharedProject(null)
            setCollabProject(null)
            setCards([])
            setWires([])
          }
          setStylePanelOpen(false)
          navigateRoute(
            { kind: "dashboard", tab: isGuest ? "accueil" : "projets" },
            locale,
          )
          if (!isGuest) {
            void loadProjects()
          }
        }}
        theme={activeProject?.theme || DEFAULT_THEME}
        onChangeTheme={(theme) => updateProjectStyle({ theme })}
        stylePanelOpen={stylePanelOpen}
        onToggleStylePanel={() => setStylePanelOpen((open) => !open)}
        undoCount={undoStack.length}
        redoCount={redoStack.length}
        onUndo={handleUndo}
        onRedo={handleRedo}
        shareToken={!isLocalOnly ? activeProject?.share_token : undefined}
        collabToken={!isLocalOnly ? activeProject?.collab_token : undefined}
      />
      {searchOpen && (
        <SearchBar
          cards={cards}
          onSelectCard={(card) => {
            setSelectedIds([card.id])
            setSelectedWire(null)
            setFocusTarget((prev) => ({
              x: card.x,
              y: card.y,
              seq: (prev?.seq ?? 0) + 1,
            }))
          }}
          onClose={() => setSearchOpen(false)}
        />
      )}
      {stylePanelOpen && activeProject && (
        <StylePanel
          project={activeProject}
          selectedCard={activeSelectedCard}
          selectedWire={activeSelectedWire}
          defaultArrowMode={defaultArrowMode}
          onChangeDefaultArrowMode={setDefaultArrowMode}
          onClose={() => setStylePanelOpen(false)}
          onUpdateProject={updateProjectStyle}
          onUpdateCard={updateCardStyle}
          onUpdateWire={updateWireStyle}
          onAddSticker={(stickerId, defaultColor) => void addSticker(stickerId, defaultColor)}
        />
      )}
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}
      {dialog && <DialogModal dialog={dialog} onClose={() => setDialog(null)} />}
    </div>
  )
}

export default App
