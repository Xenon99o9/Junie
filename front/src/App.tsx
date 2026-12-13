import { useState, useEffect, useCallback, useRef } from "react"
import Map from "./Map"
import ToolBar from "./ToolBar"
import StylePanel from "./StylePanel"
import ProjectPreloader from "./ProjectPreloader"
import DashboardLayout from "./DashboardLayout"
import { useCollabSocket, type CollabEvent } from "./useCollabSocket"
import { DEFAULT_THEME } from "./stickers"
import type { Card, CardType, Wire, Mode, Side, Projet, UserProfile } from "./types"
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

function getShareTokenFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get("share")
}

function getCollabTokenFromUrl(): string | null {
  return new URLSearchParams(window.location.search).get("collab")
}

type UndoAction =
  | { target: "card"; id: number; previous: Partial<Card> }
  | { target: "project"; id: number; previous: Partial<Projet> }
  | { target: "wire"; id: number; previous: Partial<Wire> }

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

function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(() => hasStoredSession())
  const [showAuthView, setShowAuthView] = useState(
    () => !hasStoredSession() && hasOAuthRedirectParams(),
  )
  const [user, setUser] = useState<UserProfile | null>(null)
  const [modeMenu, setModeMenu] = useState<"menu" | "canevas">("menu")

  const [projects, setProjects] = useState<Projet[]>([])
  const [guestProject, setGuestProject] = useState<Projet>(() => createDefaultGuestProject())
  const [sharedToken, setSharedToken] = useState<string | null>(() => getShareTokenFromUrl())
  const [sharedProject, setSharedProject] = useState<Projet | null>(null)
  const [collabToken, setCollabToken] = useState<string | null>(() => getCollabTokenFromUrl())
  const [collabProject, setCollabProject] = useState<Projet | null>(null)
  const [pendingCloneAfterLogin, setPendingCloneAfterLogin] = useState(false)
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null)
  const [isLoadingProject, setIsLoadingProject] = useState(
    () => Boolean(getShareTokenFromUrl() || getCollabTokenFromUrl()),
  )
  const [projectError, setProjectError] = useState<string | null>(null)

  const [cards, setCards] = useState<Card[]>([])
  const [wires, setWires] = useState<Wire[]>([])
  const [mode, setMode] = useState<Mode>("select")

  const [selected, setSelected] = useState<number | null>(null)
  const [selectedWire, setSelectedWire] = useState<number | null>(null)
  const [stylePanelOpen, setStylePanelOpen] = useState(false)
  const [undoStack, setUndoStack] = useState<UndoAction[]>([])
  const [wireError, setWireError] = useState<string | null>(null)
  const [cardError, setCardError] = useState<string | null>(null)

  const localIdCounterRef = useRef(-1)
  const nextLocalId = () => {
    const id = localIdCounterRef.current
    localIdCounterRef.current -= 1
    return id
  }

  const isGuest = !isAuthenticated
  const isSharedView = Boolean(sharedToken && sharedProject)
  const isCollabView = Boolean(collabToken && collabProject)
  const isLocalOnly = !isCollabView && (isGuest || activeProjectId === GUEST_PROJECT_ID || isSharedView)

  const pushUndo = useCallback((action: UndoAction) => {
    setUndoStack((prev) => [...prev.slice(-(MAX_UNDO_HISTORY - 1)), action])
  }, [])

  const handleLogout = useCallback(() => {
    clearAuthTokens()
    setIsAuthenticated(false)
    setUser(null)
    setModeMenu("menu")
    setProjects([])
    setActiveProjectId(null)
    setCards([])
    setWires([])
    setSelected(null)
    setSelectedWire(null)
    setUndoStack([])
  }, [])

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
        setActiveProjectId(data.project.id)
        setModeMenu("canevas")
        setProjectError(null)
      })
      .catch((error: unknown) => {
        if (active) {
          setProjectError(getErrorMessage(error, "Impossible de charger le projet partagé"))
          setSharedToken(null)
        }
      })
      .finally(() => {
        if (active) {
          setIsLoadingProject(false)
        }
      })

    return () => {
      active = false
    }
  }, [sharedToken])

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
        setActiveProjectId(data.project.id)
        setModeMenu("canevas")
        setProjectError(null)
      })
      .catch((error: unknown) => {
        if (active) {
          setProjectError(getErrorMessage(error, "Impossible de rejoindre la session collaborative"))
          setCollabToken(null)
        }
      })
      .finally(() => {
        if (active) {
          setIsLoadingProject(false)
        }
      })

    return () => {
      active = false
    }
  }, [collabToken])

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

  const { participants: collabParticipants, connected: collabConnected } = useCollabSocket(
    liveSocketToken,
    user?.username || "Invité",
    handleCollabEvent,
  )

  useEffect(() => {
    if (
      !isAuthenticated ||
      activeProjectId === null ||
      activeProjectId < 0 ||
      isSharedView ||
      isCollabView
    ) {
      return
    }
    let active = true

    Promise.all([
      apiFetchGet(`wires/?project=${activeProjectId}`),
      apiFetchGet(`cards/?project=${activeProjectId}`),
    ])
      .then(([wiresData, cardsData]: [Wire[], Card[]]) => {
        if (!active) return
        setWires(wiresData)
        setCards(cardsData)
        setWireError(null)
        setCardError(null)
      })
      .catch((error: unknown) => {
        if (active) {
          setCardError(getErrorMessage(error, "Erreur lors du chargement du projet"))
        }
      })
      .finally(() => {
        if (active) {
          setIsLoadingProject(false)
        }
      })

    return () => {
      active = false
    }
  }, [isAuthenticated, activeProjectId, isSharedView, isCollabView])

  const openProject = useCallback(
    (projectId: number) => {
      if (projectId !== activeProjectId) {
        if (projectId >= 0) {
          setIsLoadingProject(true)
          setCards([])
          setWires([])
        }
        setSelected(null)
        setSelectedWire(null)
        setUndoStack([])
      }
      setActiveProjectId(projectId)
      setModeMenu("canevas")
    },
    [activeProjectId],
  )

  const createProject = useCallback(
    async (title?: string) => {
      if (isGuest) {
        if (title?.trim()) {
          setGuestProject((prev) => ({ ...prev, title: title.trim() }))
        }
        setActiveProjectId(GUEST_PROJECT_ID)
        setModeMenu("canevas")
        return
      }
      const nextTitle = (title ?? "").trim() || `Nouveau projet ${projects.length + 1}`
      try {
        const created: Projet = await apiFetchPost("projects/", {
          title: nextTitle,
          description: "",
          public: false,
        })
        setProjects((prev) => [created, ...prev])
        setProjectError(null)
        openProject(created.id)
      } catch (error) {
        setProjectError(getErrorMessage(error, "Erreur lors de la création du projet"))
      }
    },
    [isGuest, projects.length, openProject],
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
      setActiveProjectId(copied.project.id)
      setModeMenu("canevas")
      setProjectError(null)
    } catch (error) {
      setProjectError(getErrorMessage(error, "Erreur lors de la copie du projet public"))
    }
  }, [])

  const deleteProject = useCallback(
    async (projectId: number) => {
      if (isGuest || projectId === GUEST_PROJECT_ID) {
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
          setActiveProjectId(null)
          setCards([])
          setWires([])
          setModeMenu("menu")
        }
        setProjectError(null)
      } catch (error) {
        setProjectError(getErrorMessage(error, "Erreur lors de la suppression du projet"))
      }
    },
    [isGuest, activeProjectId],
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
    apiFetchUpdate("cards", id, patch)
      .then(() => setCardError(null))
      .catch((error: unknown) => {
        setCardError(getErrorMessage(error, "Erreur lors de la mise à jour de la card"))
      })
  }

  const updateCardPosition = (id: number, x: number, y: number) =>
    patchCardLocal(id, { x, y })

  const saveCardPosition = (
    id: number,
    x: number,
    y: number,
    previous?: { x: number; y: number },
  ) => {
    if (previous) {
      pushUndo({ target: "card", id, previous })
    }
    saveCardPatch(id, { x, y })
  }

  const updateCardText = (id: number, text: string) =>
    patchCardLocal(id, { text })

  const saveCardText = (id: number, text: string, previousText?: string) => {
    if (previousText !== undefined) {
      pushUndo({ target: "card", id, previous: { text: previousText } })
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
      pushUndo({ target: "card", id, previous: pickPreviousFields(current, patch) })
    }
    patchCardLocal(id, patch)
    saveCardPatch(id, patch)
  }

  const updateProjectStyle = (patch: Partial<Projet>) => {
    if (activeProjectId === null) return
    if (isSharedView && sharedProject) {
      pushUndo({
        target: "project",
        id: sharedProject.id,
        previous: pickPreviousFields(sharedProject, patch),
      })
      setSharedProject((prev) => (prev ? { ...prev, ...patch } : prev))
      return
    }
    if (isLocalOnly) {
      pushUndo({
        target: "project",
        id: activeProjectId,
        previous: pickPreviousFields(guestProject, patch),
      })
      setGuestProject((prev) => ({ ...prev, ...patch }))
      return
    }
    const current = projects.find((p) => p.id === activeProjectId)
    if (current) {
      pushUndo({
        target: "project",
        id: activeProjectId,
        previous: pickPreviousFields(current, patch),
      })
    }
    setProjects((prev) =>
      prev.map((p) => (p.id === activeProjectId ? { ...p, ...patch } : p)),
    )
    apiFetchUpdate("projects", activeProjectId, patch)
      .then(() => setProjectError(null))
      .catch((error: unknown) => {
        setProjectError(getErrorMessage(error, "Erreur lors de la mise à jour du style du projet"))
      })
  }

  const updateWireStyle = (id: number, patch: Partial<Wire>) => {
    const current = wires.find((w) => w.id === id)
    if (current) {
      pushUndo({ target: "wire", id, previous: pickPreviousFields(current, patch) })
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
      setSelected(localCard.id)
      return
    }
    try {
      const savedCard: Card = await apiFetchPost("cards/", payload)
      setCards((prevCards) => [savedCard, ...prevCards])
      setSelected(savedCard.id)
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
      pushUndo({ target: "card", id, previous })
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
    pushUndo({ target: "card", id, previous: { index: target.index } })
    patchCardLocal(id, { index: nextIndex })
    saveCardPatch(id, { index: nextIndex })
  }

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev
      const action = prev[prev.length - 1]
      const rest = prev.slice(0, -1)

      if (action.target === "card") {
        setCards((currentCards) =>
          currentCards.map((card) =>
            card.id === action.id ? { ...card, ...action.previous } : card,
          ),
        )
        if (!isLocalOnly) {
          apiFetchUpdate("cards", action.id, action.previous)
            .then(() => setCardError(null))
            .catch((error: unknown) => {
              setCardError(getErrorMessage(error, "Erreur lors de l'annulation sur la card"))
            })
        }
      } else if (action.target === "project") {
        if (isSharedView) {
          setSharedProject((current) => (current ? { ...current, ...action.previous } : current))
        } else if (isLocalOnly) {
          setGuestProject((current) => ({ ...current, ...action.previous }))
        } else {
          setProjects((currentProjects) =>
            currentProjects.map((project) =>
              project.id === action.id ? { ...project, ...action.previous } : project,
            ),
          )
          apiFetchUpdate("projects", action.id, action.previous)
            .then(() => setProjectError(null))
            .catch((error: unknown) => {
              setProjectError(getErrorMessage(error, "Erreur lors de l'annulation sur le projet"))
            })
        }
      } else if (action.target === "wire") {
        setWires((currentWires) =>
          currentWires.map((wire) =>
            wire.id === action.id ? { ...wire, ...action.previous } : wire,
          ),
        )
        if (!isLocalOnly) {
          apiFetchUpdate("wires", action.id, action.previous)
            .then(() => setWireError(null))
            .catch((error: unknown) => {
              setWireError(getErrorMessage(error, "Erreur lors de l'annulation sur le wire"))
            })
        }
      }

      return rest
    })
  }, [isLocalOnly, isSharedView])

  useEffect(() => {
    if (modeMenu !== "canevas") return

    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z" || event.shiftKey) {
        return
      }
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return
      }
      event.preventDefault()
      handleUndo()
    }

    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [modeMenu, handleUndo])

  const openCardCustomization = (id: number) => {
    setSelected(id)
    setSelectedWire(null)
    setStylePanelOpen(true)
  }

  const removeCard = async (id: number) => {
    if (isLocalOnly) {
      setCards((prevCards) => prevCards.filter((card) => card.id !== id))
      setSelected((selectedId) => (selectedId === id ? null : selectedId))
      setSelectedWire(null)
      setWires((prevWires) => prevWires.filter((wire) => wire.fromId !== id && wire.toId !== id))
      return
    }
    try {
      await apiFetchDelete("cards", id)
      setCards((prevCards) => prevCards.filter((card) => card.id !== id))
      setSelected((selectedId) => (selectedId === id ? null : selectedId))
      setSelectedWire(null)
      wires
        .filter((wire) => wire.fromId === id || wire.toId === id)
        .forEach((wire) => void removeWire(wire.id))
      setCardError(null)
    } catch (error) {
      setCardError(getErrorMessage(error, "Erreur lors de la suppression de la card"))
    }
  }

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
      setGuestProject(createDefaultGuestProject())
      setCards(savedCards)
      setWires(savedWires)
      setActiveProjectId(created.id)
      setModeMenu("canevas")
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

      window.history.replaceState({}, document.title, window.location.pathname)
      setSharedToken(null)
      setSharedProject(null)
      setPendingCloneAfterLogin(false)
      setProjects((prev) => [cloned.project, ...prev])
      setCards(cloned.cards)
      setWires(cloned.wires)
      setActiveProjectId(cloned.project.id)
      setModeMenu("canevas")
      setProjectError(null)
    } catch (error) {
      setProjectError(getErrorMessage(error, "Erreur lors du clonage du projet partagé"))
    }
  }

  const handleRequestCloneShared = () => {
    if (!sharedToken || !sharedProject) return
    if (!isAuthenticated) {
      setPendingCloneAfterLogin(true)
      setShowAuthView(true)
      return
    }
    void cloneSharedProject(sharedToken, sharedProject, cards, wires)
  }

  const handleLoginSuccess = () => {
    const hadGuestWork = cards.length > 0 && activeProjectId === GUEST_PROJECT_ID
    const guestSnap = guestProject
    const guestCards = cards
    const guestWires = wires
    const shouldCloneShared = pendingCloneAfterLogin && sharedToken && sharedProject

    setIsAuthenticated(true)
    setShowAuthView(false)

    if (shouldCloneShared) {
      void cloneSharedProject(sharedToken, sharedProject, cards, wires)
      return
    }

    if (
      hadGuestWork &&
      window.confirm(
        "Vous avez des éléments dans votre canevas invité. Voulez-vous les importer dans un nouveau projet sauvegardé ?",
      )
    ) {
      void importGuestCanvas(guestSnap, guestCards, guestWires)
    } else if (activeProjectId === GUEST_PROJECT_ID) {
      setActiveProjectId(null)
      setModeMenu("menu")
      setCards([])
      setWires([])
    }
  }

  if (showAuthView && !isAuthenticated) {
    return (
      <AuthPage
        onLoginSuccess={handleLoginSuccess}
        onCancel={() => setShowAuthView(false)}
      />
    )
  }

  if (isLoadingProject && modeMenu === "menu") {
    return <ProjectPreloader />
  }

  if (modeMenu === "menu" || activeProjectId === null) {
    const displayedProjects = isGuest ? (cards.length > 0 ? [guestProject] : []) : projects
    return (
      <DashboardLayout
        isGuest={isGuest}
        user={user}
        projets={displayedProjects}
        error={projectError}
        onOuvrirProjet={openProject}
        onCreerProjet={createProject}
        onRenommerProjet={renameProject}
        onTogglePublic={toggleProjectPublic}
        onCopyPublicProject={copyPublicProject}
        onSupprimerProjet={deleteProject}
        onUpdateProfile={updateProfile}
        onChangePassword={changePassword}
        onDeleteAccount={deleteAccount}
        onOpenAuth={() => setShowAuthView(true)}
        onLogout={handleLogout}
      />
    )
  }

  const activeProject = isCollabView
    ? collabProject
    : isSharedView
      ? sharedProject
      : activeProjectId === GUEST_PROJECT_ID
        ? guestProject
        : (projects.find((p) => p.id === activeProjectId) ?? null)
  const activeSelectedCard = cards.find((c) => c.id === selected) ?? null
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
            Session collaborative ({collabParticipants.length} connecté
            {collabParticipants.length > 1 ? "s" : ""})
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
          <span>Projet partagé — modifications locales non sauvegardées sur l'original</span>
          <button
            type="button"
            onClick={handleRequestCloneShared}
            className="rounded-full bg-indigo-600 px-3 py-1 text-white font-semibold hover:bg-indigo-700 transition-colors"
          >
            Cloner dans mes projets
          </button>
        </div>
      ) : (
        isGuest && (
          <div className="fixed top-4 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-full bg-amber-100 border border-amber-300 px-4 py-1.5 text-xs font-medium text-amber-900 shadow-lg">
            <span>Mode invité (non sauvegardé)</span>
            <button
              type="button"
              onClick={() => setShowAuthView(true)}
              className="rounded-full bg-indigo-600 px-3 py-1 text-white font-semibold hover:bg-indigo-700 transition-colors"
            >
              Se connecter pour sauvegarder
            </button>
          </div>
        )
      )}
      <Map
        cards={cards}
        selected={selected}
        setSelected={setSelected}
        addCardAt={(cardType, x, y) => void addCard(cardType, { x, y })}
        updateCardPosition={updateCardPosition}
        saveCardPosition={saveCardPosition}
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
      />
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
        setSelected={setSelected}
        onRetourMenu={() => {
          if (isSharedView || isCollabView) {
            window.history.replaceState({}, document.title, window.location.pathname)
            setSharedToken(null)
            setSharedProject(null)
            setCollabToken(null)
            setCollabProject(null)
            setActiveProjectId(null)
            setCards([])
            setWires([])
          }
          setModeMenu("menu")
          setStylePanelOpen(false)
          if (!isGuest) {
            void loadProjects()
          }
        }}
        theme={activeProject?.theme || DEFAULT_THEME}
        onChangeTheme={(theme) => updateProjectStyle({ theme })}
        stylePanelOpen={stylePanelOpen}
        onToggleStylePanel={() => setStylePanelOpen((open) => !open)}
        undoCount={undoStack.length}
        onUndo={handleUndo}
        shareToken={!isLocalOnly ? activeProject?.share_token : undefined}
        collabToken={!isLocalOnly ? activeProject?.collab_token : undefined}
      />
      {stylePanelOpen && activeProject && (
        <StylePanel
          project={activeProject}
          selectedCard={activeSelectedCard}
          selectedWire={activeSelectedWire}
          onClose={() => setStylePanelOpen(false)}
          onUpdateProject={updateProjectStyle}
          onUpdateCard={updateCardStyle}
          onUpdateWire={updateWireStyle}
          onAddSticker={(stickerId, defaultColor) => void addSticker(stickerId, defaultColor)}
        />
      )}
    </div>
  )
}

export default App
