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
import { initDatabase } from './db/initDb';
import { db } from './db/schema';
import { LanguageProvider } from './i18n/LanguageContext';
import {
  getLabDisplayName,
  getStaffPin,
  getSyncConfig
} from './repositories/settingsRepository';
import { syncManager, type SyncSnapshot } from './sync/syncAdapter';
import type { AppScreen, SyncConfig, TestCatalogItem } from './types/lab';
import { getLocalWorkDate } from './utils/format';

function LabFlowShell() {
  const [dbReady, setDbReady] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [activeScreen, setActiveScreen] = useState<AppScreen>('collection');
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [printOrderId, setPrintOrderId] = useState<string | null>(null);
  const [staffPin, setStaffPinState] = useState<string | null>(null);
  const [labDisplayName, setLabDisplayNameState] = useState<string>('');
  const [syncConfig, setSyncConfigState] = useState<SyncConfig | null>(null);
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

  // Initialize & seed IndexedDB once, then load staff PIN, lab header, and optional Supabase sync
  useEffect(() => {
    let active = true;
    initDatabase()
      .then(async () => {
        const [savedPin, savedLabName, savedSync] = await Promise.all([
          getStaffPin(),
          getLabDisplayName(),
          getSyncConfig()
        ]);
        if (!active) return;
        setStaffPinState(savedPin);
        setLabDisplayNameState(savedLabName);
        setSyncConfigState(savedSync);
        if (savedPin) {
          setIsLocked(true);
        }
        setDbReady(true);
        // Start cloud sync in the background if configured (never blocks offline boot)
        void syncManager.configure(savedSync);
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

  // Re-target day-scoped sync adapters when local calendar date rolls over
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

  const readyBoardCount = useMemo(
    () => todaysOrders.filter((o) => o.status === 'READY').length,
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
    await syncManager.configure(nextConfig);
  };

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

  // Screen 4: Public Ready Board takes over the full viewport (no staff header/nav, numbers ONLY)
  if (activeScreen === 'ready_board') {
    return (
      <>
        <ReadyBoardScreen
          todaysOrders={todaysOrders}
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
        readyBoardCount={readyBoardCount}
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
        syncSnapshot={syncSnapshot}
        onPinUpdated={(nextPin) => {
          setStaffPinState(nextPin);
          if (!nextPin) setIsLocked(false);
        }}
        onLabNameUpdated={setLabDisplayNameState}
        onSyncConfigUpdated={handleSyncConfigUpdated}
        onSyncNow={() => void syncManager.syncNow(workDate)}
        onLockNow={() => setIsLocked(true)}
        onClose={() => setCatalogOpen(false)}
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
