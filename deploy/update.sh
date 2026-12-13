#!/usr/bin/env bash
set -euo pipefail

APP_DIR="${APP_DIR:-/var/www/junie}"

cd "$APP_DIR"
git fetch origin main
git checkout main
git pull --ff-only origin main

# Backend
"$APP_DIR/.venv/bin/pip" install -r "$APP_DIR/back/requirements.txt"
"$APP_DIR/.venv/bin/python" "$APP_DIR/back/manage.py" migrate --noinput
"$APP_DIR/.venv/bin/python" "$APP_DIR/back/manage.py" collectstatic --noinput

# Frontend
cd "$APP_DIR/front"
npm ci
npm run build

# Redémarrage du service backend
sudo systemctl restart junie-backend
echo "Déploiement terminé avec succès."
