import { useState, useEffect, useCallback } from "react"
import Map from "./Map"
import ToolBar from "./ToolBar"
import StylePanel from "./StylePanel"
import DashboardLayout from "./DashboardLayout"
import type { Card, CardType, Wire, Mode, Side, Projet, UserProfile } from "./types"
import {
  apiFetchGet,
  apiFetchPost,
  apiFetchDelete,
  apiFetchUpdate,
  apiFetchPatch,
  apiFetchDeletePath,
  apiFetchPatchFormData,
  clearAuthTokens,
  hasStoredSession,
  setAuthExpiredListener,
} from "./fetch"
import AuthPage from "./AuthPage"

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback

const MAX_UNDO_HISTORY = 30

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
  const [user, setUser] = useState<UserProfile | null>(null)
  const [modeMenu, setModeMenu] = useState<"menu" | "canevas">("menu")

  const [projects, setProjects] = useState<Projet[]>([])
  const [activeProjectId, setActiveProjectId] = useState<number | null>(null)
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
    if (!isAuthenticated || activeProjectId === null) {
      return
    }
    let active = true

    apiFetchGet(`wires/?project=${activeProjectId}`)
      .then((data: Wire[]) => {
        if (active) {
          setWires(data)
          setWireError(null)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setWireError(getErrorMessage(error, "Erreur lors du chargement des wires"))
        }
      })

    apiFetchGet(`cards/?project=${activeProjectId}`)
      .then((data: Card[]) => {
        if (active) {
          setCards(data)
          setCardError(null)
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setCardError(getErrorMessage(error, "Erreur lors du chargement des cards"))
        }
      })

    return () => {
      active = false
    }
  }, [isAuthenticated, activeProjectId])

  const openProject = useCallback((projectId: number) => {
    setCards([])
    setWires([])
    setSelected(null)
    setSelectedWire(null)
    setUndoStack([])
    setActiveProjectId(projectId)
    setModeMenu("canevas")
  }, [])

  const createProject = useCallback(
    async (title?: string) => {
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
    [projects.length, openProject],
  )

  const renameProject = useCallback(async (projectId: number, title: string) => {
    const trimmed = title.trim()
    if (!trimmed) return
    try {
      const updated: Projet = await apiFetchUpdate("projects", projectId, { title: trimmed })
      setProjects((prev) => prev.map((p) => (p.id === projectId ? updated : p)))
      setProjectError(null)
    } catch (error) {
      setProjectError(getErrorMessage(error, "Erreur lors du renommage du projet"))
    }
  }, [])

  const deleteProject = useCallback(
    async (projectId: number) => {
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
    [activeProjectId],
  )

  const removeWire = useCallback(async (id: number) => {
    try {
      await apiFetchDelete("wires", id)
      setWires((prevWires) => prevWires.filter((wire) => wire.id !== id))
      setSelectedWire((selectedId) => (selectedId === id ? null : selectedId))
      setWireError(null)
    } catch (error) {
      setWireError(getErrorMessage(error, "Erreur lors de la suppression du wire"))
    }
  }, [])

  const patchCardLocal = (id: number, patch: Partial<Card>) => {
    setCards((prevCards) =>
      prevCards.map((card) => (card.id === id ? { ...card, ...patch } : card)),
    )
  }

  const saveCardPatch = (id: number, patch: Partial<Card>) => {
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
    apiFetchUpdate("wires", id, patch)
      .then(() => setWireError(null))
      .catch((error: unknown) => {
        setWireError(getErrorMessage(error, "Erreur lors de la mise à jour du wire"))
      })
  }

  const addSticker = async (stickerId: string, defaultColor: string) => {
    if (activeProjectId === null) return
    try {
      const savedCard: Card = await apiFetchPost("cards/", {
        project: activeProjectId,
        card_type: "sticker",
        sticker_name: stickerId,
        background_color: defaultColor,
        text: "",
        x: 0,
        y: 0,
        width: 96,
        height: 96,
        index: 15,
      })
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
        apiFetchUpdate("cards", action.id, action.previous)
          .then(() => setCardError(null))
          .catch((error: unknown) => {
            setCardError(getErrorMessage(error, "Erreur lors de l'annulation sur la card"))
          })
      } else if (action.target === "project") {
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
      } else if (action.target === "wire") {
        setWires((currentWires) =>
          currentWires.map((wire) =>
            wire.id === action.id ? { ...wire, ...action.previous } : wire,
          ),
        )
        apiFetchUpdate("wires", action.id, action.previous)
          .then(() => setWireError(null))
          .catch((error: unknown) => {
            setWireError(getErrorMessage(error, "Erreur lors de l'annulation sur le wire"))
          })
      }

      return rest
    })
  }, [])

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

    try {
      const savedWire: Wire = await apiFetchPost("wires/", {
        project: activeProjectId,
        fromId,
        fromSide,
        toId,
        toSide,
      })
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

  if (!isAuthenticated) {
    return <AuthPage onLoginSuccess={() => setIsAuthenticated(true)} />
  }

  if (modeMenu === "menu" || activeProjectId === null) {
    return (
      <DashboardLayout
        user={user}
        projets={projects}
        error={projectError}
        onOuvrirProjet={openProject}
        onCreerProjet={createProject}
        onRenommerProjet={renameProject}
        onSupprimerProjet={deleteProject}
        onUpdateProfile={updateProfile}
        onChangePassword={changePassword}
        onDeleteAccount={deleteAccount}
        onLogout={handleLogout}
      />
    )
  }

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? null
  const activeSelectedCard = cards.find((c) => c.id === selected) ?? null
  const activeSelectedWire = wires.find((w) => w.id === selectedWire) ?? null

  const errorAlerts = [
    { key: "wire", message: wireError, topClass: "top-4" },
    { key: "card", message: cardError, topClass: "top-16" },
  ]

  return (
    <div
      data-theme={activeProject?.theme || "default"}
      className="relative w-screen h-screen overflow-hidden"
    >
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
        defaultWireColor={activeProject?.wire_color}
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
          setModeMenu("menu")
          setStylePanelOpen(false)
          void loadProjects()
        }}
        theme={activeProject?.theme || "default"}
        onChangeTheme={(theme) => updateProjectStyle({ theme })}
        stylePanelOpen={stylePanelOpen}
        onToggleStylePanel={() => setStylePanelOpen((open) => !open)}
        undoCount={undoStack.length}
        onUndo={handleUndo}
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
