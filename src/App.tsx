import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BenchScreen } from './components/BenchScreen';
import { BottomNav } from './components/BottomNav';
import { CatalogDrawer } from './components/CatalogDrawer';
import { CollectionScreen } from './components/CollectionScreen';
import { Header } from './components/Header';
import { PinLockOverlay } from './components/PinLockOverlay';
import { PrintCardModal } from './components/PrintCardModal';
import { ReadyBoardScreen } from './components/ReadyBoardScreen';
import { StaffLoginModal } from './components/StaffLoginModal';
import { initDatabase } from './db/initDb';
import { db } from './db/schema';
import { LanguageProvider } from './i18n/LanguageContext';
import {
  getDataMinimization,
  getEnvFirebaseDefaults,
  getLabDisplayName,
  getStaffPin,
  getSyncConfig
} from './repositories/settingsRepository';
import { syncManager, type SyncSnapshot } from './sync/syncAdapter';
import type {
  AppScreen,
  ReadyBoardItem,
  SyncConfig,
  TestCatalogItem
} from './types/lab';
import { getLocalWorkDate } from './utils/format';

function LabFlowShell() {
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [activeScreen, setActiveScreen] = useState<AppScreen>('collection');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [staffLoginOpen, setStaffLoginOpen] = useState(false);
  const [printOrderId, setPrintOrderId] = useState<string | null>(null);
  const [staffPin, setStaffPinState] = useState<string | null>(null);
  const [labDisplayName, setLabDisplayNameState] = useState<string>('');
  const [syncConfig, setSyncConfigState] = useState<SyncConfig | null>(null);
  const [dataMinimization, setDataMinimizationState] = useState<boolean>(false);
  const [syncSnapshot, setSyncSnapshot] = useState<SyncSnapshot>(() =>
    syncManager.getSnapshot()
  );
  const [isLocked, setIsLocked] = useState(false);
  const [pendingExitFromBoard, setPendingExitFromBoard] = useState(false);
  const [workDate, setWorkDate] = useState<string>(() => getLocalWorkDate());
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  // Subscribe to sync status updates
  useEffect(() => {
    return syncManager.subscribe(setSyncSnapshot);
  }, []);

  // Initialize & seed IndexedDB once, then load local screen-lock PIN, lab header, and locked-down Firebase sync
  useEffect(() => {
    let active = true;
    initDatabase()
      .then(async () => {
        const [savedPin, savedLabName, savedSync, savedMinimize] = await Promise.all([
          getStaffPin(),
          getLabDisplayName(),
          getSyncConfig(),
          getDataMinimization()
        ]);
        if (!active) return;
        setStaffPinState(savedPin);
        setLabDisplayNameState(savedLabName);
        setSyncConfigState(savedSync);
        setDataMinimizationState(savedMinimize);
        if (savedPin) {
          setIsLocked(true);
        }
        setDbReady(true);
        // Start locked-down Firebase sync in the background if configured (never blocks offline boot)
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

  // Build privacy-isolated ReadyBoardItem[] (`lab_number` + `updated_at` ONLY — zero `patient_name`)
  const readyBoardItems = useMemo<ReadyBoardItem[]>(() => {
    const deliveredNumbers = new Set<number>();
    const byNumber = new Map<number, ReadyBoardItem>();

    for (const order of todaysOrders) {
      if (order.status === 'DELIVERED') {
        deliveredNumbers.add(order.lab_number);
      } else if (order.status === 'READY') {
        byNumber.set(order.lab_number, {
          lab_number: order.lab_number,
          status: 'READY',
          updated_at: order.ready_at || order.created_at
        });
      }
    }

    for (const remoteItem of syncSnapshot.remoteReadyBoard) {
      if (deliveredNumbers.has(remoteItem.lab_number)) continue;
      if (!byNumber.has(remoteItem.lab_number)) {
        byNumber.set(remoteItem.lab_number, remoteItem);
      }
    }

    return Array.from(byNumber.values());
  }, [todaysOrders, syncSnapshot.remoteReadyBoard]);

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

  const handleExitReadyBoard = () => {
    if (staffPin) {
      setPendingExitFromBoard(true);
      setIsLocked(true);
    } else {
      setActiveScreen('bench');
    }
  };

  const handleUnlockPin = () => {
    setIsLocked(false);
    if (pendingExitFromBoard) {
      setPendingExitFromBoard(false);
      setActiveScreen('bench');
    }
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

  // Screen 4: Public Ready Board takes over the full viewport (numbers ONLY — zero Order PII passed)
  if (activeScreen === 'ready_board') {
    return (
      <>
        <ReadyBoardScreen
          readyItems={readyBoardItems}
          onExitToStaff={handleExitReadyBoard}
        />

        {isLocked && staffPin && (
          <PinLockOverlay
            expectedPin={staffPin}
            onUnlock={handleUnlockPin}
            onCancel={
              pendingExitFromBoard
                ? () => {
                    setIsLocked(false);
                    setPendingExitFromBoard(false);
                  }
                : undefined
            }
          />
        )}
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <Header
        todayOrderCount={todaysOrders.length}
        workDate={workDate}
        isOnline={isOnline}
        syncSnapshot={syncSnapshot}
        hasPinEnabled={Boolean(staffPin)}
        onSyncNow={() => void syncManager.syncNow(workDate)}
        onOpenStaffLogin={() => {
          if (effectiveApiKey) {
            setStaffLoginOpen(true);
          } else {
            setCatalogOpen(true);
          }
        }}
        onLockNow={() => setIsLocked(true)}
        onOpenCatalog={() => setCatalogOpen(true)}
      />

      <main className={activePrintOrder ? 'no-print' : undefined}>
        {activeScreen === 'collection' && (
          <CollectionScreen
            catalog={catalog}
            todaysOrders={todaysOrders}
            todaysOrderTests={todaysOrderTests}
          />
        )}

        {activeScreen === 'bench' && (
          <BenchScreen
            catalog={catalog}
            todaysOrders={todaysOrders}
            todaysOrderTests={todaysOrderTests}
            onOpenPrintCard={(orderId) => setPrintOrderId(orderId)}
          />
        )}
      </main>

      <BottomNav
        activeScreen={activeScreen}
        pendingOrdersCount={pendingOrdersCount}
        readyHandOffCount={readyHandOffCount}
        readyBoardCount={readyBoardItems.length}
        onSelectScreen={setActiveScreen}
        onOpenCatalog={() => setCatalogOpen(true)}
      />

      <CatalogDrawer
        open={catalogOpen}
        workDate={workDate}
        catalog={catalog}
        todaysOrders={todaysOrders}
        todaysOrderTests={todaysOrderTests}
        staffPin={staffPin}
        labDisplayName={labDisplayName}
        syncConfig={syncConfig}
        dataMinimization={dataMinimization}
        syncSnapshot={syncSnapshot}
        onPinUpdated={(nextPin) => {
          setStaffPinState(nextPin);
          if (!nextPin) setIsLocked(false);
        }}
        onLabNameUpdated={setLabDisplayNameState}
        onSyncConfigUpdated={handleSyncConfigUpdated}
        onDataMinimizationUpdated={handleDataMinimizationUpdated}
        onSyncNow={() => void syncManager.syncNow(workDate)}
        onLockNow={() => setIsLocked(true)}
        onClose={() => setCatalogOpen(false)}
      />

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
