import { useState } from 'react';
import {
  Check,
  Copy,
  FlaskConical,
  KeyRound,
  Languages,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  signInStaffWithEmailPassword,
  signOutStaff
} from '../sync/firebaseAuth';
import type { SyncSnapshot } from '../sync/syncAdapter';
import { copyTextOfflineSafe } from '../utils/exportAndPrint';

interface RoleLoginGateProps {
  apiKey: string;
  labId: string;
  labDisplayName: string;
  syncSnapshot: SyncSnapshot;
  onRetrySync: () => void;
}

export function RoleLoginGate({
  apiKey,
  labId,
  labDisplayName,
  syncSnapshot,
  onRetrySync
}: RoleLoginGateProps) {
  const { lang, t, toggleLanguage } = useLanguage();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uidCopied, setUidCopied] = useState(false);

  const hospitalTitle = labDisplayName.trim() || t.defaultLabHeader;
  const isSignedInWithoutRole =
    Boolean(syncSnapshot.authUser) && syncSnapshot.userRole === 'unauthorized';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await signInStaffWithEmailPassword(apiKey, email, password);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyUid = async () => {
    if (!syncSnapshot.authUser?.uid) return;
    const ok = await copyTextOfflineSafe(syncSnapshot.authUser.uid);
    if (ok) {
      setUidCopied(true);
      window.setTimeout(() => setUidCopied(false), 2000);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl">
        {/* Hospital Header */}
        <div className="bg-teal-800 px-5 py-5 text-white">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15">
                <FlaskConical className="h-6 w-6" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-base font-extrabold">{hospitalTitle}</h1>
                <p className="text-xs text-teal-100">{t.gateSubtitle}</p>
              </div>
            </div>

            <button
              type="button"
              onClick={toggleLanguage}
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-white/15 px-2.5 text-xs font-bold text-white hover:bg-white/25"
            >
              <Languages className="h-3.5 w-3.5" />
              <span>{lang === 'en' ? 'عربي' : 'EN'}</span>
            </button>
          </div>
        </div>

        <div className="p-5">
          {isSignedInWithoutRole && syncSnapshot.authUser ? (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-300 bg-amber-50 p-3.5">
                <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" />
                <div>
                  <h2 className="text-sm font-extrabold text-amber-950">
                    {t.gateNoRoleTitle}
                  </h2>
                  <p className="mt-1 text-xs text-amber-900">{t.gateNoRoleDesc}</p>
                </div>
              </div>

              <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 text-xs">
                <div>
                  <span className="font-bold text-slate-500">{t.staffSignedInAs}: </span>
                  <span className="font-extrabold text-slate-900">
                    {syncSnapshot.authUser.email}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-2.5 py-2">
                  <div className="min-w-0 truncate">
                    <span className="font-bold text-slate-500">{t.staffUidLabel}: </span>
                    <code className="font-mono text-slate-900">
                      {syncSnapshot.authUser.uid}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopyUid()}
                    className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-slate-100 px-2.5 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
                  >
                    {uidCopied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>{uidCopied ? t.staffCopiedUidBtn : t.staffCopyUidBtn}</span>
                  </button>
                </div>
                <p className="font-mono text-[11px] text-slate-600" dir="ltr">
                  /allowed_admin/{labId} · /allowed_collection/{labId} · /allowed_bench/
                  {labId} · /allowed_doctors/{labId} · /allowed_managers/{labId}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRetrySync}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 text-xs font-extrabold text-white hover:bg-teal-800"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>{t.syncNowBtn}</span>
                </button>
                <button
                  type="button"
                  onClick={() => signOutStaff()}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-4 text-xs font-extrabold text-rose-700 hover:bg-rose-100"
                >
                  <LogOut className="h-4 w-4" />
                  <span>{t.staffSignOutBtn}</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="flex items-center gap-2 text-xs font-bold text-teal-800">
                <KeyRound className="h-4 w-4 shrink-0" />
                <span>{t.gateSignInPrompt}</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-50 p-2.5 text-[11px] font-bold text-slate-700">
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                  {t.roleCollectionBadge}
                </span>
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                  {t.roleBenchBadge}
                </span>
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                  {t.roleDoctorBadge}
                </span>
                <span className="inline-flex items-center gap-1">
                  <ShieldCheck className="h-3.5 w-3.5 text-teal-700" />
                  {t.roleManagerBadge}
                </span>
              </div>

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
                  placeholder="collection@hospital.org"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">
                  {t.staffPasswordLabel}
                </label>
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  dir="ltr"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
              </div>

              {error && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || !email.trim() || !password}
                className="h-12 w-full rounded-xl bg-teal-700 px-4 text-sm font-extrabold text-white shadow-sm transition hover:bg-teal-800 active:scale-[0.99] disabled:opacity-40"
              >
                {submitting ? t.staffSigningInBtn : t.staffSignInBtn}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
