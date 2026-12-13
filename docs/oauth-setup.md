# Configuration OAuth2 (Google et GitHub)

Junie prend en charge la connexion et l'inscription rapide via Google et GitHub.
Les boutons OAuth apparaissent automatiquement sur la page d'authentification dès que les variables d'environnement correspondantes sont configurées côté backend.

## 1. Variables d'environnement backend

Définir ces variables dans l'environnement du serveur Django (voir `back/.env.example`) :

```bash
GOOGLE_OAUTH_CLIENT_ID=...
GOOGLE_OAUTH_CLIENT_SECRET=...
GITHUB_OAUTH_CLIENT_ID=...
GITHUB_OAUTH_CLIENT_SECRET=...
FRONTEND_URL=http://localhost:5173
```

## 2. Configurer Google OAuth

1. Ouvrir Google Cloud Console -> APIs & Services -> Credentials.
2. Créer un identifiant **OAuth 2.0 Client ID** de type **Web application**.
3. Ajouter l'URI de redirection autorisée :
   - Local : `http://localhost:5173`
4. Copier le `Client ID` et le `Client Secret` dans `GOOGLE_OAUTH_CLIENT_ID` et `GOOGLE_OAUTH_CLIENT_SECRET`.

## 3. Configurer GitHub OAuth

1. Ouvrir GitHub -> Settings -> Developer settings -> OAuth Apps -> New OAuth App.
2. Renseigner :
   - Homepage URL : `http://localhost:5173`
   - Authorization callback URL : `http://localhost:5173`
3. Copier le `Client ID` et générer un `Client Secret`, puis les placer dans `GITHUB_OAUTH_CLIENT_ID` et `GITHUB_OAUTH_CLIENT_SECRET`.

## 4. Fonctionnement

- Le frontend interroge `GET /api/oauth/providers/` pour connaître les providers actifs et leurs `client_id`.
- Après redirection OAuth (`?code=...&state=oauth_google|oauth_github`), le frontend envoie le code à `POST /api/oauth/google/` ou `POST /api/oauth/github/`.
- Le backend échange le code contre le profil utilisateur, crée automatiquement le compte s'il n'existe pas encore (ou reconnecte le compte existant associé au même email) et renvoie des tokens JWT `access` et `refresh`.
