import { useState, useEffect } from "react"

export type DashboardTab = "accueil" | "projets" | "communaute" | "apropos"

export type AppRoute =
  | { kind: "dashboard"; tab: DashboardTab }
  | { kind: "auth"; mode: "login" | "register" }
  | { kind: "guest_canvas" }
  | { kind: "project"; projectId: number }
  | { kind: "shared"; token: string }
  | { kind: "collab"; token: string }

export const TAB_PATHS: Record<DashboardTab, string> = {
  accueil: "/accueil",
  projets: "/projets",
  communaute: "/communaute",
  apropos: "/a-propos",
}

export function parseLocation(pathname: string, search: string): AppRoute {
  const params = new URLSearchParams(search)

  // Backward compatibility with legacy ?share= and ?collab= query links
  const queryShare = params.get("share")
  if (queryShare) {
    return { kind: "shared", token: queryShare }
  }
  const queryCollab = params.get("collab")
  if (queryCollab) {
    return { kind: "collab", token: queryCollab }
  }

  const normalized = pathname.replace(/\/+$/, "") || "/"

  if (normalized === "/" || normalized === "/accueil") {
    return { kind: "dashboard", tab: "accueil" }
  }
  if (normalized === "/projets") return { kind: "dashboard", tab: "projets" }
  if (normalized === "/communaute") return { kind: "dashboard", tab: "communaute" }
  if (normalized === "/a-propos") return { kind: "dashboard", tab: "apropos" }
  if (normalized === "/connexion") return { kind: "auth", mode: "login" }
  if (normalized === "/inscription") return { kind: "auth", mode: "register" }
  if (normalized === "/canevas") return { kind: "guest_canvas" }

  const projectMatch = normalized.match(/^\/projet\/(\d+)$/)
  if (projectMatch) {
    return { kind: "project", projectId: Number(projectMatch[1]) }
  }

  const sharedMatch = normalized.match(/^\/partage\/([^/]+)$/)
  if (sharedMatch) {
    return { kind: "shared", token: sharedMatch[1] }
  }

  const collabMatch = normalized.match(/^\/collab\/([^/]+)$/)
  if (collabMatch) {
    return { kind: "collab", token: collabMatch[1] }
  }

  return { kind: "dashboard", tab: "accueil" }
}

export function navigateTo(path: string, replace = false) {
  const target = path.startsWith("/") ? path : `/${path}`
  if (window.location.pathname === target && window.location.search === "") {
    return
  }
  if (replace) {
    window.history.replaceState({}, document.title, target)
  } else {
    window.history.pushState({}, document.title, target)
  }
  window.dispatchEvent(new PopStateEvent("popstate"))
}

export function useAppRoute(): AppRoute {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseLocation(window.location.pathname, window.location.search),
  )

  useEffect(() => {
    // Normalize legacy ?share= or ?collab= URLs into clean path URLs
    const params = new URLSearchParams(window.location.search)
    const share = params.get("share")
    const collab = params.get("collab")
    if (share) {
      window.history.replaceState({}, document.title, `/partage/${share}`)
    } else if (collab) {
      window.history.replaceState({}, document.title, `/collab/${collab}`)
    }

    const onPopState = () => {
      setRoute(parseLocation(window.location.pathname, window.location.search))
    }
    window.addEventListener("popstate", onPopState)
    return () => window.removeEventListener("popstate", onPopState)
  }, [])

  return route
}
