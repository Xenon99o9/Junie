import { useState, type FormEvent } from 'react';
import { API_BASE_URL, setAuthTokens } from './fetch';

interface AuthPageProps {
  onLoginSuccess: () => void;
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

export default function AuthPage({ onLoginSuccess }: AuthPageProps) {
  const [isLoginView, setIsLoginView] = useState(true);
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMessage('');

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
          setMessage('Compte créé avec succès ! Vous pouvez vous connecter.');
          setIsLoginView(true);
          setPassword('');
        }
      } else if (isLoginView) {
        setMessage('Identifiant ou mot de passe incorrect.');
      } else {
        const errorData = await response.json();
        setMessage(formatErrorResponse(errorData));
      }
    } catch (error) {
      console.error(error);
      setMessage(
        isLoginView
          ? 'Erreur de connexion au serveur.'
          : 'Erreur lors de la création du compte.',
      );
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 p-4 font-sans text-gray-800">
      <div className="bg-white p-8 rounded-2xl shadow-xl w-full max-w-md">
        <div className="text-center mb-8">
          <h2 className="text-3xl font-bold text-gray-900 tracking-tight">
            {isLoginView ? 'Bon retour !' : 'Créer un compte'}
          </h2>
          <p className="text-gray-500 mt-2 text-sm">
            {isLoginView
              ? 'Connectez-vous pour accéder à vos projets'
              : 'Rejoignez-nous pour commencer à créer'}
          </p>
        </div>

        {message && (
          <div
            className={`p-3 mb-4 text-sm rounded-lg ${
              message.includes('succès')
                ? 'bg-green-100 text-green-700'
                : 'bg-red-100 text-red-700'
            }`}
          >
            {message}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              {isLoginView ? "Nom d'utilisateur ou email" : "Nom d'utilisateur"}
            </label>
            <input
              type="text"
              placeholder={isLoginView ? "Pseudo ou vous@exemple.fr" : 'ex: designer_pro'}
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          {!isLoginView && (
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Adresse email
              </label>
              <input
                type="email"
                placeholder="vous@exemple.fr"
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
                Mot de passe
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
            className="w-full bg-indigo-600 text-white py-3 rounded-lg font-semibold hover:bg-indigo-700 transition-colors mt-4 shadow-sm"
          >
            {isLoginView ? 'Se connecter' : "S'inscrire"}
          </button>
        </form>

        <div className="mt-8 text-center text-sm text-gray-600">
          {isLoginView ? 'Pas encore de compte ?' : 'Déjà un compte ?'}
          <button
            type="button"
            onClick={() => {
              setIsLoginView(!isLoginView);
              setMessage('');
            }}
            className="text-indigo-600 font-semibold ml-1.5 hover:underline focus:outline-none"
          >
            {isLoginView ? "S'inscrire" : 'Se connecter'}
          </button>
        </div>
      </div>
    </div>
  );
}
