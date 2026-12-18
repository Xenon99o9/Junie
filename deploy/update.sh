#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="${APP_DIR:-$(cd "$SCRIPT_DIR/.." && pwd)}"

cd "$APP_DIR"

git pull --ff-only
docker compose up -d --build

echo "Vérification de la santé du backend (/api/health/)..."
MAX_ATTEMPTS=20
for attempt in $(seq 1 "$MAX_ATTEMPTS"); do
    if docker compose exec -T backend curl -fsS http://127.0.0.1:8000/api/health/ >/dev/null 2>&1; then
        echo "Backend opérationnel (/api/health/ OK)."
        echo "Mise à jour terminée avec succès."
        exit 0
    fi
    sleep 2
done

echo "Erreur : le backend n'a pas répondu sur /api/health/ après ${MAX_ATTEMPTS} tentatives." >&2
docker compose logs --tail=50 backend >&2
exit 1
