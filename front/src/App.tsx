import { useState, useEffect, useCallback, useRef } from "react"
import Map from "./Map"
import ToolBar from "./ToolBar"
import StylePanel from "./StylePanel"
import SearchBar from "./SearchBar"
import ShortcutsModal from "./ShortcutsModal"
import NotFoundPage from "./NotFoundPage"
import ProjectPreloader from "./ProjectPreloader"
import DashboardLayout from "./DashboardLayout"
import AuthPage from "./AuthPage"
import CanvasOverlays from "./CanvasOverlays"
import {
  DialogModal,
  ToastStack,
  type DialogRequest,
  type ToastItem,
} from "./ToastAndDialog"
import { DEFAULT_THEME } from "./stickers"
import { navigateRoute, useAppRoute, type DashboardTab } from "./router"
import { useI18n } from "./i18nContext"
import {
  exportBoardAsJson,
  exportBoardAsPng,
  exportBoardAsSvg,
} from "./utils/exportBoard"
import type { ArrowMode, Mode, ProjectRestoredPayload, UserProfile } from "./types"
import { toggleCardReaction } from "./fetch"
import VersionHistoryPanel from "./VersionHistoryPanel"
import CardCommentsDrawer from "./CardCommentsDrawer"
import {
  apiFetchDeletePath,
  apiFetchGet,
  apiFetchPatch,
  apiFetchPost,
  clearAuthTokens,
  hasStoredSession,
  setAuthExpiredListener,
} from "./fetch"
import { getErrorMessage, useProjectData } from "./hooks/useProjectData"
import { useCollabSync } from "./hooks/useCollabSync"
import { useCanvasShortcuts } from "./hooks/useCanvasShortcuts"

function hasOAuthRedirectParams(): boolean {
  const params = new URLSearchParams(window.location.search)
  const state = params.get("state")
  return Boolean(params.get("code") && (state === "oauth_google" || state === "oauth_github"))
}

function App() {
  const { t, locale } = useI18n()
  const route = useAppRoute(locale)
  const [isAuthenticated, setIsAuthenticated] = useState(() => hasStoredSession())
  const [user, setUser] = useState<UserProfile | null>(null)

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
  const [focusTarget, setFocusTarget] = useState<{ x: number; y: number; seq: number } | null>(null)
  const [cameraCommand, setCameraCommand] = useState<{
    kind: "zoom_in" | "zoom_out" | "zoom_reset" | "fit"
    seq: number
  } | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [dialog, setDialog] = useState<DialogRequest | null>(null)
  const [autoEditCardId, setAutoEditCardId] = useState<number | null>(null)
  const [editingCardId, setEditingCardId] = useState<number | null>(null)
  const [followingChannel, setFollowingChannel] = useState<string | null>(null)
  const toastIdRef = useRef(1)
  const editingCardIdRef = useRef<number | null>(null)
  const viewportCenterRef = useRef<(() => { x: number; y: number }) | null>(null)
  const mouseWorldPosRef = useRef<{ x: number; y: number } | null>(null)

  const showAuthView = !isAuthenticated && (route.kind === "auth" || hasOAuthRedirectParams())
  const modeMenu: "menu" | "canevas" =
    route.kind === "dashboard" || route.kind === "auth" ? "menu" : "canevas"
  const activeTab: DashboardTab = route.kind === "dashboard" ? route.tab : "accueil"

  const pushToast = useCallback((message: string, kind: ToastItem["kind"] = "info") => {
    const id = toastIdRef.current++
    setToasts((prev) => {
      const filtered = prev.filter((item) => item.message !== message)
      return [...filtered.slice(-2), { id, kind, message }]
    })
    window.setTimeout(
      () => {
        setToasts((prev) => prev.filter((item) => item.id !== id))
      },
      kind === "error" ? 5000 : 2600,
    )
  }, [])

  const handleEditingCardChange = useCallback((cardId: number | null) => {
    editingCardIdRef.current = cardId
    setEditingCardId(cardId)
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

  const openCardCustomization = useCallback((id: number) => {
    setSelectedIds([id])
    setSelectedWire(null)
    setStylePanelOpen(true)
  }, [])

  const triggerCameraCommand = useCallback(
    (kind: "zoom_in" | "zoom_out" | "zoom_reset" | "fit") => {
      setCameraCommand((prev) => ({ kind, seq: (prev?.seq ?? 0) + 1 }))
    },
    [],
  )

  const data = useProjectData({
    route,
    locale,
    isAuthenticated,
    selectedIds,
    defaultArrowMode,
    setSelectedIds,
    setSelectedWire,
    pushToast,
  })

  const {
    clearRemoteProjectView,
    setProjects,
    createMindmapChild,
    createMindmapSibling,
    quickConnectCreateCard,
  } = data

  const isReadOnly = data.activeProject?.my_role === "viewer"
  const canUseServerFeatures = isAuthenticated && !data.isGuest && !data.isLocalOnly
  const effectiveMode: Mode = isReadOnly ? "select" : mode
  const effectiveStylePanelOpen = !isReadOnly && stylePanelOpen

  const handleMindmapTab = useCallback(
    async (cardId: number) => {
      if (isReadOnly) return
      const createdId = await createMindmapChild(cardId)
      if (createdId !== null) {
        setAutoEditCardId(createdId)
      }
    },
    [isReadOnly, createMindmapChild],
  )

  const handleMindmapEnter = useCallback(
    async (cardId: number) => {
      if (isReadOnly) return
      const createdId = await createMindmapSibling(cardId)
      if (createdId !== null) {
        setAutoEditCardId(createdId)
      }
    },
    [isReadOnly, createMindmapSibling],
  )

  const handleQuickConnectCreateCard = useCallback(
    (fromId: number, fromSide: "n" | "s" | "e" | "w", x: number, y: number) => {
      if (isReadOnly) return
      void quickConnectCreateCard(fromId, fromSide, x, y).then((createdId) => {
        if (createdId !== null) {
          setAutoEditCardId(createdId)
        }
      })
    },
    [isReadOnly, quickConnectCreateCard],
  )

  const handleAutoEditConsumed = useCallback(() => {
    setAutoEditCardId(null)
  }, [])

  const handleRemoteProjectDeleted = useCallback(
    (deletedProjectId: number) => {
      clearRemoteProjectView()
      setProjects((prev) => prev.filter((p) => p.id !== deletedProjectId))
      setSelectedIds([])
      setSelectedWire(null)
      setStylePanelOpen(false)
      setFollowingChannel(null)
      navigateRoute({ kind: "dashboard", tab: data.isGuest ? "accueil" : "projets" }, locale, true)
      pushToast(t("toast.projectDeletedRemote"), "error")
    },
    [clearRemoteProjectView, setProjects, data.isGuest, locale, pushToast, t],
  )

  const handleCollabRevoked = useCallback(() => {
    setFollowingChannel(null)
    pushToast(t("collab.revoked"), "error")
  }, [pushToast, t])

  const [historyOpen, setHistoryOpen] = useState(false)
  const [commentsCardId, setCommentsCardId] = useState<number | null>(null)
  const [commentsRefreshKey, setCommentsRefreshKey] = useState(0)
  const localRestoreRef = useRef(false)

  const applyRestoredState = useCallback(
    (payload: ProjectRestoredPayload) => {
      data.setWires(payload.wires)
      data.setProjects((prev) => prev.map((p) => (p.id === payload.project.id ? payload.project : p)))
      data.setCollabProject((prev) => (prev && prev.id === payload.project.id ? payload.project : prev))
      setSelectedIds([])
      setSelectedWire(null)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.setWires, data.setProjects, data.setCollabProject],
  )

  const handleRemoteRestored = useCallback(
    (payload: ProjectRestoredPayload) => {
      applyRestoredState(payload)
      if (!localRestoreRef.current) pushToast(t("history.restoredRemote"), "info")
    },
    [applyRestoredState, pushToast, t],
  )

  const handleLocalRestored = useCallback(
    (payload: ProjectRestoredPayload) => {
      localRestoreRef.current = true
      window.setTimeout(() => {
        localRestoreRef.current = false
      }, 3000)
      data.setCards(payload.cards)
      applyRestoredState(payload)
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.setCards, applyRestoredState],
  )

  const handleCardCommentsChanged = useCallback((cardId: number) => {
    setCommentsCardId((current) => {
      if (current === cardId) setCommentsRefreshKey((k) => k + 1)
      return current
    })
  }, [])

  const handleCommentsCountChange = useCallback(
    (cardId: number, unresolved: number) => {
      data.setCards((prev) =>
        prev.map((c) =>
          c.id === cardId && c.unresolved_comments_count !== unresolved
            ? { ...c, unresolved_comments_count: unresolved }
            : c,
        ),
      )
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.setCards],
  )

  const handleToggleReaction = useCallback(
    (cardId: number, emoji: string) => {
      toggleCardReaction(cardId, emoji)
        .then((summary) => {
          data.setCards((prev) =>
            prev.map((c) => (c.id === cardId ? { ...c, reactions: summary } : c)),
          )
        })
        .catch((err: unknown) => {
          pushToast(getErrorMessage(err, t("reactions.error")), "error")
        })
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.setCards, pushToast, t],
  )

  const {
    collabParticipants,
    remoteParticipants,
    remoteSelections,
    remoteViewports,
    cursorStore,
    collabConnected,
    collabStatus,
    sendCursor,
    sendViewport,
    liveSocketToken,
  } = useCollabSync({
    modeMenu,
    collabToken: data.collabToken,
    isLocalOnly: data.isLocalOnly,
    projects: data.projects,
    activeProjectId: data.activeProjectId,
    displayName: user?.username || t("common.guest"),
    editingCardIdRef,
    selectedIds,
    editingCardId: isReadOnly ? null : editingCardId,
    setCards: data.setCards,
    setWires: data.setWires,
    setProjects: data.setProjects,
    setCollabProject: data.setCollabProject,
    onProjectDeleted: handleRemoteProjectDeleted,
    onCollabRevoked: handleCollabRevoked,
    onProjectRestored: handleRemoteRestored,
    onCardCommentsChanged: handleCardCommentsChanged,
  })

  const followedCollaborator =
    followingChannel && collabConnected
      ? (remoteParticipants.find((p) => p.channel === followingChannel) ?? null)
      : null
  const effectiveFollowingChannel = followedCollaborator ? followedCollaborator.channel : null
  const followedViewport = effectiveFollowingChannel
    ? (remoteViewports[effectiveFollowingChannel] ?? null)
    : null

  const handleToggleFollow = useCallback((channel: string) => {
    setFollowingChannel((prev) => (prev === channel ? null : channel))
  }, [])

  const handleStopFollowing = useCallback(() => {
    setFollowingChannel(null)
  }, [])

  useCanvasShortcuts({
    enabled: modeMenu === "canevas",
    readOnly: isReadOnly,
    cards: data.cards,
    wires: data.wires,
    selectedIds,
    selectedWire,
    mode: effectiveMode,
    snapToGrid,
    shortcutsOpen,
    searchOpen,
    stylePanelOpen: effectiveStylePanelOpen,
    mouseWorldPosRef,
    viewportCenterRef,
    setSelectedIds,
    setSelectedWire,
    setMode,
    setSnapToGrid,
    setShortcutsOpen,
    setSearchOpen,
    setStylePanelOpen,
    setToolbarCollapsed,
    handleUndo: data.handleUndo,
    handleRedo: data.handleRedo,
    copySelectedCards: data.copySelectedCards,
    hasClipboardCards: data.hasClipboardCards,
    pasteClipboard: data.pasteClipboard,
    addImageCardsFromFiles: data.addImageCardsFromFiles,
    onMindmapTab: handleMindmapTab,
    onMindmapEnter: handleMindmapEnter,
    duplicateSelectedCards: data.duplicateSelectedCards,
    removeCard: data.removeCard,
    removeWire: data.removeWire,
    addCard: data.addCard,
    updateCardsPositions: data.updateCardsPositions,
    saveCardsPositions: data.saveCardsPositions,
    triggerCameraCommand,
    pushToast,
  })

  useEffect(() => {
    if (!isAuthenticated) return
    let active = true
    apiFetchGet("me/")
      .then((profile: UserProfile) => {
        if (active) setUser(profile)
      })
      .catch(() => {
        // Handled by auth expiration listener if 401
      })
    return () => {
      active = false
    }
  }, [isAuthenticated])

  const { resetSessionData, saveCardImageUrl, addSticker } = data

  const handleAddStickerAtCenter = useCallback(
    (stickerId: string, defaultColor: string) => {
      const center = viewportCenterRef.current?.()
      void addSticker(stickerId, defaultColor, center)
    },
    [addSticker],
  )

  const handleAddStickerAt = useCallback(
    (stickerId: string, defaultColor: string, x: number, y: number) => {
      void addSticker(stickerId, defaultColor, { x, y })
    },
    [addSticker],
  )

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key !== "access_token") return
      if (!e.newValue) {
        setIsAuthenticated(false)
        setUser(null)
        resetSessionData()
        navigateRoute({ kind: "dashboard", tab: "accueil" }, locale, true)
      } else {
        setIsAuthenticated(true)
      }
    }
    window.addEventListener("storage", onStorage)
    return () => window.removeEventListener("storage", onStorage)
  }, [locale, resetSessionData])

  const handleLogout = useCallback(() => {
    clearAuthTokens()
    setIsAuthenticated(false)
    setUser(null)
    resetSessionData()
    navigateRoute({ kind: "dashboard", tab: "accueil" }, locale)
  }, [locale, resetSessionData])

  useEffect(() => {
    setAuthExpiredListener(handleLogout)
    return () => setAuthExpiredListener(null)
  }, [handleLogout])

  const updateProfile = useCallback(async (profileData: { username: string; email: string }) => {
    const updated: UserProfile = await apiFetchPatch("me/", profileData)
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

  const handleLoginSuccess = useCallback(() => {
    const hadGuestWork = data.cards.length > 0 && !data.sharedProject && !data.collabProject
    const guestSnap = data.guestProject
    const guestCards = data.cards
    const guestWires = data.wires
    const cloneTask = data.pendingCloneAfterLogin

    setIsAuthenticated(true)

    if (cloneTask) {
      void data.cloneSharedProject(
        cloneTask.token,
        cloneTask.project,
        cloneTask.cards,
        cloneTask.wires,
      )
      return
    }

    if (hadGuestWork) {
      navigateRoute({ kind: "dashboard", tab: "projets" }, locale, true)
      setDialog({
        kind: "confirm",
        title: t("guest.importTitle"),
        message: t("guest.importMessage"),
        confirmLabel: t("guest.importConfirm"),
        onConfirm: () => {
          void data.importGuestCanvas(guestSnap, guestCards, guestWires).then(() =>
            pushToast(t("guest.importSuccess"), "success"),
          )
        },
      })
    } else {
      navigateRoute({ kind: "dashboard", tab: "projets" }, locale, true)
    }
  }, [data, locale, pushToast, t])

  const handleRequestImageUrl = useCallback(
    (cardId: number, currentUrl: string) => {
      setDialog({
        kind: "prompt",
        title: t("card.imageUrlTitle"),
        message: t("card.imageUrlMessage"),
        initialValue: currentUrl,
        placeholder: "https://...",
        confirmLabel: t("common.apply"),
        onConfirm: (value) => {
          saveCardImageUrl(cardId, value.trim())
          pushToast(t("card.imageUrlUpdated"), "success")
        },
      })
    },
    [saveCardImageUrl, pushToast, t],
  )

  useEffect(() => {
    let pageTitle = "Junie"
    if (route.kind === "not_found") {
      pageTitle = "404 — Junie"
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
    } else if (data.activeProject?.title) {
      pageTitle = `${data.activeProject.title} — Junie`
    }
    document.title = pageTitle
  }, [route, data.activeProject?.title, t])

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
        onModeChange={(nextMode) => navigateRoute({ kind: "auth", mode: nextMode }, locale, true)}
        onLoginSuccess={handleLoginSuccess}
        onCancel={() => navigateRoute({ kind: "dashboard", tab: "accueil" }, locale)}
      />
    )
  }

  if (route.kind === "project" && !isAuthenticated) {
    return (
      <AuthPage
        initialMode="login"
        onModeChange={(nextMode) => navigateRoute({ kind: "auth", mode: nextMode }, locale, true)}
        onLoginSuccess={() => setIsAuthenticated(true)}
        onCancel={() => navigateRoute({ kind: "dashboard", tab: "accueil" }, locale)}
      />
    )
  }

  if (data.isLoadingProject && modeMenu === "menu") {
    return <ProjectPreloader />
  }

  if (modeMenu === "menu" || data.activeProjectId === null) {
    if (data.isLoadingProject) {
      return <ProjectPreloader />
    }
    return (
      <>
        <DashboardLayout
          activeTab={activeTab}
          onChangeTab={(tab) => navigateRoute({ kind: "dashboard", tab }, locale)}
          isGuest={data.isGuest}
          user={user}
          projets={data.displayedProjects}
          error={data.projectError}
          isCreatingProject={data.isCreatingProject}
          onOuvrirProjet={data.openProject}
          onCreerProjet={data.createProject}
          onRenommerProjet={data.renameProject}
          onUpdateProjectDetails={data.updateProjectDetails}
          onTogglePublic={data.toggleProjectPublic}
          onCopyPublicProject={data.copyPublicProject}
          onSupprimerProjet={data.deleteProject}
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

  const activeSelectedCards = data.cards.filter((c) => selectedIds.includes(c.id))
  const activeSelectedWire = data.wires.find((w) => w.id === selectedWire) ?? null

  return (
    <div
      data-theme={data.activeProject?.theme || DEFAULT_THEME}
      className="relative w-screen h-screen overflow-hidden"
    >
      {data.isLoadingProject && <ProjectPreloader projectTitle={data.activeProject?.title} />}

      <CanvasOverlays
        activeProject={data.activeProject}
        activeSelectedWire={activeSelectedWire}
        mode={effectiveMode}
        defaultArrowMode={defaultArrowMode}
        isReadOnly={isReadOnly}
        isCollabView={data.isCollabView}
        isSharedView={data.isSharedView}
        isGuest={data.isGuest}
        isLocalOnly={data.isLocalOnly}
        hasLiveSocket={Boolean(liveSocketToken)}
        collabParticipants={collabParticipants}
        collabConnected={collabConnected}
        collabStatus={collabStatus}
        followedCollaborator={followedCollaborator}
        onStopFollowing={handleStopFollowing}
        saveStatus={data.saveStatus}
        toasts={toasts}
        onDismissToast={(id) => setToasts((prev) => prev.filter((item) => item.id !== id))}
        onChangeDefaultArrowMode={setDefaultArrowMode}
        onExitConnectMode={() => setMode("select")}
        onRequestCloneShared={data.handleRequestCloneShared}
        onOpenAuth={() => navigateRoute({ kind: "auth", mode: "login" }, locale)}
        onUpdateWireStyle={data.updateWireStyle}
        onRemoveWire={(id) => void data.removeWire(id)}
        onOpenStylePanel={() => {
          if (!isReadOnly) setStylePanelOpen(true)
        }}
      />

      <Map
        cards={data.cards}
        selectedIds={selectedIds}
        setSelectedIds={setSelectedIds}
        toggleCardSelection={toggleCardSelection}
        readOnly={isReadOnly}
        snapToGrid={snapToGrid}
        addCardAt={data.addCardAt}
        onAddStickerAt={handleAddStickerAt}
        onDropImageFiles={(files, coords) => void data.addImageCardsFromFiles(files, coords)}
        onQuickConnectCreateCard={handleQuickConnectCreateCard}
        onAlignCards={data.alignSelectedCards}
        onDistributeCards={data.distributeSelectedCards}
        viewportCenterRef={viewportCenterRef}
        mouseWorldPosRef={mouseWorldPosRef}
        autoEditCardId={isReadOnly ? null : autoEditCardId}
        onAutoEditConsumed={handleAutoEditConsumed}
        updateCardsPositions={data.updateCardsPositions}
        saveCardsPositions={data.saveCardsPositions}
        updateCardText={data.updateCardText}
        saveCardText={data.saveCardText}
        uploadCardImage={data.uploadCardImage}
        saveCardImageUrl={data.saveCardImageUrl}
        updateCardPositionAndSize={data.updateCardPositionAndSize}
        saveCardPositionAndSize={data.saveCardPositionAndSize}
        changeCardZIndex={data.changeCardZIndex}
        openCardCustomization={openCardCustomization}
        removeCard={data.removeCard}
        mode={effectiveMode}
        wires={data.wires}
        addWire={data.addWire}
        selectedWire={selectedWire}
        setSelectedWire={setSelectedWire}
        backgroundColor={data.activeProject?.background_color}
        backgroundPattern={data.activeProject?.background_pattern}
        defaultWireColor={data.activeProject?.wire_color}
        defaultWireStyle={data.activeProject?.wire_style}
        focusTarget={focusTarget}
        cameraCommand={cameraCommand}
        cursorStore={cursorStore}
        remoteSelections={remoteSelections}
        followedViewport={followedViewport}
        onStopFollowing={handleStopFollowing}
        onViewportChange={liveSocketToken ? sendViewport : undefined}
        onPointerMoveWorld={liveSocketToken ? sendCursor : undefined}
        onRequestImageUrl={handleRequestImageUrl}
        onEditingCardChange={handleEditingCardChange}
        onOpenComments={canUseServerFeatures ? setCommentsCardId : undefined}
        onToggleReaction={canUseServerFeatures ? handleToggleReaction : undefined}
      />

      <ToolBar
        readOnly={isReadOnly}
        projectTitle={data.activeProject?.title || "Junie"}
        onRenameProject={
          isReadOnly ? undefined : (nextTitle) => data.updateProjectStyle({ title: nextTitle })
        }
        addCard={data.addCard}
        onAddSticker={handleAddStickerAtCenter}
        mode={effectiveMode}
        setMode={setMode}
        clearSelection={() => setSelectedIds([])}
        selectedCount={selectedIds.length}
        onDuplicateSelected={() => void data.duplicateSelectedCards()}
        snapToGrid={snapToGrid}
        onToggleSnapToGrid={() => setSnapToGrid((prev) => !prev)}
        collapsed={toolbarCollapsed}
        onToggleCollapsed={() => setToolbarCollapsed((prev) => !prev)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenSearch={() => setSearchOpen(true)}
        onExportPng={() => {
          if (data.activeProject) {
            void exportBoardAsPng(data.activeProject, data.cards, data.wires)
              .then(() => pushToast(t("export.pngSuccess"), "success"))
              .catch((err: unknown) =>
                pushToast(getErrorMessage(err, t("export.pngError")), "error"),
              )
          }
        }}
        onExportSvg={() => {
          if (data.activeProject) {
            void exportBoardAsSvg(data.activeProject, data.cards, data.wires)
            pushToast(t("export.svgSuccess"), "success")
          }
        }}
        onExportJson={() => {
          if (data.activeProject) {
            exportBoardAsJson(data.activeProject, data.cards, data.wires)
            pushToast(t("export.jsonSuccess"), "success")
          }
        }}
        onImportJson={(file) => void data.importBoardJson(file)}
        isImportingJson={data.isImportingJson}
        onRetourMenu={() => {
          if (data.isSharedView || data.isCollabView) {
            data.clearRemoteProjectView()
          }
          setStylePanelOpen(false)
          setFollowingChannel(null)
          navigateRoute({ kind: "dashboard", tab: data.isGuest ? "accueil" : "projets" }, locale)
          if (!data.isGuest) {
            void data.loadProjects()
          }
        }}
        theme={data.activeProject?.theme || DEFAULT_THEME}
        onChangeTheme={(theme) => data.updateProjectStyle({ theme })}
        stylePanelOpen={effectiveStylePanelOpen}
        onToggleStylePanel={() => {
          if (!isReadOnly) setStylePanelOpen((open) => !open)
        }}
        undoCount={data.undoCount}
        redoCount={data.redoCount}
        onUndo={data.handleUndo}
        onRedo={data.handleRedo}
        shareToken={!data.isLocalOnly ? data.activeProject?.share_token : undefined}
        collabToken={!data.isLocalOnly ? data.activeProject?.collab_token : undefined}
        collabParticipants={collabParticipants}
        remoteParticipants={remoteParticipants}
        followingChannel={effectiveFollowingChannel}
        onToggleFollow={handleToggleFollow}
        collabConnected={collabConnected}
        collabStatus={collabStatus}
        onToggleHistory={canUseServerFeatures ? () => setHistoryOpen((open) => !open) : undefined}
        historyOpen={historyOpen}
      />

      {historyOpen && canUseServerFeatures && data.activeProject && (
        <VersionHistoryPanel
          project={data.activeProject}
          canEdit={!isReadOnly}
          onClose={() => setHistoryOpen(false)}
          onRestored={handleLocalRestored}
          onToast={pushToast}
        />
      )}

      {commentsCardId !== null && canUseServerFeatures && (
        <CardCommentsDrawer
          key={commentsCardId}
          cardId={commentsCardId}
          cardLabel={(data.cards.find((c) => c.id === commentsCardId)?.text ?? "").slice(0, 60)}
          currentUserId={user?.id ?? null}
          role={data.activeProject?.my_role}
          refreshKey={commentsRefreshKey}
          onClose={() => setCommentsCardId(null)}
          onCountChange={handleCommentsCountChange}
          onToast={pushToast}
        />
      )}

      {searchOpen && (
        <SearchBar
          cards={data.cards}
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

      {effectiveStylePanelOpen && data.activeProject && (
        <StylePanel
          project={data.activeProject}
          selectedCards={activeSelectedCards}
          selectedWire={activeSelectedWire}
          defaultArrowMode={defaultArrowMode}
          onChangeDefaultArrowMode={setDefaultArrowMode}
          onClose={() => setStylePanelOpen(false)}
          onUpdateProject={data.updateProjectStyle}
          onUpdateCard={data.updateCardStyle}
          onPreviewCard={data.previewCardStyle}
          onCommitCard={data.commitCardStyle}
          onUpdateCardsBulk={data.updateCardsStyleBulk}
          onPreviewCardsBulk={data.previewCardsBulk}
          onCommitCardsBulk={data.commitCardsBulk}
          onAlignCards={data.alignSelectedCards}
          onDistributeCards={data.distributeSelectedCards}
          onUpdateWire={data.updateWireStyle}
          onPreviewWire={data.previewWireStyle}
          onCommitWire={data.commitWireStyle}
          onAddSticker={handleAddStickerAtCenter}
        />
      )}

      {shortcutsOpen && <ShortcutsModal onClose={() => setShortcutsOpen(false)} />}
      {dialog && <DialogModal dialog={dialog} onClose={() => setDialog(null)} />}
    </div>
  )
}

export default App
