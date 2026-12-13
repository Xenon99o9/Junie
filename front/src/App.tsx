import { useState, useEffect, useCallback } from "react"
import Map from "./Map"
import ToolBar from "./ToolBar"
import DashboardLayout from "./DashboardLayout"
import type { Card, Wire, Mode, Side } from "./types"
import {
  apiFetchGet,
  apiFetchPost,
  apiFetchDelete,
  apiFetchUpdate,
  clearAuthTokens,
  hasStoredSession,
  setAuthExpiredListener,
} from "./fetch"
import AuthPage from "./AuthPage"

const DEFAULT_PROJECT_ID = 1

const getErrorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : fallback

function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(() => hasStoredSession())
  const [modeMenu, setModeMenu] = useState<"menu" | "canevas">("menu")

  const [cards, setCards] = useState<Card[]>([])
  const [wires, setWires] = useState<Wire[]>([])
  const [mode, setMode] = useState<Mode>("select")

  const [selected, setSelected] = useState<number | null>(null)
  const [selectedWire, setSelectedWire] = useState<number | null>(null)
  const [wireError, setWireError] = useState<string | null>(null)
  const [cardError, setCardError] = useState<string | null>(null)

  const handleLogout = useCallback(() => {
    clearAuthTokens()
    setIsAuthenticated(false)
    setModeMenu("menu")
    setCards([])
    setWires([])
    setSelected(null)
    setSelectedWire(null)
  }, [])

  useEffect(() => {
    setAuthExpiredListener(handleLogout)
    return () => setAuthExpiredListener(null)
  }, [handleLogout])

  useEffect(() => {
    if (!isAuthenticated) return
    let active = true

    apiFetchGet("wires/")
      .then((response: { results: Wire[] }) => {
        if (active) {
          setWires(response.results.filter((wire) => wire.project === DEFAULT_PROJECT_ID))
        }
      })
      .catch((error: unknown) => {
        if (active) {
          setWireError(getErrorMessage(error, "Erreur lors du chargement des wires"))
        }
      })

    apiFetchGet("cards/")
      .then((response: { results: Card[] }) => {
        if (active) {
          setCards(response.results.filter((card) => card.project === DEFAULT_PROJECT_ID))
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
  }, [isAuthenticated])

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

  const saveCardPosition = (id: number, x: number, y: number) =>
    saveCardPatch(id, { x, y })

  const updateCardText = (id: number, text: string) =>
    patchCardLocal(id, { text })

  const saveCardText = (id: number, text: string) =>
    saveCardPatch(id, { text })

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
  ) => saveCardPatch(id, { x, y, width, height })

  const addCard = async () => {
    const defaultCard = {
      project: DEFAULT_PROJECT_ID,
      text: "Text",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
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
        project: DEFAULT_PROJECT_ID,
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

  if (!isAuthenticated) {
    return <AuthPage onLoginSuccess={() => setIsAuthenticated(true)} />
  }

  if (modeMenu === "menu") {
    return (
      <DashboardLayout
        onOuvrirCanevas={() => setModeMenu("canevas")}
        onLogout={handleLogout}
      />
    )
  }

  const errorAlerts = [
    { key: "wire", message: wireError, topClass: "top-4" },
    { key: "card", message: cardError, topClass: "top-16" },
  ]

  return (
    <div className="relative w-screen h-screen overflow-hidden">
      <Map
        cards={cards}
        selected={selected}
        setSelected={setSelected}
        updateCardPosition={updateCardPosition}
        saveCardPosition={saveCardPosition}
        updateCardText={updateCardText}
        saveCardText={saveCardText}
        updateCardPositionAndSize={updateCardPositionAndSize}
        saveCardPositionAndSize={saveCardPositionAndSize}
        removeCard={removeCard}
        mode={mode}
        wires={wires}
        addWire={addWire}
        selectedWire={selectedWire}
        setSelectedWire={setSelectedWire}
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
        onRetourMenu={() => setModeMenu("menu")}
      />
    </div>
  )
}

export default App
