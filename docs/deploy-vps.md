# Déploiement de Junie sur un VPS (Docker Compose)

Ce guide explique comment déployer **Junie** en production sur un VPS Linux en **3 étapes** grâce à Docker Compose :
- **Caddy** : sert le build React (SPA), `/static/`, `/media/`, reverse-proxy `/api/`, `/ws/` et `/admin/`, et gère automatiquement les certificats HTTPS Let's Encrypt ;
- **Backend Django + Daphne (ASGI)** : exécute automatiquement les migrations et `collectstatic` au démarrage ;
- **PostgreSQL 16** (`db`) et **Redis 7** (`redis`) : base de données relationnelle persistante et channel layer WebSockets pour la collaboration temps réel.

---

## Prérequis

1. Un VPS Ubuntu 22.04+ ou Debian 12+ avec **Docker** et le plugin **Docker Compose** installés (`docker compose version`).
2. Un nom de domaine avec un enregistrement DNS **A** pointant vers l'IP publique du VPS (ex. `junie.example.com`).
3. Pare-feu ouvert sur les ports `22` (SSH), `80` (HTTP) et `443` (HTTPS / HTTP3).

---

## Déploiement en 3 étapes

### 1. Cloner le dépôt et initialiser `.env`

```bash
git clone -b main https://github.com/Xenon99o9/Junie.git /opt/junie
cd /opt/junie
./deploy/init-env.sh
```

`deploy/init-env.sh` crée `.env` depuis `.env.prod.example` et génère automatiquement des secrets aléatoires forts pour `POSTGRES_PASSWORD`, `DJANGO_SECRET_KEY` et `CUSTOM_PASSWORD_PEPPER`.

Éditez `.env` pour renseigner votre nom de domaine (et, si souhaité, vos clés OAuth Google/GitHub) :

```bash
nano .env
# Renseigner : DOMAIN=votre-domaine.com
```

> [!IMPORTANT]
> Ne modifiez jamais `CUSTOM_PASSWORD_PEPPER` une fois des comptes utilisateurs créés, sinon les mots de passe existants ne pourront plus être vérifiés.

### 2. Démarrer la stack Docker Compose

```bash
docker compose up -d --build
```

Au premier démarrage :
- `db` (PostgreSQL 16) et `redis` (Redis 7) démarrent et passent en état `healthy` ;
- `backend` applique automatiquement `migrate --noinput` et `collectstatic --noinput`, puis lance Daphne sur le port `8000` ;
- `caddy` construit le frontend React (Node 22 multi-stage), obtient automatiquement le certificat Let's Encrypt pour `${DOMAIN}` et expose le site en HTTPS.

Optionnel — créer un compte superutilisateur pour `/admin/` :

```bash
docker compose exec backend python manage.py createsuperuser
```

### 3. Vérifier et mettre à jour

Vérifier que l'API répond :

```bash
curl -fsS "https://votre-domaine.com/api/health/"
docker compose ps
```

Pour déployer une nouvelle version par la suite (pull fast-forward, rebuild et contrôle `/api/health/`) :

```bash
./deploy/update.sh
```

---

## Note sur PostgreSQL, Redis et les sauvegardes

- **Base de données (PostgreSQL 16)** : les données sont stockées dans le volume Docker persistant `postgres_data`. Le backend s'y connecte via `DATABASE_URL` (`postgres://junie:<POSTGRES_PASSWORD>@db:5432/junie`).
- **Temps réel (Redis 7)** : le service `redis` alimente le channel layer Django Channels via `REDIS_URL=redis://redis:6379/0` pour synchroniser les WebSockets (`/ws/`) de manière fiable.
- **Médias & certificats** : les images uploadées sont persistées dans `media_data`, les fichiers statiques dans `static_data` et les certificats Let's Encrypt dans `caddy_data`.
- **Sauvegarde recommandée** (ex. via un cron quotidien) :

```bash
docker compose exec -T db pg_dump -U junie junie | gzip > "backup-junie-$(date +%F).sql.gz"
```

---

## Alternative bare-metal (sans Docker)

Les fichiers `deploy/junie-backend.service`, `deploy/nginx.conf` et `deploy/Caddyfile` restent disponibles dans `deploy/` si vous préférez gérer manuellement systemd, PostgreSQL, Redis et Nginx/Caddy sur l'hôte.
