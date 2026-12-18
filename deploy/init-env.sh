#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
TEMPLATE_FILE="$ROOT_DIR/.env.prod.example"
ENV_FILE="$ROOT_DIR/.env"

if [[ -f "$ENV_FILE" ]]; then
    echo "Le fichier $ENV_FILE existe déjà. Aucune modification effectuée."
    exit 0
fi

if [[ ! -f "$TEMPLATE_FILE" ]]; then
    echo "Erreur : modèle introuvable ($TEMPLATE_FILE)." >&2
    exit 1
fi

generate_hex() {
    local bytes="$1"
    if command -v openssl >/dev/null 2>&1; then
        openssl rand -hex "$bytes"
    elif command -v python3 >/dev/null 2>&1; then
        python3 -c "import secrets; print(secrets.token_hex($bytes))"
    else
        echo "Erreur : openssl ou python3 est requis pour générer les secrets." >&2
        exit 1
    fi
}

generate_urlsafe() {
    local bytes="$1"
    if command -v python3 >/dev/null 2>&1; then
        python3 -c "import secrets; print(secrets.token_urlsafe($bytes))"
    elif command -v openssl >/dev/null 2>&1; then
        openssl rand -hex "$bytes"
    else
        echo "Erreur : openssl ou python3 est requis pour générer les secrets." >&2
        exit 1
    fi
}

POSTGRES_PASSWORD="$(generate_hex 24)"
DJANGO_SECRET_KEY="$(generate_urlsafe 50)"
CUSTOM_PASSWORD_PEPPER="$(generate_urlsafe 32)"

TMP_FILE="$(mktemp)"
trap 'rm -f "$TMP_FILE"' EXIT

sed \
    -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${POSTGRES_PASSWORD}|" \
    -e "s|^DJANGO_SECRET_KEY=.*|DJANGO_SECRET_KEY=${DJANGO_SECRET_KEY}|" \
    -e "s|^CUSTOM_PASSWORD_PEPPER=.*|CUSTOM_PASSWORD_PEPPER=${CUSTOM_PASSWORD_PEPPER}|" \
    "$TEMPLATE_FILE" > "$TMP_FILE"

mv "$TMP_FILE" "$ENV_FILE"
chmod 600 "$ENV_FILE"

echo "Fichier $ENV_FILE créé avec des secrets aléatoires."
echo "Pensez à renseigner votre nom de domaine (DOMAIN=...) dans $ENV_FILE avant de lancer 'docker compose up -d --build'."
echo "IMPORTANT : ne modifiez plus CUSTOM_PASSWORD_PEPPER une fois des comptes utilisateurs créés."
