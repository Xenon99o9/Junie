export const API_BASE_URL = "http://localhost:8000/api/"

async function apiRequest(
  path: string,
  options: RequestInit,
  buildErrorMessage: (response: Response, details: string) => string,
) {
  const response = await fetch(`${API_BASE_URL}${path}`, options)

  if (!response.ok) {
    const details = await response.text()
    throw new Error(buildErrorMessage(response, details))
  }

  if (response.status === 204) {
    return true
  }

  return await response.json()
}

// Récupérer des données (GET)
export function apiFetchGet(endpoint: string) {
  return apiRequest(endpoint, {}, () => "Erreur lors de la requête")
}

// Envoyer de la donnée (POST)
export function apiFetchPost(endpoint: string, data: unknown) {
  return apiRequest(
    endpoint,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
    () => "Erreur lors de l'envoi des données",
  )
}

// Mettre à jour une donnée précise (ex: apiFetchUpdate("cards", 5, {...}))
export function apiFetchUpdate(resource: string, id: number, data: unknown) {
  return apiRequest(
    `${resource}/${id}/`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    },
    (response, details) => {
      const message = `Erreur lors de la mise à jour de ${resource} (ID: ${id}, HTTP ${response.status})`
      return details ? `${message}: ${details}` : message
    },
  )
}

// Supprimer une donnée précise (ex: apiFetchDelete("wires", 12))
export function apiFetchDelete(resource: string, id: number) {
  return apiRequest(
    `${resource}/${id}/`,
    { method: "DELETE" },
    () => `Erreur lors de la suppression de ${resource} (ID: ${id})`,
  )
}
