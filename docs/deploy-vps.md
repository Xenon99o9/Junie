# Déploiement de Junie sur un VPS (Ubuntu / Debian)

Ce guide explique comment déployer la branche `main` de **Junie** sur un VPS Linux avec :
- **Daphne** (systemd) pour servir l'API Django et les WebSockets de collaboration sur `127.0.0.1:8000` ;
- **Caddy** (recommandé, HTTPS automatique via Let's Encrypt) ou **Nginx** en reverse proxy pour servir le build React (`front/dist`), `/static/`, `/media/`, `/api/` et `/ws/`.

---

## 1. Prérequis sur le VPS

1. Un VPS Ubuntu 22.04+ ou Debian 12+ avec accès SSH (`sudo`).
2. Un nom de domaine avec un enregistrement DNS **A** pointant vers l'IP publique du VPS (ex. `junie.example.com`).
3. Pare-feu ouvert sur les ports `22` (SSH), `80` (HTTP) et `443` (HTTPS) :

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80
sudo ufw allow 443
sudo ufw enable
```

---

## 2. Installer les paquets système

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y git python3 python3-venv python3-pip curl caddy
```

Installer Node.js 20+ (nécessaire pour builder le frontend Vite) :

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
```

---

## 3. Cloner le dépôt (branche `main`)

```bash
sudo mkdir -p /var/www/junie
sudo chown "$USER":"$USER" /var/www/junie
git clone -b main https://github.com/Xenon99o9/Junie.git /var/www/junie
cd /var/www/junie
```

---

## 4. Configurer le backend Django

### Créer l'environnement virtuel et installer les dépendances

```bash
python3 -m venv /var/www/junie/.venv
source /var/www/junie/.venv/bin/activate
pip install --upgrade pip
pip install -r /var/www/junie/back/requirements.txt
```

### Créer le fichier `.env` de production

```bash
cp /var/www/junie/back/.env.example /var/www/junie/back/.env
```

Générer deux clés aléatoires (une pour `DJANGO_SECRET_KEY`, une pour `CUSTOM_PASSWORD_PEPPER`) :

```bash
python3 -c "import secrets; print(secrets.token_urlsafe(50))"
python3 -c "import secrets; print(secrets.token_urlsafe(32))"
```

Éditer `/var/www/junie/back/.env` et renseigner :

```env
DJANGO_DEBUG=False
DJANGO_SECRET_KEY=<clé-générée-1>
DJANGO_ALLOWED_HOSTS=votre-domaine.com
FRONTEND_URL=https://votre-domaine.com
CUSTOM_PASSWORD_PEPPER=<clé-générée-2>
```

> [!IMPORTANT]
> Ne modifiez jamais `CUSTOM_PASSWORD_PEPPER` une fois des comptes utilisateurs créés, sinon les mots de passe existants ne pourront plus être vérifiés.

### Migrer la base et collecter les fichiers statiques

```bash
cd /var/www/junie/back
/var/www/junie/.venv/bin/python manage.py migrate
/var/www/junie/.venv/bin/python manage.py collectstatic --noinput
/var/www/junie/.venv/bin/python manage.py check --deploy
```

Optionnel : créer un compte administrateur pour `/admin/` :

```bash
/var/www/junie/.venv/bin/python manage.py createsuperuser
```

Créer le dossier `media` et ajuster les droits pour `www-data` :

```bash
mkdir -p /var/www/junie/back/media
sudo chown -R www-data:www-data /var/www/junie/back/media /var/www/junie/back/staticfiles /var/www/junie/back/db.sqlite3
sudo chmod 600 /var/www/junie/back/.env
sudo chown www-data:www-data /var/www/junie/back/.env
```

---

## 5. Builder le frontend

Sur un seul domaine (recommandé), **aucun fichier `.env` frontend n'est nécessaire** : en build production, `front/src/fetch.ts` utilise automatiquement `https://<domaine>/api/` et `wss://<domaine>/ws/`.

```bash
cd /var/www/junie/front
npm ci
npm run build
```

---

## 6. Lancer le backend en service systemd (Daphne)

```bash
sudo cp /var/www/junie/deploy/junie-backend.service /etc/systemd/system/junie-backend.service
sudo systemctl daemon-reload
sudo systemctl enable --now junie-backend
sudo systemctl status junie-backend
```

Pour voir les logs en direct :

```bash
sudo journalctl -u junie-backend -f
```

---

## 7. Configurer le reverse proxy HTTPS

### Option A : Caddy (recommandé, HTTPS automatique)

1. Copier et adapter le `Caddyfile` (remplacer `votre-domaine.com`) :

```bash
sudo cp /var/www/junie/deploy/Caddyfile /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
```

2. Recharger Caddy :

```bash
sudo caddy validate --config /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Caddy obtient et renouvelle automatiquement le certificat SSL Let's Encrypt.

### Option B : Nginx + Certbot

1. Installer Nginx et Certbot (`sudo apt install -y nginx certbot python3-certbot-nginx`).
2. Copier `/var/www/junie/deploy/nginx.conf` vers `/etc/nginx/sites-available/junie`, remplacer `votre-domaine.com`, puis activer :

```bash
sudo ln -s /etc/nginx/sites-available/junie /etc/nginx/sites-enabled/junie
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d votre-domaine.com
```

---

## 8. Mettre à jour le site après un nouveau push sur `main`

```bash
bash /var/www/junie/deploy/update.sh
```

> [!TIP]
> Pensez à sauvegarder régulièrement `/var/www/junie/back/db.sqlite3` et `/var/www/junie/back/media/` (par exemple via un cron quotidien vers un stockage externe).
