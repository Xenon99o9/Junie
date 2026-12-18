import type {
  Card,
  CardCommentItem,
  CardReactionSummary,
  PaginatedResponse,
  ProjectRestoredPayload,
  ProjectSnapshotItem,
  Projet,
} from "./types"
import { translate } from "./i18nContext"

function ensureTrailingSlash(url: string): string {
  return url.endsWith("/") ? url : `${url}/`
}

function resolveApiBaseUrl(): string {
  const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim()
  if (configured) {
    return ensureTrailingSlash(configured)
  }
  if (import.meta.env.PROD && typeof window !== "undefined") {
    return `${window.location.origin}/api/`
  }
  return "http://localhost:8000/api/"
}

function resolveWsBaseUrl(): string {
  const configured = (import.meta.env.VITE_WS_BASE_URL as string | undefined)?.trim()
  if (configured) {
    return ensureTrailingSlash(configured)
  }
  if (import.meta.env.PROD && typeof window !== "undefined") {
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:"
    return `${protocol}//${window.location.host}/ws/`
  }
  return "ws://localhost:8000/ws/"
}

export const API_BASE_URL = resolveApiBaseUrl()
export const WS_BASE_URL = resolveWsBaseUrl()

const ACCESS_TOKEN_KEY = "access_token"
const REFRESH_TOKEN_KEY = "refresh_token"

type AuthExpiredListener = () => void
let authExpiredListener: AuthExpiredListener | null = null
let refreshInFlight: Promise<string | null> | null = null
let activeCollabToken: string | null = null

export function setActiveCollabToken(token: string | null) {
  activeCollabToken = token
}

export function setAuthExpiredListener(listener: AuthExpiredListener | null) {
  authExpiredListener = listener
}

export function getAccessToken(): string | null {
  return localStorage.getItem(ACCESS_TOKEN_KEY)
}

export function getRefreshToken(): string | null {
  return localStorage.getItem(REFRESH_TOKEN_KEY)
}

export function setAuthTokens(access: string, refresh?: string) {
  localStorage.setItem(ACCESS_TOKEN_KEY, access)
  if (refresh) {
    localStorage.setItem(REFRESH_TOKEN_KEY, refresh)
  }
}

export function clearAuthTokens() {
  localStorage.removeItem(ACCESS_TOKEN_KEY)
  localStorage.removeItem(REFRESH_TOKEN_KEY)
}

export function hasStoredSession(): boolean {
  return Boolean(getAccessToken() || getRefreshToken())
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) {
    return refreshInFlight
  }

  const refresh = getRefreshToken()
  if (!refresh) {
    clearAuthTokens()
    authExpiredListener?.()
    return null
  }

  refreshInFlight = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}token/refresh/`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh }),
      })

      if (!response.ok) {
        clearAuthTokens()
        authExpiredListener?.()
        return null
      }

      const data = (await response.json()) as { access?: string; refresh?: string }
      if (!data.access) {
        clearAuthTokens()
        authExpiredListener?.()
        return null
      }

      setAuthTokens(data.access, data.refresh)
      return data.access
    } catch {
      return null
    } finally {
      refreshInFlight = null
    }
  })()

  return refreshInFlight
}

function buildHeaders(headers: HeadersInit | undefined, token: string | null): Headers {
  const merged = new Headers(headers)
  if (token) {
    merged.set("Authorization", `Bearer ${token}`)
  }
  if (activeCollabToken) {
    merged.set("X-Collab-Token", activeCollabToken)
  }
  return merged
}

export async function apiRequest(
  path: string,
  options: RequestInit,
  buildErrorMessage: (response: Response, details: string) => string,
  allowRetry = true,
) {
  const token = getAccessToken()
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers: buildHeaders(options.headers, token),
  })

  if (response.status === 401 && allowRetry && getRefreshToken()) {
    const newToken = await refreshAccessToken()
    if (newToken) {
      return apiRequest(path, options, buildErrorMessage, false)
    }
  }

  if (!response.ok) {
    const details = await response.text()
    throw new Error(buildErrorMessage(response, details))
  }

  if (response.status === 204) {
    return true
  }

  return await response.json()
}

export function apiFetchGet(endpoint: string) {
  return apiRequest(endpoint, {}, () => translate("api.errorRequest"))
}

export function apiFetchPost(endpoint: string, data: unknown) {
  return apiRequest(
    endpoint,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
    (response, details) => {
      const base = translate("api.errorPost", { status: response.status })
      return details ? `${base}: ${details}` : base
    },
  )
}

export function apiFetchUpdate(resource: string, id: number, data: unknown) {
  return apiRequest(
    `${resource}/${id}/`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
    (response, details) => {
      const message = translate("api.errorUpdateResource", {
        resource,
        id,
        status: response.status,
      })
      return details ? `${message}: ${details}` : message
    },
  )
}

export function apiFetchDelete(resource: string, id: number) {
  return apiRequest(
    `${resource}/${id}/`,
    { method: "DELETE" },
    () => translate("api.errorDeleteResource", { resource, id }),
  )
}

export function apiFetchPatch(endpoint: string, data: unknown) {
  return apiRequest(
    endpoint,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
    (response, details) => {
      const base = translate("api.errorPatch", { status: response.status })
      return details ? `${base}: ${details}` : base
    },
  )
}

export function apiFetchDeletePath(endpoint: string) {
  return apiRequest(
    endpoint,
    { method: "DELETE" },
    (response, details) => {
      const base = translate("api.errorDelete", { status: response.status })
      return details ? `${base}: ${details}` : base
    },
  )
}

export function apiFetchPatchFormData(resource: string, id: number, formData: FormData) {
  return apiRequest(
    `${resource}/${id}/`,
    {
      method: "PATCH",
      body: formData,
    },
    (response, details) => {
      const message = translate("api.errorUploadResource", {
        resource,
        id,
        status: response.status,
      })
      return details ? `${message}: ${details}` : message
    },
  )
}

function buildQueryString(params: Record<string, string | number | undefined>): string {
  const searchParams = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== "") {
      searchParams.set(key, String(value))
    }
  }
  const qs = searchParams.toString()
  return qs ? `?${qs}` : ""
}

export interface FetchProjectsParams {
  q?: string
  scope?: string
  ordering?: string
  page?: number
  page_size?: number
}

export function fetchProjectsFiltered(
  params: FetchProjectsParams = {},
): Promise<PaginatedResponse<Projet> | Projet[]> {
  const qs = buildQueryString({
    q: params.q?.trim(),
    scope: params.scope,
    ordering: params.ordering,
    page: params.page,
    page_size: params.page_size,
  })
  return apiFetchGet(`projects/${qs}`)
}

export interface FetchPublicProjectsParams {
  q?: string
  ordering?: string
  page?: number
  page_size?: number
}

export function fetchPublicProjects(
  params: FetchPublicProjectsParams = {},
): Promise<PaginatedResponse<Projet> | Projet[]> {
  const qs = buildQueryString({
    q: params.q?.trim(),
    ordering: params.ordering,
    page: params.page,
    page_size: params.page_size,
  })
  return apiFetchGet(`projects/public/${qs}`)
}

export function rotateShareToken(projectId: number): Promise<Projet> {
  return apiFetchPost(`projects/${projectId}/rotate-share-token/`, {})
}

export function rotateCollabToken(projectId: number): Promise<Projet> {
  return apiFetchPost(`projects/${projectId}/rotate-collab-token/`, {})
}

export function bulkUpdateCards(
  updates: Array<{ id: number } & Partial<Card>>,
): Promise<Card[]> {
  return apiFetchPatch("cards/bulk/", { updates })
}

export function fetchProjectSnapshots(projectId: number): Promise<ProjectSnapshotItem[]> {
  return apiFetchGet(`projects/${projectId}/snapshots/`)
}

export function createProjectSnapshot(
  projectId: number,
  label: string,
): Promise<ProjectSnapshotItem> {
  return apiFetchPost(`projects/${projectId}/snapshots/`, { label })
}

export function restoreProjectSnapshot(
  projectId: number,
  snapshotId: number,
): Promise<ProjectRestoredPayload> {
  return apiFetchPost(`projects/${projectId}/snapshots/${snapshotId}/restore/`, {})
}

export function fetchCardComments(cardId: number): Promise<CardCommentItem[]> {
  return apiFetchGet(`cards/${cardId}/comments/`)
}

export function createCardComment(cardId: number, content: string): Promise<CardCommentItem> {
  return apiFetchPost(`cards/${cardId}/comments/`, { content })
}

export function deleteCardComment(cardId: number, commentId: number): Promise<boolean> {
  return apiFetchDeletePath(`cards/${cardId}/comments/${commentId}/`)
}

export function resolveCardComment(
  cardId: number,
  commentId: number,
  resolved: boolean,
): Promise<CardCommentItem> {
  return apiFetchPost(`cards/${cardId}/comments/${commentId}/resolve/`, { resolved })
}

export function toggleCardReaction(
  cardId: number,
  emoji: string,
): Promise<CardReactionSummary[]> {
  return apiFetchPost(`cards/${cardId}/reactions/`, { emoji })
}
