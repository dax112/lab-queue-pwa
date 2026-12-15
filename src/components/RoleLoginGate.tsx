import { useState } from 'react';
import {
  BarChart3,
  Check,
  ClipboardList,
  Copy,
  Eye,
  EyeOff,
  FlaskConical,
  KeyRound,
  Languages,
  LogOut,
  Microscope,
  RefreshCw,
  Shield,
  ShieldAlert,
  Stethoscope
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  signInStaffWithEmailPassword,
  signOutStaff
} from '../sync/firebaseAuth';
import {
  resolveStationEmail,
  type StationLoginId
} from '../sync/stationAccounts';
import type { SyncSnapshot } from '../sync/syncAdapter';
import type { ClinicOption } from '../types/lab';
import { copyTextOfflineSafe } from '../utils/exportAndPrint';

interface RoleLoginGateProps {
  apiKey: string;
  labId: string;
  labDisplayName: string;
  clinics: ClinicOption[];
  syncSnapshot: SyncSnapshot;
  isDemoPreview?: boolean;
  onExitDemoPreview?: () => void;
  onResetSyncDefaults?: () => void;
  onRetrySync: () => void;
}

export function RoleLoginGate({
  apiKey,
  labId,
  labDisplayName,
  clinics,
  syncSnapshot,
  isDemoPreview = false,
  onExitDemoPreview,
  onResetSyncDefaults,
  onRetrySync
}: RoleLoginGateProps) {
  const { lang, t, toggleLanguage } = useLanguage();
  const [selectedStation, setSelectedStation] = useState<StationLoginId>('bench');
  const [selectedClinicId, setSelectedClinicId] = useState<string>('all');
  const [useCustomEmail, setUseCustomEmail] = useState(false);
  const [customEmail, setCustomEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uidCopied, setUidCopied] = useState(false);

  const hospitalTitle = labDisplayName.trim() || t.defaultLabHeader;
  const isCheckingRole =
    !isDemoPreview &&
    Boolean(syncSnapshot.authUser) &&
    syncSnapshot.userRole === 'unauthorized' &&
    syncSnapshot.status === 'syncing';

  const isSignedInWithoutRole =
    !isDemoPreview &&
    Boolean(syncSnapshot.authUser) &&
    syncSnapshot.userRole === 'unauthorized' &&
    syncSnapshot.status !== 'syncing';

  const stationOptions: Array<{
    id: StationLoginId;
    label: string;
    icon: typeof ClipboardList;
    activeClass: string;
  }> = [
    {
      id: 'collection',
      label: t.navCollection,
      icon: ClipboardList,
      activeClass: 'border-teal-700 bg-teal-50 text-teal-950 ring-2 ring-teal-600/25'
    },
    {
      id: 'bench',
      label: t.navBench,
      icon: Microscope,
      activeClass: 'border-emerald-700 bg-emerald-50 text-emerald-950 ring-2 ring-emerald-600/25'
    },
    {
      id: 'doctor',
      label: t.navDoctors,
      icon: Stethoscope,
      activeClass: 'border-indigo-700 bg-indigo-50 text-indigo-950 ring-2 ring-indigo-600/25'
    },
    {
      id: 'manager',
      label: t.navManager,
      icon: BarChart3,
      activeClass: 'border-amber-700 bg-amber-50 text-amber-950 ring-2 ring-amber-600/25'
    },
    {
      id: 'admin',
      label: t.roleAdminBadge,
      icon: Shield,
      activeClass: 'border-slate-900 bg-slate-100 text-slate-950 ring-2 ring-slate-900/20'
    }
  ];

  const resolvedEmail = useCustomEmail
    ? customEmail.trim()
    : resolveStationEmail(
        selectedStation,
        selectedStation === 'doctor' ? selectedClinicId : undefined
      );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isDemoPreview) {
      setError(t.stationDemoPreviewHint);
      return;
    }
    setSubmitting(true);
    try {
      await signInStaffWithEmailPassword(apiKey, resolvedEmail, password);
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

  const activeStationLabel =
    stationOptions.find((s) => s.id === selectedStation)?.label ?? '';

  return (
    <div className="flex min-h-[100dvh] flex-col items-center justify-center bg-slate-100 p-4 pb-8">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl">
        {/* Hospital Header */}
        <div className="bg-teal-800 px-5 py-5 text-white">
          <div className="flex items-start justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-3">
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
          {isDemoPreview && onExitDemoPreview && (
            <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-900">
              <span>{t.stationDemoBanner}</span>
              <button
                type="button"
                onClick={onExitDemoPreview}
                className="rounded-lg bg-indigo-700 px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-indigo-800"
              >
                {t.stationExitPreviewBtn}
              </button>
            </div>
          )}

          {isCheckingRole ? (
            <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
              <RefreshCw className="h-7 w-7 animate-spin text-teal-700" />
              <p className="text-sm font-bold text-slate-700">{t.syncStatusSyncing}</p>
              <button
                type="button"
                onClick={() => signOutStaff()}
                className="mt-2 inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.staffSignOutBtn}</span>
              </button>
            </div>
          ) : isSignedInWithoutRole && syncSnapshot.authUser ? (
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

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onRetrySync}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 text-xs font-extrabold text-white hover:bg-teal-800"
                >
                  <RefreshCw className="h-4 w-4" />
                  <span>{t.syncNowBtn}</span>
                </button>
                {onResetSyncDefaults && (
                  <button
                    type="button"
                    onClick={onResetSyncDefaults}
                    className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <span>Reset Config</span>
                  </button>
                )}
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
            <form onSubmit={handleSubmit} className="space-y-4">
              {!useCustomEmail ? (
                <>
                  {/* Step 1: Tap Your Station */}
                  <div>
                    <label className="mb-2 block text-xs font-extrabold text-slate-700">
                      {t.stationChooseLabel}
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {stationOptions.map((item) => {
                        const Icon = item.icon;
                        const active = selectedStation === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setSelectedStation(item.id);
                              setError(null);
                            }}
                            className={`flex items-center gap-2.5 rounded-2xl border p-3 text-start transition active:scale-[0.98] ${
                              item.id === 'admin' ? 'col-span-2' : ''
                            } ${
                              active
                                ? item.activeClass
                                : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <Icon className="h-5 w-5 shrink-0" />
                            <span className="text-sm font-extrabold">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Optional Clinic Picker for Clinic-Scoped Doctor Accounts */}
                  {selectedStation === 'doctor' && (
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700">
                        {t.stationDoctorClinicLabel}
                      </label>
                      <select
                        value={selectedClinicId}
                        onChange={(e) => setSelectedClinicId(e.target.value)}
                        className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-bold text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                      >
                        <option value="all">{t.allClinicsLabel}</option>
                        {clinics.map((clinic) => (
                          <option key={clinic.id} value={clinic.id}>
                            {lang === 'ar' ? clinic.name_ar : clinic.name_en}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </>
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
                    value={customEmail}
                    onChange={(e) => setCustomEmail(e.target.value)}
                    placeholder="admin@hospital.org"
                    className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>
              )}

              {/* Step 2: Single Password / Access Code Box */}
              <div>
                <label className="mb-1 flex items-center justify-between text-xs font-extrabold text-slate-700">
                  <span className="inline-flex items-center gap-1.5">
                    <KeyRound className="h-3.5 w-3.5 text-teal-700" />
                    <span>{t.stationPasswordLabel}</span>
                  </span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    dir="ltr"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setError(null);
                    }}
                    placeholder={t.stationPasswordPlaceholder}
                    className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50 pe-11 ps-3.5 text-base font-bold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute end-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70"
                    aria-label="Toggle password visibility"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {error && (
                <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || !password || (useCustomEmail && !customEmail.trim())}
                className="h-12 w-full rounded-xl bg-teal-700 px-4 text-sm font-extrabold text-white shadow-sm transition hover:bg-teal-800 active:scale-[0.99] disabled:opacity-40"
              >
                {submitting
                  ? t.staffSigningInBtn
                  : useCustomEmail
                    ? t.staffSignInBtn
                    : `${t.stationEnterPrefix} ${activeStationLabel}`}
              </button>

              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setUseCustomEmail((prev) => !prev);
                    setError(null);
                  }}
                  className="text-xs font-semibold text-slate-500 underline-offset-2 hover:text-teal-700 hover:underline"
                >
                  {useCustomEmail ? t.stationUseSimpleCodeLink : t.stationUseCustomEmailLink}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
