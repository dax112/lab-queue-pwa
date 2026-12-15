import { useState } from 'react';
import { Eye, EyeOff, KeyRound, ShieldCheck, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { signInStaffWithEmailPassword } from '../sync/firebaseAuth';
import {
  resolveStationEmail,
  type StationLoginId
} from '../sync/stationAccounts';

interface StaffLoginModalProps {
  open: boolean;
  apiKey: string;
  labId: string;
  onClose: () => void;
  onSignedIn: () => void;
}

export function StaffLoginModal({
  open,
  apiKey,
  labId,
  onClose,
  onSignedIn
}: StaffLoginModalProps) {
  const { t } = useLanguage();
  const [station, setStation] = useState<StationLoginId>('bench');
  const [useCustomEmail, setUseCustomEmail] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const targetEmail = useCustomEmail
    ? email.trim()
    : resolveStationEmail(station);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signInStaffWithEmailPassword(apiKey, targetEmail, password);
      setPassword('');
      onSignedIn();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {t.stationChooseLabel}
              </h2>
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-teal-800">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>{labId || 'default'}</span>
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-500 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-3">
          {!useCustomEmail ? (
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['collection', t.navCollection],
                  ['bench', t.navBench],
                  ['doctor', t.navDoctors],
                  ['manager', t.navManager],
                  ['admin', t.roleAdminBadge]
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStation(id)}
                  className={`h-10 rounded-xl border px-3 text-xs font-extrabold transition ${
                    id === 'admin' ? 'col-span-2' : ''
                  } ${
                    station === id
                      ? 'border-teal-700 bg-teal-50 text-teal-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-bold text-slate-700">
                {t.staffEmailLabel}
              </label>
              <input
                type="email"
                required
                autoComplete="username"
                dir="ltr"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@hospital.org"
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-bold text-slate-700">
              {t.stationPasswordLabel}
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="current-password"
                dir="ltr"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t.stationPasswordPlaceholder}
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 pe-10 ps-3 text-sm font-bold text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute end-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70"
                aria-label="Toggle password visibility"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
              {error}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={submitting || !password || (useCustomEmail && !email.trim())}
              className="h-11 flex-1 rounded-xl bg-teal-700 px-4 text-sm font-extrabold text-white transition hover:bg-teal-800 disabled:opacity-40"
            >
              {submitting ? t.staffSigningInBtn : t.staffSignInBtn}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"
            >
              {t.cancel}
            </button>
          </div>

          <div className="text-center">
            <button
              type="button"
              onClick={() => setUseCustomEmail((prev) => !prev)}
              className="text-xs font-semibold text-slate-500 hover:text-teal-700 hover:underline"
            >
              {useCustomEmail ? t.stationUseSimpleCodeLink : t.stationUseCustomEmailLink}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
