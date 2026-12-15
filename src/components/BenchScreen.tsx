import { useEffect, useMemo, useState } from 'react';
import {
  BellRing,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Microscope,
  Pencil,
  Printer,
  Search,
  Stethoscope,
  UserCheck,
  X
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { updateOrderStatus } from '../repositories/orderRepository';
import type {
  ClinicOption,
  Order,
  OrderTest,
  SaveOrderTestResultOutcome,
  SectionId,
  TestCatalogItem
} from '../types/lab';
import { formatLabNumber, formatShortTime } from '../utils/format';
import { evaluateHa360FieldFlag, isCbcHa360Panel } from '../utils/ha360Parser';
import {
  evaluateQualitativeFlag,
  formatReferenceRange,
  parsePanelResult
} from '../utils/results';
import { SECTION_MAP, SECTIONS } from '../utils/sections';
import { getClinicLabel } from '../utils/shiftsAndClinics';
import { ResultEntryCard } from './ResultEntryCard';
import { ResultFlagBadge } from './ResultFlagBadge';

type BenchTab = 'queue' | 'ready';

const TECH_STORAGE_KEY = 'labflow_tech_initials';

interface BenchScreenProps {
  catalog: TestCatalogItem[];
  clinics: ClinicOption[];
  todaysOrders: Order[];
  todaysOrderTests: OrderTest[];
  onOpenPrintCard?: (orderId: string) => void;
}

interface CompletionBanner {
  type: 'complete' | 'waiting';
  orderId: string;
  labNumber: number;
  patientName: string;
  remainingSections: SectionId[];
}

function getInitialTech(): string {
  try {
    return localStorage.getItem(TECH_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function BenchScreen({
  catalog,
  clinics,
  todaysOrders,
  todaysOrderTests,
  onOpenPrintCard
}: BenchScreenProps) {
  const { lang, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<BenchTab>('queue');
  const [selectedSection, setSelectedSection] = useState<SectionId | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [techInitials, setTechInitials] = useState<string>(getInitialTech);
  const [collapsedOrders, setCollapsedOrders] = useState<Set<string>>(() => new Set());
  const [editingReadyOrderId, setEditingReadyOrderId] = useState<string | null>(null);
  const [highlightedOrderId, setHighlightedOrderId] = useState<string | null>(null);
  const [showDelivered, setShowDelivered] = useState(false);
  const [banner, setBanner] = useState<CompletionBanner | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(TECH_STORAGE_KEY, techInitials);
    } catch {
      // Ignore storage failures
    }
  }, [techInitials]);

  // Auto-dismiss the "waiting on other sections" info toast after 4.5s;
  // keep the green COMPLETE alert visible until tapped or dismissed.
  useEffect(() => {
    if (!banner || banner.type !== 'waiting') return;
    const timer = window.setTimeout(() => {
      setBanner((prev) => (prev?.type === 'waiting' ? null : prev));
    }, 4500);
    return () => window.clearTimeout(timer);
  }, [banner]);

  const catalogById = useMemo(() => {
    const map = new Map<string, TestCatalogItem>();
    for (const item of catalog) {
      map.set(item.id, item);
    }
    return map;
  }, [catalog]);

  const testsByOrderId = useMemo(() => {
    const map = new Map<string, OrderTest[]>();
    for (const ot of todaysOrderTests) {
      const existing = map.get(ot.order_id);
      if (existing) existing.push(ot);
      else map.set(ot.order_id, [ot]);
    }
    return map;
  }, [todaysOrderTests]);

  const collectedOrders = useMemo(
    () =>
      todaysOrders
        .filter((o) => o.status === 'COLLECTED')
        .sort((a, b) => a.lab_number - b.lab_number),
    [todaysOrders]
  );

  const readyHandOffOrders = useMemo(
    () =>
      todaysOrders
        .filter((o) => o.status === 'COMPLETE' || o.status === 'READY')
        .sort((a, b) => {
          // Put READY and newly COMPLETE orders clearly sorted by lab_number descending so latest finished is on top
          if (a.status !== b.status) {
            return a.status === 'COMPLETE' ? -1 : 1;
          }
          return b.lab_number - a.lab_number;
        }),
    [todaysOrders]
  );

  const deliveredOrders = useMemo(
    () =>
      todaysOrders
        .filter((o) => o.status === 'DELIVERED')
        .sort((a, b) => b.lab_number - a.lab_number),
    [todaysOrders]
  );

  // Pending test counts per section across active COLLECTED orders
  const pendingCountsBySection = useMemo(() => {
    const counts: Record<SectionId, number> = {
      serology: 0,
      hematology: 0,
      chemistry: 0,
      hormones: 0,
      parasitology: 0
    };
    const collectedIds = new Set(collectedOrders.map((o) => o.id));
    for (const ot of todaysOrderTests) {
      if (ot.status === 'PENDING' && collectedIds.has(ot.order_id)) {
        counts[ot.section] += 1;
      }
    }
    return counts;
  }, [collectedOrders, todaysOrderTests]);

  const totalPendingTestsCount = useMemo(
    () => Object.values(pendingCountsBySection).reduce((a, b) => a + b, 0),
    [pendingCountsBySection]
  );

  const matchesSearch = (order: Order): boolean => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    const formattedNum = formatLabNumber(order.lab_number).toLowerCase();
    const rawNum = String(order.lab_number);
    return (
      formattedNum.includes(q) ||
      rawNum.includes(q) ||
      order.patient_name.toLowerCase().includes(q)
    );
  };

  const filteredQueueOrders = useMemo(() => {
    return collectedOrders.filter((order) => {
      if (!matchesSearch(order)) return false;
      if (selectedSection === 'all') return true;
      const ots = testsByOrderId.get(order.id) ?? [];
      return ots.some((ot) => ot.section === selectedSection && ot.status === 'PENDING');
    });
  }, [collectedOrders, selectedSection, testsByOrderId, searchQuery]);

  const filteredReadyOrders = useMemo(
    () => readyHandOffOrders.filter(matchesSearch),
    [readyHandOffOrders, searchQuery]
  );

  const toggleCollapseOrder = (orderId: string) => {
    setCollapsedOrders((prev) => {
      const next = new Set(prev);
      if (next.has(orderId)) next.delete(orderId);
      else next.add(orderId);
      return next;
    });
  };

  const handleResultSaved = (outcome: SaveOrderTestResultOutcome) => {
    if (outcome.justCompletedOrder) {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([45, 45, 70]);
      }
      setBanner({
        type: 'complete',
        orderId: outcome.order.id,
        labNumber: outcome.order.lab_number,
        patientName: outcome.order.patient_name,
        remainingSections: []
      });
    } else if (outcome.remainingPendingCount > 0) {
      setBanner({
        type: 'waiting',
        orderId: outcome.order.id,
        labNumber: outcome.order.lab_number,
        patientName: outcome.order.patient_name,
        remainingSections: outcome.remainingSections
      });
    }
  };

  const handleJumpToReadyOrder = (orderId: string) => {
    setActiveTab('ready');
    setHighlightedOrderId(orderId);
    setBanner(null);
    window.setTimeout(() => {
      setHighlightedOrderId((prev) => (prev === orderId ? null : prev));
    }, 3500);
  };

  const handleOrderStatusAction = async (
    orderId: string,
    nextStatus: 'READY' | 'DELIVERED'
  ) => {
    setBusyOrderId(orderId);
    try {
      await updateOrderStatus(orderId, nextStatus);
      if (editingReadyOrderId === orderId) {
        setEditingReadyOrderId(null);
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const formatSectionList = (sections: SectionId[]): string =>
    sections
      .map((secId) =>
        lang === 'ar' ? SECTION_MAP[secId].short_ar : SECTION_MAP[secId].short_en
      )
      .join('، ');

  return (
    <div className="mx-auto max-w-4xl px-3 pb-28 pt-3 sm:px-4">
      {/* Immediate Multi-Section Completion Alert Banner */}
      {banner && banner.type === 'complete' && (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-emerald-500 bg-emerald-600 px-3.5 py-3 text-white shadow-lg"
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/20">
              <BellRing className="h-5 w-5 animate-bounce" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black tracking-tight">
                {formatLabNumber(banner.labNumber)} • {t.orderCompleteBannerTitle}
              </div>
              <div className="truncate text-xs text-emerald-50">
                {t.orderCompleteBannerSub} {banner.patientName}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleJumpToReadyOrder(banner.orderId)}
              className="h-9 rounded-xl bg-white px-3.5 text-xs font-extrabold text-emerald-800 shadow-sm transition active:scale-95 hover:bg-emerald-50"
            >
              {t.openReadyTabBtn}
            </button>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15 text-white hover:bg-white/25"
              aria-label="Dismiss"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Subtle Waiting-On-Other-Sections Toast */}
      {banner && banner.type === 'waiting' && (
        <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-950">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-amber-600" />
            <span>
              <strong className="font-mono">{formatLabNumber(banner.labNumber)}</strong>{' '}
              — {t.savedWaitingBanner}{' '}
              <strong>{formatSectionList(banner.remainingSections)}</strong>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="rounded-lg p-1 text-amber-700 hover:bg-amber-100"
            aria-label="Dismiss"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Bench Queue vs. Ready to Hand Out Switcher */}
      <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-200/80 p-1">
        <button
          type="button"
          onClick={() => setActiveTab('queue')}
          className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-bold transition ${
            activeTab === 'queue'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Microscope className="h-4 w-4" />
          <span>{t.benchQueueTab}</span>
          <span
            className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-extrabold ${
              activeTab === 'queue'
                ? 'bg-teal-100 text-teal-800'
                : 'bg-slate-300/80 text-slate-700'
            }`}
          >
            {collectedOrders.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ready')}
          className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-bold transition ${
            activeTab === 'ready'
              ? 'bg-emerald-600 text-white shadow-sm'
              : readyHandOffOrders.length > 0
                ? 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <CheckCircle2 className="h-4 w-4" />
          <span className="truncate">{t.readyHandOffTab}</span>
          <span
            className={`inline-flex min-w-[22px] items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-extrabold ${
              activeTab === 'ready'
                ? 'bg-white/25 text-white'
                : readyHandOffOrders.length > 0
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-300/80 text-slate-700'
            }`}
          >
            {readyHandOffOrders.length}
          </span>
        </button>
      </div>

      {/* Search + Optional Tech Initials Strip */}
      <div className="mb-3 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.benchSearchPlaceholder}
            className="h-11 w-full rounded-xl border border-slate-300 bg-white pe-9 ps-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute end-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <div className="flex h-11 shrink-0 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-2.5">
          <UserCheck className="h-4 w-4 shrink-0 text-teal-700" />
          <input
            type="text"
            value={techInitials}
            onChange={(e) => setTechInitials(e.target.value.slice(0, 14))}
            placeholder={t.techInitialsPlaceholder}
            aria-label={t.techInitialsLabel}
            className="w-16 bg-transparent text-xs font-bold text-slate-800 placeholder:font-normal placeholder:text-slate-400 focus:outline-none sm:w-20"
          />
        </div>
      </div>

      {/* ==================== TAB 1: BENCH QUEUE ==================== */}
      {activeTab === 'queue' && (
        <>
          {/* 5-Section Filter Chips with Live Pending Test Badges */}
          <div className="no-scrollbar mb-3 flex items-center gap-1.5 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedSection('all')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition active:scale-95 ${
                selectedSection === 'all'
                  ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span>{t.allSections}</span>
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                  selectedSection === 'all'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-700'
                }`}
              >
                {totalPendingTestsCount}
              </span>
            </button>

            {SECTIONS.map((sec) => {
              const isActive = selectedSection === sec.id;
              const pendingCount = pendingCountsBySection[sec.id];
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedSection(sec.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-bold transition active:scale-95 ${
                    isActive
                      ? sec.pillActiveClass
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      isActive ? 'bg-white' : sec.dotClass
                    }`}
                  />
                  <span>{lang === 'ar' ? sec.short_ar : sec.short_en}</span>
                  {pendingCount > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                        isActive
                          ? 'bg-white/25 text-white'
                          : 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      {pendingCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {/* Pending Orders Queue */}
          {filteredQueueOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
              <CheckCircle2 className="mx-auto mb-2.5 h-10 w-10 text-emerald-500" />
              <p className="text-sm font-bold text-slate-700">
                {selectedSection === 'all'
                  ? t.noPendingOrders
                  : t.noPendingInSection}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredQueueOrders.map((order) => {
                const allOrderTests = testsByOrderId.get(order.id) ?? [];
                const doneCount = allOrderTests.filter((ot) => ot.status === 'DONE').length;
                const totalCount = allOrderTests.length;

                // Wait-All tracking: other sections still waiting
                const pendingOtherSections = Array.from(
                  new Set(
                    allOrderTests
                      .filter(
                        (ot) =>
                          ot.status === 'PENDING' &&
                          (selectedSection === 'all' || ot.section !== selectedSection)
                      )
                      .map((ot) => ot.section)
                  )
                );

                // Tests shown inside this card: when filtered by section, show that section's tests
                const visibleTests = (
                  selectedSection === 'all'
                    ? allOrderTests
                    : allOrderTests.filter((ot) => ot.section === selectedSection)
                )
                  .slice()
                  .sort((a, b) => {
                    if (a.status !== b.status) return a.status === 'PENDING' ? -1 : 1;
                    return a.section.localeCompare(b.section);
                  });

                const isCollapsed = collapsedOrders.has(order.id);

                return (
                  <article
                    key={order.id}
                    className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                  >
                    {/* Order Header */}
                    <button
                      type="button"
                      onClick={() => toggleCollapseOrder(order.id)}
                      className="flex w-full items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-3.5 py-3 text-start transition hover:bg-slate-100/70"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex min-w-[60px] items-center justify-center rounded-xl bg-teal-700 px-2.5 py-1.5 font-mono text-base font-black text-white shadow-sm">
                          {formatLabNumber(order.lab_number)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h3 className="truncate text-sm font-extrabold text-slate-900">
                              {order.patient_name}
                            </h3>
                            {(order.age || order.sex) && (
                              <span className="rounded-md bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                {[order.age, order.sex].filter(Boolean).join(' / ')}
                              </span>
                            )}
                            {order.is_exempt && (
                              <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-700">
                                {t.exemptBadge}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                            <span>{formatShortTime(order.created_at)}</span>
                            <span>•</span>
                            <span className="font-bold text-teal-800">
                              {doneCount}/{totalCount} {t.doneStatus}
                            </span>
                            {selectedSection !== 'all' &&
                              pendingOtherSections.length > 0 && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                                  <Clock className="h-3 w-3" />
                                  {t.waitingOnLabel}:{' '}
                                  {formatSectionList(pendingOtherSections)}
                                </span>
                              )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isCollapsed ? (
                          <ChevronDown className="h-5 w-5 text-slate-400" />
                        ) : (
                          <ChevronUp className="h-5 w-5 text-slate-400" />
                        )}
                      </div>
                    </button>

                    {/* Order Test Entry Cards */}
                    {!isCollapsed && (
                      <div className="space-y-2.5 p-3">
                        {visibleTests.map((ot) => {
                          const cat = catalogById.get(ot.test_id);
                          if (!cat) return null;
                          return (
                            <ResultEntryCard
                              key={ot.id}
                              order={order}
                              orderTest={ot}
                              catalogItem={cat}
                              techInitials={techInitials}
                              onResultSaved={handleResultSaved}
                            />
                          );
                        })}

                        {/* Multi-section Wait-All indicator when viewing All sections */}
                        {selectedSection === 'all' &&
                          pendingOtherSections.length > 1 && (
                            <div className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600">
                              <Clock className="h-3.5 w-3.5 text-amber-600" />
                              <span>
                                {t.waitingOnLabel}:{' '}
                                {formatSectionList(pendingOtherSections)}
                              </span>
                            </div>
                          )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* ==================== TAB 2: READY TO HAND OUT ==================== */}
      {activeTab === 'ready' && (
        <div className="space-y-3">
          {filteredReadyOrders.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
              <CheckCheck className="mx-auto mb-2.5 h-10 w-10 text-slate-300" />
              <p className="text-sm font-bold text-slate-600">{t.noReadyOrders}</p>
            </div>
          ) : (
            filteredReadyOrders.map((order) => {
              const allOrderTests = (testsByOrderId.get(order.id) ?? [])
                .slice()
                .sort((a, b) => a.section.localeCompare(b.section));
              const isEditingThisOrder = editingReadyOrderId === order.id;
              const isHighlighted = highlightedOrderId === order.id;
              const isOnBoard = order.status === 'READY';

              return (
                <article
                  key={order.id}
                  className={`overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
                    isHighlighted
                      ? 'border-emerald-500 ring-2 ring-emerald-400'
                      : isOnBoard
                        ? 'border-emerald-300'
                        : 'border-slate-200'
                  }`}
                >
                  {/* Card Header */}
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-3 ${
                      isOnBoard
                        ? 'border-emerald-200 bg-emerald-50/70'
                        : 'border-slate-100 bg-slate-50/70'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex min-w-[60px] items-center justify-center rounded-xl bg-emerald-600 px-2.5 py-1.5 font-mono text-base font-black text-white shadow-sm">
                        {formatLabNumber(order.lab_number)}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="truncate text-base font-extrabold text-slate-900">
                            {order.patient_name}
                          </h3>
                          {(order.age || order.sex) && (
                            <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 ring-1 ring-slate-200">
                              {[order.age, order.sex].filter(Boolean).join(' / ')}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${
                              isOnBoard
                                ? 'bg-emerald-600 text-white'
                                : 'bg-teal-100 text-teal-800'
                            }`}
                          >
                            {isOnBoard ? t.onReadyBoardStatus : t.completeStatus}
                          </span>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-teal-800 ring-1 ring-teal-200">
                            {getClinicLabel(order.clinic_id, clinics, lang)}
                            {order.doctor_name ? ` • ${order.doctor_name}` : ''}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {allOrderTests.length} {t.testsShort}
                          </span>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() =>
                        setEditingReadyOrderId(isEditingThisOrder ? null : order.id)
                      }
                      className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>
                        {isEditingThisOrder ? t.doneEditingBtn : t.editResultsBtn}
                      </span>
                    </button>
                  </div>

                  {/* Consolidated Results Preview or Inline Edit Mode */}
                  <div className="space-y-2.5 p-3.5">
                    {isEditingThisOrder ? (
                      allOrderTests.map((ot) => {
                        const cat = catalogById.get(ot.test_id);
                        if (!cat) return null;
                        return (
                          <ResultEntryCard
                            key={ot.id}
                            order={order}
                            orderTest={ot}
                            catalogItem={cat}
                            techInitials={techInitials}
                            onResultSaved={handleResultSaved}
                          />
                        );
                      })
                    ) : (
                      <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-slate-50/50">
                        {allOrderTests.map((ot) => {
                          const cat = catalogById.get(ot.test_id);
                          if (!cat) return null;
                          const sec = SECTION_MAP[cat.section];
                          const parsedPanel =
                            cat.result_type === 'panel'
                              ? parsePanelResult(ot.result_value)
                              : null;
                          const refText =
                            cat.result_type === 'numeric'
                              ? formatReferenceRange(cat, order.sex)
                              : '';

                          return (
                            <div key={ot.id} className="px-3 py-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`h-2 w-2 rounded-full ${sec.dotClass}`}
                                  />
                                  <span className="text-xs font-extrabold text-slate-900">
                                    {lang === 'ar' ? cat.name_ar : cat.name_en}
                                  </span>
                                </div>
                                <ResultFlagBadge flag={ot.flag} compact />
                              </div>

                              {parsedPanel ? (
                                <div className="mt-1.5 flex flex-wrap gap-1.5">
                                  {Object.entries(parsedPanel).map(([k, v]) => {
                                    const subFlag =
                                      cat.panel_mode === 'qualitative'
                                        ? evaluateQualitativeFlag(v, cat)
                                        : isCbcHa360Panel(cat.id, cat.sub_fields)
                                          ? evaluateHa360FieldFlag(k, v, order.sex)
                                          : '';
                                    return (
                                      <span
                                        key={k}
                                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs ${
                                          subFlag === 'REACTIVE' || subFlag === 'HIGH'
                                            ? 'border-rose-300 bg-rose-100 font-bold text-rose-900'
                                            : subFlag === 'LOW'
                                              ? 'border-sky-300 bg-sky-100 font-bold text-sky-900'
                                              : subFlag === 'INVALID'
                                                ? 'border-amber-300 bg-amber-100 font-bold text-amber-950'
                                                : 'border-slate-200 bg-white text-slate-800'
                                        }`}
                                      >
                                        <span className="text-slate-500">{k}:</span>
                                        <span className="font-extrabold">{v}</span>
                                      </span>
                                    );
                                  })}
                                </div>
                              ) : (
                                <div className="mt-1 flex flex-wrap items-baseline gap-2">
                                  <span className="text-sm font-black text-slate-900">
                                    {ot.result_value}
                                    {cat.unit ? ` ${cat.unit}` : ''}
                                  </span>
                                  {refText && (
                                    <span className="text-[11px] text-slate-500">
                                      ({t.refRangeLabel}: {refText})
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Hand-Off Actions */}
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
                      {onOpenPrintCard && (
                        <button
                          type="button"
                          onClick={() => onOpenPrintCard(order.id)}
                          className="flex h-11 items-center justify-center gap-2 rounded-xl border border-teal-600 bg-teal-50 px-3 text-xs font-extrabold text-teal-800 transition active:scale-[0.98] hover:bg-teal-100 sm:text-sm"
                        >
                          <Printer className="h-4 w-4 shrink-0" />
                          <span>{t.copyPrintBtn}</span>
                        </button>
                      )}

                      {!isOnBoard && (
                        <button
                          type="button"
                          disabled={busyOrderId === order.id}
                          onClick={() => handleOrderStatusAction(order.id, 'READY')}
                          className="flex h-11 items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-50 px-3 text-xs font-extrabold text-emerald-800 transition active:scale-[0.98] hover:bg-emerald-100 disabled:opacity-50 sm:text-sm"
                        >
                          <Stethoscope className="h-4 w-4 shrink-0" />
                          <span>{t.sendToDoctorBtn}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyOrderId === order.id}
                        onClick={() => handleOrderStatusAction(order.id, 'DELIVERED')}
                        className={`flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 text-xs font-extrabold text-white shadow-sm transition active:scale-[0.98] hover:bg-slate-800 disabled:opacity-50 sm:text-sm ${
                          isOnBoard ? 'sm:col-span-2' : ''
                        }`}
                      >
                        <CheckCheck className="h-4 w-4 shrink-0" />
                        <span>{t.markDeliveredBtn}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}

          {/* Optional Collapsible Delivered Today Archive */}
          {deliveredOrders.length > 0 && (
            <div className="pt-2">
              <button
                type="button"
                onClick={() => setShowDelivered((prev) => !prev)}
                className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50"
              >
                <span>
                  {showDelivered ? t.hideDeliveredToday : t.showDeliveredToday} (
                  {deliveredOrders.length})
                </span>
                {showDelivered ? (
                  <ChevronUp className="h-4 w-4" />
                ) : (
                  <ChevronDown className="h-4 w-4" />
                )}
              </button>

              {showDelivered && (
                <div className="mt-2 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-3.5">
                  {deliveredOrders.map((order) => (
                    <div
                      key={order.id}
                      className="flex items-center justify-between py-2.5 text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-bold text-slate-600">
                          {formatLabNumber(order.lab_number)}
                        </span>
                        <span className="font-bold text-slate-800">
                          {order.patient_name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-semibold text-slate-400">
                          {t.deliveredStatus} •{' '}
                          {order.delivered_at ? formatShortTime(order.delivered_at) : ''}
                        </span>
                        {onOpenPrintCard && (
                          <button
                            type="button"
                            onClick={() => onOpenPrintCard(order.id)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                            aria-label={t.copyPrintBtn}
                          >
                            <Printer className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
