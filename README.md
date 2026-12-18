# Junie

Application web de canevas infini collaboratif permettant de créer, organiser, relier et personnaliser des cartes visuelles (texte, images, stickers) dans l'esprit d'un tableau blanc interactif.

---

## Aperçu et fonctionnalités (v1)

- **Accès immédiat sans compte (mode invité)** : testez librement toutes les fonctionnalités du canevas dès l'ouverture, avec possibilité d'importer votre canevas invité lors de la connexion ou de l'inscription.
- **Canevas infini interactif** : déplacement libre de la caméra, zoom fluide (`Ctrl + molette` ou clic droit), préloader d'ouverture de projet.
- **Cartes multi-types et connexions** :
  - Cartes `texte`, `image` (upload fichier max 5 Mo JPEG/PNG/WebP/GIF ou URL externe), `image + texte` et `sticker` (bibliothèque SVG intégrée).
  - Déplacement, redimensionnement 8 directions, édition inline, gestion du `z-index` et fils de connexion entre ancres N/S/E/O.
- **Personnalisation sauvegardée** : thèmes DaisyUI, couleur de fond, couleur des fils (par projet ou par fil), couleurs de cartes, transparence, polices, taille du texte, gras et italique.
- **Productivité** : menu contextuel au clic droit (sur la map vide et sur les cartes), barre d'outils repliable et historique Undo sur 30 niveaux (`Ctrl+Z`).
- **Comptes, communauté et partage** :
  - Authentification JWT (connexion par pseudo ou email, rafraîchissement automatique des tokens), connexion rapide OAuth2 (Google & GitHub) et gestion de profil / mot de passe.
  - Partage de projet par lien (`?share=<token>`) consultable sans compte avec modifications locales et clonage en un clic.
  - Recherche d'utilisateurs, système de demandes d'amis, projets publics et copie de projets publics.
- **Collaboration temps réel** : liens d'invitation collaboratifs (`?collab=<token>`) avec présence en direct et synchronisation WebSocket des cartes, fils et styles.

---

## Spécifications techniques

### Architecture du dépôt

```text
Junie/
├── back/                   # API REST + WebSocket (Django 6 / DRF / Channels)
│   ├── back/               # Configuration Django, ASGI, URLs, settings
│   ├── quickstart/         # Modèles, serializers, views, consumers WebSocket, tests
│   ├── requirements.txt    # Dépendances Python
│   └── .env.example        # Modèle de variables d'environnement
├── front/                  # Interface React 19 + TypeScript + Vite
│   └── src/                # Composants canvas, dashboard, communauté, OAuth, WebSocket
└── docs/
    └── oauth-setup.md      # Guide de configuration OAuth2 Google & GitHub
```

### Stack technique

- **Backend** : Python 3.12+, Django 6, Django REST Framework, SimpleJWT, Django Channels + Daphne (ASGI/WebSockets), Pillow, SQLite en développement (Redis optionnel via `REDIS_URL` pour le channel layer en production).
- **Frontend** : React 19, TypeScript, Vite 8, Tailwind CSS v4, DaisyUI v5, Lucide React, `oxlint`.

### Endpoints principaux

- **Auth & Compte** : `/api/register/`, `/api/login/`, `/api/token/refresh/`, `/api/me/`, `/api/me/password/`, `/api/oauth/providers/`, `/api/oauth/google/`, `/api/oauth/github/`
- **Projets & Canevas** : `/api/projects/`, `/api/cards/?project=<id>`, `/api/wires/?project=<id>`
- **Partage & Collaboration** : `/api/shared/<share_token>/`, `/api/shared/<share_token>/clone/`, `/api/collab/<collab_token>/`, `ws://localhost:8000/ws/collab/<collab_token>/`
- **Communauté & Amis** : `/api/users/search/?q=...`, `/api/users/<id>/projects/`, `/api/projects/<id>/copy/`, `/api/friends/`, `/api/friends/request/`, `/api/friends/<id>/accept/`

---

## Lancement rapide en local

### Prérequis

- Python 3.12+ (avec `venv`)
- Node.js 20+ et `npm`

### 1. Backend (Django + ASGI WebSockets)

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r back/requirements.txt
python back/manage.py migrate
python back/manage.py runserver
```

Le serveur démarre sur `http://localhost:8000` (Daphne est actif via `INSTALLED_APPS`, ce qui active automatiquement HTTP + WebSockets sur le même port).

Pour activer Google ou GitHub OAuth2, consulter [docs/oauth-setup.md](docs/oauth-setup.md) et `back/.env.example`.

### 2. Frontend (Vite)

```bash
cd front
npm install
npm run dev
```

L'application est accessible sur `http://localhost:5173`.

### 3. Tests et vérifications

```bash
# Tests backend (API + WebSocket)
source .venv/bin/activate
python back/manage.py test quickstart

# Lint et build frontend
cd front
npm run lint
npm run build
```

---

## Feuille de route / État du projet

- **v1** : publiée sur `main` (tag `v1`) — authentification, gestion de projets, cartes multi-types, personnalisation, clic droit, toolbox/undo, OAuth2, mode invité, partage/clonage, communauté/amis, préloader, collaboration temps réel, export PNG/SVG/JSON et déploiement production.
- **v1.1.0** : réalisée sur `dev` (tag `v1.1.0`) — durcissement sécurité (`collab_token`, droits propriétaire, Argon2 transparent, OAuth2/JWT/throttling), intégrité backend, PostgreSQL + Redis + index/N+1, stabilisation WebSocket, correctifs canevas & Undo/Redo StrictMode, découpage `App.tsx`, déploiement Docker Compose.
- **v1.2.0** : réalisée sur `dev` (tag `v1.2.0`) — barre d'outils flottante pro (`TopBar`/`ToolDock`), drag & drop stickers, multi-sélection style/Aligner/Distribuer (`PATCH /api/cards/bulk/`), Copier/Coller & drop/collage d'images, recherche/filtres/tri/pagination projets, rôles `viewer`/`editor` & rotation/révocation des liens, Collaboration v2 (sélections distantes & mode Suivre), Mindmap rapide (Quick-Connect & `Tab`/`Enter`), i18n FR/EN complète.
- **v1.3.0** : réalisée sur `dev` (tag `v1.3.0`) — formes de diagrammes (`rect`/`diamond`/`pill`/`circle`), Frames/groupes Kanban déplaçables d'un bloc, Markdown sécurisé & checklists interactives, support mobile/tactile complet (pinch-to-zoom, appui long, poignées zoom-invariantes, tiroirs responsive), historique de versions (snapshots avec prévisualisation & restauration) et commentaires/réactions temps réel sur les cartes.
