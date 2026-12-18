import { useState, useEffect, type FormEvent } from 'react';
import { API_BASE_URL, setAuthTokens } from './fetch';
import { LanguageToggle } from './i18n';
import { useI18n } from './i18nContext';

interface AuthPageProps {
  initialMode?: 'login' | 'register';
  onModeChange?: (mode: 'login' | 'register') => void;
  onLoginSuccess: () => void;
  onCancel?: () => void;
}

interface OAuthProviderConfig {
  enabled: boolean;
  client_id: string;
}

interface OAuthProvidersResponse {
  google: OAuthProviderConfig;
  github: OAuthProviderConfig;
}

const INPUT_CLASS =
  'w-full px-4 py-2.5 bg-gray-50 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors outline-none';

function formatErrorResponse(errorData: unknown): string {
  if (!errorData || typeof errorData !== 'object') {
    return 'Une erreur est survenue.';
  }
  const entries = Object.entries(errorData as Record<string, unknown>);
  if (entries.length === 0) return 'Une erreur est survenue.';
  return entries
    .map(([field, value]) => {
      const text = Array.isArray(value) ? value.join(', ') : String(value);
      return field === 'detail' || field === 'non_field_errors' ? text : `${field}: ${text}`;
    })
    .join(' | ');
}

function hasOAuthCallback(): boolean {
  const params = new URLSearchParams(window.location.search);
  const state = params.get('state');
  return Boolean(params.get('code') && (state === 'oauth_google' || state === 'oauth_github'));
}

export default function AuthPage({
  initialMode = 'login',
  onModeChange,
  onLoginSuccess,
  onCancel,
}: AuthPageProps) {
  const { t } = useI18n();
  const [prevInitialMode, setPrevInitialMode] = useState(initialMode);
  const [isLoginView, setIsLoginView] = useState(initialMode === 'login');
  if (initialMode !== prevInitialMode) {
    setPrevInitialMode(initialMode);
    setIsLoginView(initialMode === 'login');
  }
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [statusMessage, setStatusMessage] = useState<{ text: string; isSuccess: boolean } | null>(
    null,
  );
  const [oauthProviders, setOauthProviders] = useState<OAuthProvidersResponse | null>(null);
  const [oauthLoading, setOauthLoading] = useState(() => hasOAuthCallback());

  useEffect(() => {
    let active = true;
    fetch(`${API_BASE_URL}oauth/providers/`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: OAuthProvidersResponse | null) => {
        if (active && data) {
          setOauthProviders(data);
        }
      })
      .catch(() => {
        // OAuth providers are optional
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code || (state !== 'oauth_google' && state !== 'oauth_github')) {
      return;
    }

    const provider = state === 'oauth_google' ? 'google' : 'github';
    const redirectUri = `${window.location.origin}${window.location.pathname}`;
    window.history.replaceState({}, document.title, window.location.pathname);

    fetch(`${API_BASE_URL}oauth/${provider}/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, redirect_uri: redirectUri }),
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(formatErrorResponse(data));
        }
        setAuthTokens(data.access, data.refresh);
        onLoginSuccess();
      })
      .catch((error: unknown) => {
        setStatusMessage({
          text: error instanceof Error ? error.message : 'Erreur lors de la connexion rapide.',
          isSuccess: false,
        });
      })
      .finally(() => setOauthLoading(false));
  }, [onLoginSuccess]);

  const startOAuth = (provider: 'google' | 'github') => {
    const config = oauthProviders?.[provider];
    if (!config?.enabled || !config.client_id) return;

    const redirectUri = `${window.location.origin}${window.location.pathname}`;
    if (provider === 'google') {
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.searchParams.set('client_id', config.client_id);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'openid email profile');
      url.searchParams.set('state', 'oauth_google');
      window.location.href = url.toString();
    } else {
      const url = new URL('https://github.com/login/oauth/authorize');
      url.searchParams.set('client_id', config.client_id);
      url.searchParams.set('redirect_uri', redirectUri);
      url.searchParams.set('scope', 'read:user user:email');
      url.searchParams.set('state', 'oauth_github');
      window.location.href = url.toString();
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setStatusMessage(null);

    const endpoint = isLoginView ? 'login/' : 'register/';
    const payload = isLoginView
      ? { username, password }
      : { username, email, password };

    try {
      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        if (isLoginView) {
          const data = await response.json();
          setAuthTokens(data.access, data.refresh);
          onLoginSuccess();
        } else {
          setStatusMessage({
            text: 'Compte créé avec succès ! Vous pouvez vous connecter.',
            isSuccess: true,
          });
          setIsLoginView(true);
          setPassword('');
        }
      } else if (response.status >= 500) {
        setStatusMessage({
          text: `Erreur serveur (HTTP ${response.status}). Vérifiez que le backend Django est démarré et migré.`,
          isSuccess: false,
        });
      } else {
        const rawText = await response.text();
        try {
          const errorData = JSON.parse(rawText);
          setStatusMessage({
            text:
              isLoginView && response.status === 401
                ? 'Identifiant ou mot de passe incorrect.'
                : formatErrorResponse(errorData),
            isSuccess: false,
          });
        } catch {
          setStatusMessage({
            text: isLoginView
              ? 'Identifiant ou mot de passe incorrect.'
              : 'Erreur lors de la création du compte.',
            isSuccess: false,
          });
        }
      }
    } catch (error) {
      console.error(error);
      setStatusMessage({
        text: isLoginView
          ? 'Erreur de connexion au serveur.'
          : 'Erreur lors de la création du compte.',
        isSuccess: false,
      });
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4 font-sans text-gray-800">
      <div className="bg-white p-8 rounded-2xl shadow-xl w-full max-w-md relative">
        <div className="flex justify-end mb-2">
          <LanguageToggle compact />
        </div>
        <div className="text-center mb-8">
          <h2 className="text-3xl font-bold text-gray-900 tracking-tight">
            {isLoginView ? t('auth.welcomeBack') : t('auth.createAccount')}
          </h2>
          <p className="text-gray-500 mt-2 text-sm">
            {isLoginView ? t('auth.loginSubtitle') : t('auth.registerSubtitle')}
          </p>
        </div>

        {statusMessage && (
          <div
            className={`p-3 mb-4 text-sm rounded-lg ${
              statusMessage.isSuccess
                ? 'bg-green-100 text-green-700'
                : 'bg-red-100 text-red-700'
            }`}
          >
            {statusMessage.text}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {isLoginView ? t('auth.usernameOrEmail') : t('auth.username')}
            </label>
            <input
              type="text"
              placeholder={isLoginView ? 'username / you@example.com' : 'designer_pro'}
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          {!isLoginView && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                {t('auth.email')}
              </label>
              <input
                type="email"
                placeholder="you@example.com"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-sm font-medium text-gray-700">
                {t('auth.password')}
              </label>
            </div>
            <input
              type="password"
              placeholder="••••••••"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <button
            type="submit"
            disabled={oauthLoading}
            className="w-full bg-indigo-600 text-white py-3 rounded-lg font-semibold hover:bg-indigo-700 transition-colors mt-4 shadow-sm disabled:opacity-60"
          >
            {isLoginView ? t('auth.signIn') : t('auth.signUp')}
          </button>
        </form>

        {(oauthProviders?.google.enabled || oauthProviders?.github.enabled) && (
          <div className="mt-6 space-y-3">
            <div className="relative flex items-center">
              <div className="flex-grow border-t border-gray-200" />
              <span className="mx-3 text-xs text-gray-400 uppercase">{t('auth.or')}</span>
              <div className="flex-grow border-t border-gray-200" />
            </div>

            {oauthProviders.google.enabled && (
              <button
                type="button"
                disabled={oauthLoading}
                onClick={() => startOAuth('google')}
                className="w-full flex items-center justify-center gap-2 border border-gray-300 bg-white text-gray-700 py-2.5 rounded-lg font-medium hover:bg-gray-50 transition-colors"
              >
                {isLoginView ? t('auth.googleLogin') : t('auth.googleSignup')}
              </button>
            )}

            {oauthProviders.github.enabled && (
              <button
                type="button"
                disabled={oauthLoading}
                onClick={() => startOAuth('github')}
                className="w-full flex items-center justify-center gap-2 border border-gray-800 bg-gray-900 text-white py-2.5 rounded-lg font-medium hover:bg-gray-800 transition-colors"
              >
                {isLoginView ? t('auth.githubLogin') : t('auth.githubSignup')}
              </button>
            )}
          </div>
        )}

        <div className="mt-8 text-center text-sm text-gray-600">
          {isLoginView ? t('auth.noAccount') : t('auth.hasAccount')}
          <button
            type="button"
            onClick={() => {
              const nextIsLogin = !isLoginView;
              setIsLoginView(nextIsLogin);
              onModeChange?.(nextIsLogin ? 'login' : 'register');
              setStatusMessage(null);
            }}
            className="text-indigo-600 font-semibold ml-1.5 hover:underline focus:outline-none"
          >
            {isLoginView ? t('auth.signUp') : t('auth.signIn')}
          </button>
        </div>

        {onCancel && (
          <div className="mt-4 text-center">
            <button
              type="button"
              onClick={onCancel}
              className="text-xs text-gray-500 hover:text-gray-700 underline"
            >
              {t('auth.continueGuest')}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
