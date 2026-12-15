import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BenchScreen } from './components/BenchScreen';
import { BottomNav } from './components/BottomNav';
import { CatalogDrawer } from './components/CatalogDrawer';
import { CollectionScreen } from './components/CollectionScreen';
import { DoctorInboxScreen } from './components/DoctorInboxScreen';
import { Header } from './components/Header';
import { ManagerReportScreen } from './components/ManagerReportScreen';
import { PinLockOverlay } from './components/PinLockOverlay';
import { PrintCardModal } from './components/PrintCardModal';
import { RoleLoginGate } from './components/RoleLoginGate';
import { StaffLoginModal } from './components/StaffLoginModal';
import { initDatabase } from './db/initDb';
import { db } from './db/schema';
import { LanguageProvider, useLanguage } from './i18n/LanguageContext';
import {
  clearStoredSyncConfigOverride,
  getClinicsList,
  getDataMinimization,
  getEnvFirebaseDefaults,
  getLabDisplayName,
  getManagerPhone,
  getShiftSchedule,
  getStaffPin,
  getSyncConfig
} from './repositories/settingsRepository';
import { syncManager, type SyncSnapshot } from './sync/syncAdapter';
import type {
  AppScreen,
  ClinicOption,
  ShiftDefinition,
  SyncConfig,
  TestCatalogItem,
  UserRole
} from './types/lab';
import { getLocalWorkDate } from './utils/format';
import { DEFAULT_CLINICS, DEFAULT_SHIFTS } from './utils/shiftsAndClinics';

type LocalPreviewRole = 'local' | 'collection' | 'bench' | 'doctor_all' | 'doctor_er' | 'manager' | 'admin';

function resolveAllowedScreen(role: UserRole, current: AppScreen): AppScreen {
  switch (role) {
    case 'collection':
      return 'collection';
    case 'bench':
      return 'bench';
    case 'doctor':
      return 'doctors';
    case 'manager':
      return 'manager';
    default:
      return current;
  }
}

function LabFlowShell() {
  const { t } = useLanguage();
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [activeScreen, setActiveScreen] = useState<AppScreen>('collection');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [staffLoginOpen, setStaffLoginOpen] = useState(false);
  const [printOrderId, setPrintOrderId] = useState<string | null>(null);
  const [staffPin, setStaffPinState] = useState<string | null>(null);
  const [labDisplayName, setLabDisplayNameState] = useState<string>('');
  const [shifts, setShiftsState] = useState<ShiftDefinition[]>(DEFAULT_SHIFTS);
  const [clinics, setClinicsState] = useState<ClinicOption[]>(DEFAULT_CLINICS);
  const [managerPhone, setManagerPhoneState] = useState<string>('');
  const [syncConfig, setSyncConfigState] = useState<SyncConfig | null>(null);
  const [dataMinimization, setDataMinimizationState] = useState<boolean>(false);
  const [syncSnapshot, setSyncSnapshot] = useState<SyncSnapshot>(() =>
    syncManager.getSnapshot()
  );
  const [localPreviewRole, setLocalPreviewRole] = useState<LocalPreviewRole>('local');
  const [previewLoginGate, setPreviewLoginGate] = useState(false);
  const [isLocked, setIsLocked] = useState(false);
  const [workDate, setWorkDate] = useState<string>(() => getLocalWorkDate());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Subscribe to sync status updates
  useEffect(() => {
    return syncManager.subscribe(setSyncSnapshot);
  }, []);

  // Derive effective role & clinic scope (preview switcher ONLY active in offline local mode)
  const effectiveRole: UserRole = useMemo(() => {
    if (syncSnapshot.mode === 'firebase') {
      return syncSnapshot.userRole;
    }
    if (localPreviewRole === 'doctor_all' || localPreviewRole === 'doctor_er') {
      return 'doctor';
    }
    return localPreviewRole;
  }, [syncSnapshot.mode, syncSnapshot.userRole, localPreviewRole]);

  const effectiveDoctorClinicScope: string | null = useMemo(() => {
    if (syncSnapshot.mode === 'firebase') {
      return syncSnapshot.doctorClinicScope;
    }
    return localPreviewRole === 'doctor_er' ? 'er' : null;
  }, [syncSnapshot.mode, syncSnapshot.doctorClinicScope, localPreviewRole]);

  // Enforce strict single-screen lock whenever role changes
  const enforcedScreen = resolveAllowedScreen(effectiveRole, activeScreen);

  useEffect(() => {
    if (enforcedScreen !== activeScreen) {
      setActiveScreen(enforcedScreen);
    }
    if (effectiveRole !== 'admin' && effectiveRole !== 'local') {
      setCatalogOpen(false);
    }
  }, [enforcedScreen, activeScreen, effectiveRole]);

  // Initialize & seed IndexedDB once, then load settings and locked-down Firebase sync
  useEffect(() => {
    let active = true;
    initDatabase()
      .then(async () => {
        const [
          savedPin,
          savedLabName,
          savedSync,
          savedMinimize,
          savedShifts,
          savedClinics,
          savedManagerPhone
        ] = await Promise.all([
          getStaffPin(),
          getLabDisplayName(),
          getSyncConfig(),
          getDataMinimization(),
          getShiftSchedule(),
          getClinicsList(),
          getManagerPhone()
        ]);
        if (!active) return;
        setStaffPinState(savedPin);
        setLabDisplayNameState(savedLabName);
        setSyncConfigState(savedSync);
        setDataMinimizationState(savedMinimize);
        setShiftsState(savedShifts);
        setClinicsState(savedClinics);
        setManagerPhoneState(savedManagerPhone);
        if (savedPin) {
          setIsLocked(true);
        }
        setDbReady(true);
        void syncManager.configure(savedSync, savedMinimize);
      })
      .catch((err) => {
        if (active) {
          setDbError(err instanceof Error ? err.message : 'Database failed to initialize.');
        }
      });
    return () => {
      active = false;
      syncManager.stop();
    };
  }, []);

  // Track online/offline state
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Auto-rollover local calendar date for overnight hospital shifts
  useEffect(() => {
    const interval = window.setInterval(() => {
      const today = getLocalWorkDate();
      setWorkDate((prev) => (prev === today ? prev : today));
    }, 60_000);
    return () => window.clearInterval(interval);
  }, []);

  // Re-target day-scoped Firebase sync streams when local calendar date rolls over
  useEffect(() => {
    if (!dbReady || syncManager.mode === 'local') return;
    void syncManager.syncNow(workDate);
  }, [dbReady, workDate]);

  const catalog = useLiveQuery(
    () => (dbReady ? db.tests_catalog.toArray() : []),
    [dbReady],
    []
  );

  const todaysOrders = useLiveQuery(
    () => (dbReady ? db.orders.where('work_date').equals(workDate).toArray() : []),
    [dbReady, workDate],
    []
  );

  const todaysOrderIdsKey = useMemo(
    () => todaysOrders.map((o) => o.id).join(','),
    [todaysOrders]
  );

  const todaysOrderTests = useLiveQuery(
    async () => {
      if (!dbReady || todaysOrders.length === 0) return [];
      const ids = todaysOrders.map((o) => o.id);
      return db.order_tests.where('order_id').anyOf(ids).toArray();
    },
    [dbReady, todaysOrderIdsKey],
    []
  );

  const catalogById = useMemo(() => {
    const map = new Map<string, TestCatalogItem>();
    for (const item of catalog) {
      map.set(item.id, item);
    }
    return map;
  }, [catalog]);

  const pendingOrdersCount = useMemo(
    () => todaysOrders.filter((o) => o.status === 'COLLECTED').length,
    [todaysOrders]
  );

  const readyHandOffCount = useMemo(
    () =>
      todaysOrders.filter((o) => o.status === 'COMPLETE' || o.status === 'READY').length,
    [todaysOrders]
  );

  const activePrintOrder = useMemo(
    () => (printOrderId ? todaysOrders.find((o) => o.id === printOrderId) ?? null : null),
    [printOrderId, todaysOrders]
  );

  const activePrintOrderTests = useMemo(
    () =>
      activePrintOrder
        ? todaysOrderTests.filter((ot) => ot.order_id === activePrintOrder.id)
        : [],
    [activePrintOrder, todaysOrderTests]
  );

  const handleUnlockPin = () => {
    setIsLocked(false);
  };

  const handleSyncConfigUpdated = async (nextConfig: SyncConfig | null) => {
    setSyncConfigState(nextConfig);
    await syncManager.configure(nextConfig, dataMinimization);
  };

  const handleDataMinimizationUpdated = (enabled: boolean) => {
    setDataMinimizationState(enabled);
    syncManager.setDataMinimization(enabled);
  };

  const effectiveApiKey =
    syncConfig?.apiKey || getEnvFirebaseDefaults().apiKey || '';
  const effectiveLabId =
    syncConfig?.labId || getEnvFirebaseDefaults().labId || 'default';

  const canOpenSettings = effectiveRole === 'admin' || effectiveRole === 'local';
  const hasBottomNav = effectiveRole === 'admin' || effectiveRole === 'local';

  if (dbError) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-sm rounded-2xl border border-rose-200 bg-white p-5 text-center shadow-sm">
          <h1 className="text-base font-bold text-rose-700">Storage Error</h1>
          <p className="mt-2 text-xs text-slate-600">{dbError}</p>
        </div>
      </div>
    );
  }

  if (!dbReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <div className="text-sm font-semibold text-teal-800">Loading LabFlow...</div>
      </div>
    );
  }

  // Strict Full-Screen Sign-In Gate when Firebase Cloud Sync is active (or previewed locally)
  if (
    (syncSnapshot.mode === 'firebase' &&
      (!syncSnapshot.authUser || syncSnapshot.userRole === 'unauthorized')) ||
    (syncSnapshot.mode === 'local' && previewLoginGate)
  ) {
    return (
      <RoleLoginGate
        apiKey={effectiveApiKey}
        labId={effectiveLabId}
        labDisplayName={labDisplayName}
        clinics={clinics}
        syncSnapshot={syncSnapshot}
        isDemoPreview={syncSnapshot.mode === 'local' && previewLoginGate}
        onExitDemoPreview={() => setPreviewLoginGate(false)}
        onResetSyncDefaults={() => {
          void clearStoredSyncConfigOverride().then((envCfg) =>
            handleSyncConfigUpdated(envCfg)
          );
        }}
        onRetrySync={() => void syncManager.syncNow(workDate)}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Header
        todayOrderCount={todaysOrders.length}
        workDate={workDate}
        isOnline={isOnline}
        syncSnapshot={syncSnapshot}
        effectiveRole={effectiveRole}
        doctorClinicScope={effectiveDoctorClinicScope}
        clinics={clinics}
        hasPinEnabled={Boolean(staffPin)}
        onSyncNow={() => void syncManager.syncNow(workDate)}
        onOpenStaffLogin={() => {
          if (effectiveApiKey) {
            setStaffLoginOpen(true);
          } else if (canOpenSettings) {
            setCatalogOpen(true);
          }
        }}
        onLockNow={() => setIsLocked(true)}
        onOpenCatalog={() => {
          if (canOpenSettings) setCatalogOpen(true);
        }}
      />

      {/* Local-Only Preview Switcher (NEVER rendered in Firebase production mode) */}
      {syncSnapshot.mode === 'local' && (
        <div className="no-print border-b border-indigo-200 bg-indigo-50/80 px-3 py-1.5">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-extrabold text-indigo-900">
              {t.localPreviewRoleLabel}:
            </span>
            {(
              [
                ['local', t.roleAllLocal],
                ['collection', t.roleCollectionBadge],
                ['bench', t.roleBenchBadge],
                ['doctor_all', t.roleDoctorBadge],
                ['doctor_er', `${t.roleDoctorBadge} (ER)`],
                ['manager', t.roleManagerBadge],
                ['admin', t.roleAdminBadge]
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLocalPreviewRole(key)}
                className={`rounded-lg px-2 py-0.5 font-bold transition ${
                  localPreviewRole === key
                    ? 'bg-indigo-700 text-white shadow-sm'
                    : 'bg-white text-indigo-800 hover:bg-indigo-100'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setPreviewLoginGate(true)}
              className="rounded-lg border border-teal-300 bg-teal-50 px-2 py-0.5 font-extrabold text-teal-900 hover:bg-teal-100"
            >
              {t.stationPreviewGateBtn}
            </button>
          </div>
        </div>
      )}

      <main className={activePrintOrder ? 'no-print' : undefined}>
        {enforcedScreen === 'collection' && (
          <CollectionScreen
            catalog={catalog}
            clinics={clinics}
            todaysOrders={todaysOrders}
            todaysOrderTests={todaysOrderTests}
            hasBottomNav={hasBottomNav}
          />
        )}

        {enforcedScreen === 'bench' && (
          <BenchScreen
            catalog={catalog}
            clinics={clinics}
            todaysOrders={todaysOrders}
            todaysOrderTests={todaysOrderTests}
            onOpenPrintCard={(orderId) => setPrintOrderId(orderId)}
          />
        )}

        {enforcedScreen === 'doctors' && (
          <DoctorInboxScreen
            catalog={catalog}
            clinics={clinics}
            todaysOrders={todaysOrders}
            todaysOrderTests={todaysOrderTests}
            labDisplayName={labDisplayName}
            userRole={effectiveRole}
            doctorClinicScope={effectiveDoctorClinicScope}
            onOpenPrintCard={(orderId) => setPrintOrderId(orderId)}
          />
        )}

        {enforcedScreen === 'manager' && (
          <ManagerReportScreen
            workDate={workDate}
            catalog={catalog}
            shifts={shifts}
            labDisplayName={labDisplayName}
            managerPhone={managerPhone}
            syncSnapshot={syncSnapshot}
          />
        )}
      </main>

      <BottomNav
        activeScreen={enforcedScreen}
        effectiveRole={effectiveRole}
        pendingOrdersCount={pendingOrdersCount}
        readyHandOffCount={readyHandOffCount}
        doctorArrivedCount={readyHandOffCount}
        onSelectScreen={setActiveScreen}
      />

      {canOpenSettings && (
        <CatalogDrawer
          open={catalogOpen}
          workDate={workDate}
          catalog={catalog}
          todaysOrders={todaysOrders}
          todaysOrderTests={todaysOrderTests}
          staffPin={staffPin}
          labDisplayName={labDisplayName}
          shifts={shifts}
          clinics={clinics}
          managerPhone={managerPhone}
          syncConfig={syncConfig}
          dataMinimization={dataMinimization}
          syncSnapshot={syncSnapshot}
          onPinUpdated={(nextPin) => {
            setStaffPinState(nextPin);
            if (!nextPin) setIsLocked(false);
          }}
          onLabNameUpdated={setLabDisplayNameState}
          onShiftsUpdated={setShiftsState}
          onClinicsUpdated={setClinicsState}
          onManagerPhoneUpdated={setManagerPhoneState}
          onSyncConfigUpdated={handleSyncConfigUpdated}
          onDataMinimizationUpdated={handleDataMinimizationUpdated}
          onSyncNow={() => void syncManager.syncNow(workDate)}
          onLockNow={() => setIsLocked(true)}
          onClose={() => setCatalogOpen(false)}
        />
      )}

      <StaffLoginModal
        open={staffLoginOpen}
        apiKey={effectiveApiKey}
        labId={effectiveLabId}
        onClose={() => setStaffLoginOpen(false)}
        onSignedIn={() => void syncManager.syncNow(workDate)}
      />

      {activePrintOrder && (
        <PrintCardModal
          order={activePrintOrder}
          orderTests={activePrintOrderTests}
          catalogById={catalogById}
          labDisplayName={labDisplayName}
          onClose={() => setPrintOrderId(null)}
        />
      )}

      {isLocked && staffPin && (
        <PinLockOverlay
          expectedPin={staffPin}
          onUnlock={handleUnlockPin}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <LabFlowShell />
    </LanguageProvider>
  );
}
