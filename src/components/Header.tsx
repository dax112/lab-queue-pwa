import {
  Cloud,
  CloudOff,
  FlaskConical,
  KeyRound,
  Languages,
  Lock,
  LogOut,
  RefreshCw,
  SlidersHorizontal,
  WifiOff
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { signOutStaff } from '../sync/firebaseAuth';
import type { SyncSnapshot } from '../sync/syncAdapter';
import type { ClinicOption, UserRole } from '../types/lab';
import { formatLabNumber } from '../utils/format';
import { getClinicLabel } from '../utils/shiftsAndClinics';

interface HeaderProps {
  todayOrderCount: number;
  workDate: string;
  isOnline: boolean;
  syncSnapshot: SyncSnapshot;
  effectiveRole: UserRole;
  doctorClinicScope: string | null;
  clinics: ClinicOption[];
  hasPinEnabled: boolean;
  onSyncNow: () => void;
  onOpenStaffLogin: () => void;
  onLockNow: () => void;
  onOpenCatalog: () => void;
}

export function Header({
  todayOrderCount,
  workDate,
  isOnline,
  syncSnapshot,
  effectiveRole,
  doctorClinicScope,
  clinics,
  hasPinEnabled,
  onSyncNow,
  onOpenStaffLogin,
  onLockNow,
  onOpenCatalog
}: HeaderProps) {
  const { lang, t, toggleLanguage } = useLanguage();

  const canOpenSettings = effectiveRole === 'admin' || effectiveRole === 'local';

  const getRoleBadgeLabel = (): string | null => {
    switch (effectiveRole) {
      case 'admin':
        return t.roleAdminBadge;
      case 'collection':
        return t.roleCollectionBadge;
      case 'bench':
        return t.roleBenchBadge;
      case 'manager':
        return t.roleManagerBadge;
      case 'doctor':
        return doctorClinicScope
          ? `${t.roleDoctorBadge}: ${getClinicLabel(doctorClinicScope, clinics, lang)}`
          : t.roleDoctorBadge;
      default:
        return null;
    }
  };

  const roleLabel = getRoleBadgeLabel();

  const renderSyncPill = () => {
    if (syncSnapshot.mode === 'local') {
      return (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${
            isOnline
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
              : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
          }`}
        >
          {!isOnline && <WifiOff className="h-3 w-3" />}
          {t.offlineReady}
        </span>
      );
    }

    const queuedSuffix =
      syncSnapshot.pendingOutboxCount > 0
        ? ` • ${syncSnapshot.pendingOutboxCount}`
        : '';

    if (syncSnapshot.status === 'auth_required') {
      return (
        <button
          type="button"
          onClick={onOpenStaffLogin}
          className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 ring-1 ring-amber-300 transition active:scale-95 hover:bg-amber-100"
          title={t.staffAuthTitle}
        >
          <KeyRound className="h-3 w-3 text-amber-700" />
          <span>{`${t.syncStatusAuthRequired}${queuedSuffix}`}</span>
        </button>
      );
    }

    let pillClass = 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200';
    let label = t.syncStatusConnected;
    let icon = <Cloud className="h-3 w-3" />;

    if (syncSnapshot.status === 'syncing') {
      pillClass = 'bg-sky-50 text-sky-700 ring-1 ring-sky-200';
      label = t.syncStatusSyncing;
      icon = <RefreshCw className="h-3 w-3 animate-spin" />;
    } else if (!isOnline || syncSnapshot.status === 'offline') {
      pillClass = 'bg-amber-50 text-amber-800 ring-1 ring-amber-200';
      label = `${t.syncStatusOffline}${queuedSuffix}`;
      icon = <CloudOff className="h-3 w-3" />;
    } else if (syncSnapshot.status === 'error') {
      pillClass = 'bg-rose-50 text-rose-700 ring-1 ring-rose-200';
      label = `${t.syncStatusError}${queuedSuffix}`;
      icon = <CloudOff className="h-3 w-3" />;
    }

    return (
      <button
        type="button"
        onClick={onSyncNow}
        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold transition active:scale-95 ${pillClass}`}
        title={syncSnapshot.lastError ?? t.syncNowBtn}
      >
        {icon}
        <span>{label}</span>
      </button>
    );
  };

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-3 py-2.5 sm:px-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-sm">
            <FlaskConical className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="truncate text-base font-bold tracking-tight text-slate-900">
                {t.appName}
              </h1>
              {renderSyncPill()}
              {roleLabel && (
                <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-extrabold text-indigo-800 ring-1 ring-indigo-200">
                  {roleLabel}
                </span>
              )}
            </div>
            <p className="truncate text-xs text-slate-500">
              {workDate} • {t.todayLabel}:{' '}
              <span className="font-semibold text-teal-700">
                {todayOrderCount > 0 ? formatLabNumber(todayOrderCount) : '#000'}
              </span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {hasPinEnabled && (
            <button
              type="button"
              onClick={onLockNow}
              className="inline-flex h-10 items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-sm font-semibold text-slate-700 transition active:scale-95 hover:bg-slate-100"
              aria-label={t.lockBtn}
              title={t.lockBtn}
            >
              <Lock className="h-4 w-4 text-slate-600" />
            </button>
          )}

          <button
            type="button"
            onClick={toggleLanguage}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-semibold text-slate-700 transition active:scale-95 hover:bg-slate-100"
            aria-label="Toggle Arabic / English"
          >
            <Languages className="h-4 w-4 text-teal-700" />
            <span>{lang === 'en' ? 'عربي' : 'EN'}</span>
          </button>

          {canOpenSettings && (
            <button
              type="button"
              onClick={onOpenCatalog}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition active:scale-95 hover:bg-slate-50"
              aria-label={t.catalogBtn}
            >
              <SlidersHorizontal className="h-4 w-4 text-teal-700" />
              <span className="hidden sm:inline">{t.catalogBtn}</span>
            </button>
          )}

          {syncSnapshot.mode === 'firebase' && syncSnapshot.authUser && (
            <button
              type="button"
              onClick={() => signOutStaff()}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-2.5 text-xs font-bold text-rose-700 transition active:scale-95 hover:bg-rose-100"
              aria-label={t.staffSignOutBtn}
              title={t.staffSignOutBtn}
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">{t.staffSignOutBtn}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
