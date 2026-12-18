import { useEffect, useState, type FormEvent } from 'react';
import { X, Trash2, KeyRound, User } from 'lucide-react';
import type { UserProfile } from './types';
import { useI18n } from './i18nContext';

interface AccountModalProps {
  user: UserProfile;
  onClose: () => void;
  onUpdateProfile: (data: { username: string; email: string }) => Promise<void>;
  onChangePassword: (oldPassword: string, newPassword: string) => Promise<void>;
  onDeleteAccount: () => Promise<void>;
}

const INPUT_CLASS =
  'w-full px-3 py-2 bg-gray-50 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 outline-none';

export default function AccountModal({
  user,
  onClose,
  onUpdateProfile,
  onChangePassword,
  onDeleteAccount,
}: AccountModalProps) {
  const { locale, t } = useI18n();
  const isEn = locale === 'en';
  const [username, setUsername] = useState(user.username);
  const [email, setEmail] = useState(user.email);
  const [profileStatus, setProfileStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setProfileStatus(null);
    try {
      await onUpdateProfile({ username: username.trim(), email: email.trim() });
      setProfileStatus({ type: 'ok', text: isEn ? 'Profile updated.' : 'Profil mis à jour.' });
    } catch (error) {
      setProfileStatus({
        type: 'err',
        text: error instanceof Error ? error.message : 'Erreur lors de la mise à jour du profil.',
      });
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPasswordStatus(null);
    if (newPassword !== confirmPassword) {
      setPasswordStatus({
        type: 'err',
        text: isEn
          ? 'New passwords do not match.'
          : 'Les nouveaux mots de passe ne correspondent pas.',
      });
      return;
    }
    try {
      await onChangePassword(oldPassword, newPassword);
      setOldPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordStatus({
        type: 'ok',
        text: isEn ? 'Password updated successfully.' : 'Mot de passe modifié avec succès.',
      });
    } catch (error) {
      setPasswordStatus({
        type: 'err',
        text: error instanceof Error ? error.message : 'Erreur lors du changement de mot de passe.',
      });
    }
  };

  const handleDelete = async () => {
    setDeleteError(null);
    try {
      await onDeleteAccount();
    } catch (error) {
      setDeleteError(
        error instanceof Error ? error.message : 'Erreur lors de la suppression du compte.',
      );
      setConfirmingDelete(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-modal-title"
        className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gray-200 pb-4">
          <h2 id="account-modal-title" className="text-xl font-bold text-gray-900">
            {isEn ? 'Account settings' : 'Gestion du compte'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common.close')}
            className="text-gray-400 hover:text-gray-700 p-1 rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleProfileSubmit} className="space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-800">
            <User className="w-4 h-4 text-indigo-600" />
            {isEn ? 'Profile information' : 'Informations du profil'}
          </div>
          {profileStatus && (
            <div
              className={`p-2.5 text-xs rounded-lg ${
                profileStatus.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-red-50 text-red-700'
              }`}
            >
              {profileStatus.text}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              {t('auth.username')}
            </label>
            <input
              type="text"
              required
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              {t('auth.email')}
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors"
          >
            {isEn ? 'Save profile' : 'Enregistrer le profil'}
          </button>
        </form>

        <form onSubmit={handlePasswordSubmit} className="space-y-3 border-t border-gray-200 pt-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-gray-800">
            <KeyRound className="w-4 h-4 text-indigo-600" />
            {isEn ? 'Change password' : 'Changer le mot de passe'}
          </div>
          {passwordStatus && (
            <div
              className={`p-2.5 text-xs rounded-lg ${
                passwordStatus.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-700'
                  : 'bg-red-50 text-red-700'
              }`}
            >
              {passwordStatus.text}
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              {isEn ? 'Current password' : 'Mot de passe actuel'}
            </label>
            <input
              type="password"
              required
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              {isEn ? 'New password' : 'Nouveau mot de passe'}
            </label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-600 mb-1">
              {isEn ? 'Confirm new password' : 'Confirmer le nouveau mot de passe'}
            </label>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-indigo-600 text-white text-sm font-medium rounded-lg hover:bg-indigo-700 transition-colors"
          >
            {isEn ? 'Update password' : 'Mettre à jour le mot de passe'}
          </button>
        </form>

        <div className="border-t border-gray-200 pt-5 space-y-3">
          <div className="text-sm font-semibold text-red-600">
            {isEn ? 'Danger zone' : 'Zone de danger'}
          </div>
          {deleteError && (
            <div className="p-2.5 text-xs rounded-lg bg-red-50 text-red-700">{deleteError}</div>
          )}
          {confirmingDelete ? (
            <div className="rounded-lg bg-red-50 border border-red-200 p-3 space-y-2.5">
              <p className="text-xs text-red-800">
                {isEn
                  ? 'Confirm permanent deletion of your account and all your projects?'
                  : 'Confirmer la suppression définitive de votre compte et de tous vos projets ?'}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="px-3 py-1.5 bg-red-600 text-white text-xs font-semibold rounded-lg hover:bg-red-700"
                >
                  {isEn ? 'Yes, delete' : 'Oui, supprimer'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingDelete(false)}
                  className="px-3 py-1.5 bg-white border border-gray-300 text-gray-700 text-xs font-medium rounded-lg hover:bg-gray-50"
                >
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="flex items-center gap-2 px-4 py-2 border border-red-300 text-red-600 text-sm font-medium rounded-lg hover:bg-red-50 transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              {isEn ? 'Delete my account' : 'Supprimer mon compte'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
