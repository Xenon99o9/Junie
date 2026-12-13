import { useState, useEffect } from "react"
import type { Locale } from "./i18nContext"

export type DashboardTab = "accueil" | "projets" | "communaute" | "apropos"

export type AppRoute =
  | { kind: "dashboard"; tab: DashboardTab }
  | { kind: "auth"; mode: "login" | "register" }
  | { kind: "guest_canvas" }
  | { kind: "project"; projectId: number }
  | { kind: "shared"; token: string }
  | { kind: "collab"; token: string }
  | { kind: "not_found"; path: string }

export function buildRoutePath(route: AppRoute, locale: Locale): string {
  const prefix = `/${locale}`
  switch (route.kind) {
    case "dashboard":
      if (locale === "en") {
        if (route.tab === "accueil") return `${prefix}/home`
        if (route.tab === "projets") return `${prefix}/projects`
        if (route.tab === "communaute") return `${prefix}/community`
        return `${prefix}/about`
      }
      if (route.tab === "accueil") return `${prefix}/accueil`
      if (route.tab === "projets") return `${prefix}/projets`
      if (route.tab === "communaute") return `${prefix}/communaute`
      return `${prefix}/a-propos`
    case "auth":
      if (locale === "en") {
        return route.mode === "login" ? `${prefix}/login` : `${prefix}/signup`
      }
      return route.mode === "login" ? `${prefix}/connexion` : `${prefix}/inscription`
    case "guest_canvas":
      return locale === "en" ? `${prefix}/canvas` : `${prefix}/canevas`
    case "project":
      return locale === "en"
        ? `${prefix}/project/${route.projectId}`
        : `${prefix}/projet/${route.projectId}`
    case "shared":
      return locale === "en"
        ? `${prefix}/share/${route.token}`
        : `${prefix}/partage/${route.token}`
    case "collab":
      return `${prefix}/collab/${route.token}`
    case "not_found":
      return route.path
  }
}

export function getTabPath(tab: DashboardTab, locale: Locale): string {
  return buildRoutePath({ kind: "dashboard", tab }, locale)
}

export function parseLocation(
  pathname: string,
  search: string,
): { route: AppRoute; urlLocale: Locale | null; needsCanonicalRedirect: boolean } {
  const params = new URLSearchParams(search)

  const queryShare = params.get("share")
  if (queryShare) {
    return {
      route: { kind: "shared", token: queryShare },
      urlLocale: null,
      needsCanonicalRedirect: true,
    }
  }
  const queryCollab = params.get("collab")
  if (queryCollab) {
    return {
      route: { kind: "collab", token: queryCollab },
      urlLocale: null,
      needsCanonicalRedirect: true,
    }
  }

  const trimmed = pathname.replace(/\/+$/, "") || "/"
  if (trimmed === "/") {
    return {
      route: { kind: "dashboard", tab: "accueil" },
      urlLocale: null,
      needsCanonicalRedirect: true,
    }
  }

  let urlLocale: Locale | null = null
  let rest = trimmed
  const localePrefix = trimmed.match(/^\/(fr|en)(\/.*)?$/)
  if (localePrefix) {
    urlLocale = localePrefix[1] as Locale
    rest = localePrefix[2] || "/"
  }

  if (rest === "/" || rest === "/accueil" || rest === "/home") {
    return {
      route: { kind: "dashboard", tab: "accueil" },
      urlLocale,
      needsCanonicalRedirect: !urlLocale || rest === "/",
    }
  }
  if (rest === "/projets" || rest === "/projects") {
    return {
      route: { kind: "dashboard", tab: "projets" },
      urlLocale,
      needsCanonicalRedirect: !urlLocale,
    }
  }
  if (rest === "/communaute" || rest === "/community") {
    return {
      route: { kind: "dashboard", tab: "communaute" },
      urlLocale,
      needsCanonicalRedirect: !urlLocale,
    }
  }
  if (rest === "/a-propos" || rest === "/about") {
    return {
      route: { kind: "dashboard", tab: "apropos" },
      urlLocale,
      needsCanonicalRedirect: !urlLocale,
    }
  }
  if (rest === "/connexion" || rest === "/login") {
    return {
      route: { kind: "auth", mode: "login" },
      urlLocale,
      needsCanonicalRedirect: !urlLocale,
    }
  }
  if (rest === "/inscription" || rest === "/signup") {
    return {
      route: { kind: "auth", mode: "register" },
      urlLocale,
      needsCanonicalRedirect: !urlLocale,
    }
  }
  if (rest === "/canevas" || rest === "/canvas") {
    return {
      route: { kind: "guest_canvas" },
      urlLocale,
      needsCanonicalRedirect: !urlLocale,
    }
  }

  const projectMatch = rest.match(/^\/(?:projet|project)\/(\d+)$/)
  if (projectMatch) {
    return {
      route: { kind: "project", projectId: Number(projectMatch[1]) },
      urlLocale,
      needsCanonicalRedirect: !urlLocale,
    }
  }

  const sharedMatch = rest.match(/^\/(?:partage|share)\/([^/]+)$/)
  if (sharedMatch) {
    return {
      route: { kind: "shared", token: sharedMatch[1] },
      urlLocale,
      needsCanonicalRedirect: !urlLocale,
    }
  }

  const collabMatch = rest.match(/^\/collab\/([^/]+)$/)
  if (collabMatch) {
    return {
      route: { kind: "collab", token: collabMatch[1] },
      urlLocale,
      needsCanonicalRedirect: !urlLocale,
    }
  }

  return {
    route: { kind: "not_found", path: trimmed },
    urlLocale,
    needsCanonicalRedirect: false,
  }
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

export function navigateRoute(route: AppRoute, locale: Locale, replace = false) {
  navigateTo(buildRoutePath(route, locale), replace)
}

export function useAppRoute(locale: Locale): AppRoute {
  const [route, setRoute] = useState<AppRoute>(
    () => parseLocation(window.location.pathname, window.location.search).route,
  )

  useEffect(() => {
    const sync = () => {
      const parsed = parseLocation(window.location.pathname, window.location.search)
      setRoute(parsed.route)
      if (parsed.needsCanonicalRedirect && parsed.route.kind !== "not_found") {
        const canonical = buildRoutePath(parsed.route, parsed.urlLocale ?? locale)
        if (window.location.pathname !== canonical || window.location.search !== "") {
          // Preserve OAuth callback query params if present
          const params = new URLSearchParams(window.location.search)
          if (!params.get("code")) {
            window.history.replaceState({}, document.title, canonical)
          }
        }
      }
    }
    sync()
    window.addEventListener("popstate", sync)
    return () => window.removeEventListener("popstate", sync)
  }, [locale])

  return route
}
