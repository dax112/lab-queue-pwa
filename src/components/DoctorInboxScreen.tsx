import { useMemo, useState } from 'react';
import {
  BellRing,
  Building2,
  CheckCheck,
  Clock,
  Copy,
  Eye,
  EyeOff,
  FileText,
  Printer,
  Search,
  Stethoscope,
  UserCheck,
  X
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  markOrderCalledIn,
  updateOrderStatus
} from '../repositories/orderRepository';
import type {
  ClinicOption,
  Order,
  OrderTest,
  TestCatalogItem,
  UserRole
} from '../types/lab';
import {
  buildPlainTextReport,
  copyTextOfflineSafe
} from '../utils/exportAndPrint';
import { formatLabNumber, formatShortTime } from '../utils/format';
import { evaluateHa360FieldFlag, isCbcHa360Panel } from '../utils/ha360Parser';
import {
  evaluateQualitativeFlag,
  formatReferenceRange,
  parsePanelResult
} from '../utils/results';
import { SECTION_MAP } from '../utils/sections';
import { getClinicLabel } from '../utils/shiftsAndClinics';
import { ResultFlagBadge } from './ResultFlagBadge';

type DoctorQueueFilter = 'arrived' | 'in_lab' | 'seen';

interface DoctorInboxScreenProps {
  catalog: TestCatalogItem[];
  clinics: ClinicOption[];
  todaysOrders: Order[];
  todaysOrderTests: OrderTest[];
  labDisplayName: string;
  userRole: UserRole;
  doctorClinicScope?: string | null;
  onOpenPrintCard?: (orderId: string) => void;
}

export function DoctorInboxScreen({
  catalog,
  clinics,
  todaysOrders,
  todaysOrderTests,
  labDisplayName,
  userRole,
  doctorClinicScope = null,
  onOpenPrintCard
}: DoctorInboxScreenProps) {
  const { lang, t } = useLanguage();
  const [selectedClinicId, setSelectedClinicId] = useState<string>(
    doctorClinicScope ?? 'all'
  );
  const [statusFilter, setStatusFilter] = useState<DoctorQueueFilter>('arrived');
  const [searchQuery, setSearchQuery] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [inspectingOrderId, setInspectingOrderId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const effectiveClinicFilter = doctorClinicScope ?? selectedClinicId;
  const canActOnInbox = userRole !== 'manager';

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
      const list = map.get(ot.order_id);
      if (list) list.push(ot);
      else map.set(ot.order_id, [ot]);
    }
    return map;
  }, [todaysOrderTests]);

  const scopedOrders = useMemo(() => {
    if (!doctorClinicScope) return todaysOrders;
    return todaysOrders.filter(
      (order) => (order.clinic_id || 'outpatient') === doctorClinicScope
    );
  }, [todaysOrders, doctorClinicScope]);

  const arrivedCountsByClinic = useMemo(() => {
    const counts = new Map<string, number>();
    for (const order of scopedOrders) {
      if (order.status === 'COMPLETE' || order.status === 'READY') {
        const cid = order.clinic_id || 'outpatient';
        counts.set(cid, (counts.get(cid) ?? 0) + 1);
      }
    }
    return counts;
  }, [scopedOrders]);

  const totalArrived = useMemo(
    () =>
      scopedOrders.filter((o) => o.status === 'COMPLETE' || o.status === 'READY')
        .length,
    [scopedOrders]
  );
  const totalInLab = useMemo(
    () => scopedOrders.filter((o) => o.status === 'COLLECTED').length,
    [scopedOrders]
  );
  const totalSeen = useMemo(
    () => scopedOrders.filter((o) => o.status === 'DELIVERED').length,
    [scopedOrders]
  );

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedOrders
      .filter((order) => {
        if (statusFilter === 'arrived') {
          if (order.status !== 'COMPLETE' && order.status !== 'READY') return false;
        } else if (statusFilter === 'in_lab') {
          if (order.status !== 'COLLECTED') return false;
        } else if (order.status !== 'DELIVERED') {
          return false;
        }

        if (effectiveClinicFilter !== 'all') {
          const cid = order.clinic_id || 'outpatient';
          if (cid !== effectiveClinicFilter) return false;
        }

        if (!q) return true;
        const numStr = formatLabNumber(order.lab_number).toLowerCase();
        const plainNum = String(order.lab_number);
        return (
          numStr.includes(q) ||
          plainNum === q ||
          order.patient_name.toLowerCase().includes(q) ||
          (order.doctor_name ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (statusFilter === 'arrived') {
          // Newly arrived (uncalled) first, then newest
          const aCalled = a.called_in_at ? 1 : 0;
          const bCalled = b.called_in_at ? 1 : 0;
          if (aCalled !== bCalled) return aCalled - bCalled;
          return b.lab_number - a.lab_number;
        }
        return b.lab_number - a.lab_number;
      });
  }, [scopedOrders, statusFilter, effectiveClinicFilter, searchQuery]);

  const inspectingOrder = useMemo(
    () =>
      inspectingOrderId
        ? todaysOrders.find((o) => o.id === inspectingOrderId) ?? null
        : null,
    [inspectingOrderId, todaysOrders]
  );

  const inspectingTests = useMemo(
    () => (inspectingOrder ? testsByOrderId.get(inspectingOrder.id) ?? [] : []),
    [inspectingOrder, testsByOrderId]
  );

  const handleCallPatientIn = async (orderId: string) => {
    if (!canActOnInbox) return;
    setBusyOrderId(orderId);
    try {
      await markOrderCalledIn(orderId);
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleMarkSeen = async (orderId: string) => {
    if (!canActOnInbox) return;
    setBusyOrderId(orderId);
    try {
      await updateOrderStatus(orderId, 'DELIVERED');
      if (inspectingOrderId === orderId) {
        setInspectingOrderId(null);
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const handleCopyClinicalResult = async (order: Order, ots: OrderTest[]) => {
    const text = buildPlainTextReport(
      order,
      ots,
      catalogById,
      lang,
      labDisplayName || t.defaultLabHeader
    );
    const ok = await copyTextOfflineSafe(text);
    if (ok) {
      setCopiedId(order.id);
      window.setTimeout(() => setCopiedId((prev) => (prev === order.id ? null : prev)), 2000);
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-3 pb-24 pt-3 sm:px-4">
      {/* Header Banner: Privacy-Safe Clinic Desk -> Doctor Clinical View */}
      <div className="mb-3 rounded-2xl border border-teal-200 bg-gradient-to-br from-teal-50 via-white to-emerald-50/40 p-3.5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white shadow-sm">
              <Stethoscope className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {t.doctorInboxTitle}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">{t.doctorInboxDesc}</p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-bold text-teal-800">
            <EyeOff className="h-3.5 w-3.5 text-teal-700" />
            <span>{t.clinicDeskPrivacyBadge}</span>
          </span>
        </div>
      </div>

      {/* Clinic / Ward Filter Chips (hidden when doctor account is locked to one clinic) */}
      {doctorClinicScope ? (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-extrabold text-indigo-900">
          <Building2 className="h-4 w-4 text-indigo-700" />
          <span>
            {t.clinicLockedLabel}: {getClinicLabel(doctorClinicScope, clinics, lang)}
          </span>
        </div>
      ) : (
        <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSelectedClinicId('all')}
            className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition active:scale-95 ${
              effectiveClinicFilter === 'all'
                ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>{t.allClinicsLabel}</span>
            <span className="rounded-full bg-white/20 px-1.5 py-0.5 text-[10px]">
              {totalArrived}
            </span>
          </button>

          {clinics.map((clinic) => {
            const active = effectiveClinicFilter === clinic.id;
            const arrivedCount = arrivedCountsByClinic.get(clinic.id) ?? 0;
            return (
              <button
                key={clinic.id}
                type="button"
                onClick={() => setSelectedClinicId(clinic.id)}
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition active:scale-95 ${
                  active
                    ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <span>{lang === 'ar' ? clinic.name_ar : clinic.name_en}</span>
                {arrivedCount > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-emerald-100 text-emerald-800'
                    }`}
                  >
                    {arrivedCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {/* Status Sub-Tabs + Search */}
      <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-200/80 p-1 sm:col-span-7">
          <button
            type="button"
            onClick={() => setStatusFilter('arrived')}
            className={`flex h-9 items-center justify-center gap-1 rounded-xl text-xs font-bold transition ${
              statusFilter === 'arrived'
                ? 'bg-white text-emerald-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>{t.doctorTabArrived}</span>
            <span className="rounded-full bg-emerald-100 px-1.5 text-[10px] font-extrabold text-emerald-800">
              {totalArrived}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('in_lab')}
            className={`flex h-9 items-center justify-center gap-1 rounded-xl text-xs font-bold transition ${
              statusFilter === 'in_lab'
                ? 'bg-white text-amber-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>{t.doctorTabInLab}</span>
            <span className="rounded-full bg-amber-100 px-1.5 text-[10px] font-extrabold text-amber-800">
              {totalInLab}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setStatusFilter('seen')}
            className={`flex h-9 items-center justify-center gap-1 rounded-xl text-xs font-bold transition ${
              statusFilter === 'seen'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <span>{t.doctorTabSeen}</span>
            <span className="rounded-full bg-slate-200 px-1.5 text-[10px] font-extrabold text-slate-700">
              {totalSeen}
            </span>
          </button>
        </div>

        <div className="relative sm:col-span-5">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.doctorSearchPlaceholder}
            className="h-11 w-full rounded-2xl border border-slate-200 bg-white pe-3 ps-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
          />
        </div>
      </div>

      {/* Clinic Desk Queue Cards (Clinical Results Hidden Until Doctor Opens) */}
      {filteredOrders.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-12 text-center">
          <Stethoscope className="mx-auto mb-2 h-8 w-8 text-slate-300" />
          <p className="text-sm font-bold text-slate-600">{t.doctorInboxEmpty}</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {filteredOrders.map((order) => {
            const ots = testsByOrderId.get(order.id) ?? [];
            const doneCount = ots.filter((x) => x.status === 'DONE').length;
            const clinicLabel = getClinicLabel(order.clinic_id, clinics, lang);
            const isArrived = order.status === 'COMPLETE' || order.status === 'READY';
            const isCalledIn = Boolean(order.called_in_at);

            return (
              <article
                key={order.id}
                className={`rounded-2xl border bg-white p-3.5 shadow-sm transition ${
                  isArrived && !isCalledIn
                    ? 'border-emerald-300 ring-1 ring-emerald-100'
                    : isCalledIn && isArrived
                      ? 'border-amber-300 bg-amber-50/20'
                      : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="inline-flex min-w-[60px] shrink-0 items-center justify-center rounded-xl bg-teal-50 px-2.5 py-2 font-mono text-base font-black text-teal-800 ring-1 ring-teal-200">
                      {formatLabNumber(order.lab_number)}
                    </span>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="truncate text-base font-extrabold text-slate-900">
                          {order.patient_name}
                        </h3>
                        {(order.age || order.sex) && (
                          <span className="text-xs font-semibold text-slate-500">
                            ({[order.age, order.sex].filter(Boolean).join('/')})
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 font-bold text-slate-700">
                          <Building2 className="h-3 w-3 text-teal-700" />
                          <span>{clinicLabel}</span>
                        </span>

                        {order.doctor_name && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 font-bold text-indigo-800">
                            <Stethoscope className="h-3 w-3" />
                            <span>{order.doctor_name}</span>
                          </span>
                        )}

                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                          <Clock className="h-3 w-3" />
                          <span>{formatShortTime(order.created_at)}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Status Pill (No sensitive test values shown here) */}
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {order.status === 'DELIVERED' ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-extrabold text-slate-700">
                        <CheckCheck className="h-3.5 w-3.5 text-emerald-600" />
                        <span>{t.doctorStatusSeen}</span>
                      </span>
                    ) : isArrived ? (
                      isCalledIn ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-extrabold text-amber-900">
                          <BellRing className="h-3.5 w-3.5" />
                          <span>
                            {t.doctorStatusCalledIn}{' '}
                            {order.called_in_at ? formatShortTime(order.called_in_at) : ''}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-extrabold text-emerald-900">
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>{t.doctorStatusArrived}</span>
                        </span>
                      )
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-600">
                        <Clock className="h-3.5 w-3.5 text-amber-600" />
                        <span>
                          {t.doctorStatusInLab} ({doneCount}/{ots.length})
                        </span>
                      </span>
                    )}

                    <span className="text-[11px] font-semibold text-slate-400">
                      {ots.length} {t.testsShort}
                    </span>
                  </div>
                </div>

                {/* Action Row for Clinic Desk & Doctor */}
                {order.status !== 'COLLECTED' && (
                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5">
                    {isArrived && canActOnInbox && !isCalledIn && (
                      <button
                        type="button"
                        disabled={busyOrderId === order.id}
                        onClick={() => handleCallPatientIn(order.id)}
                        className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-500 bg-amber-50 px-3 text-xs font-extrabold text-amber-900 transition hover:bg-amber-100 active:scale-[0.98] disabled:opacity-50"
                      >
                        <BellRing className="h-4 w-4 shrink-0" />
                        <span>{t.callPatientInBtn}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setInspectingOrderId(order.id)}
                      className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-3 text-xs font-extrabold text-white shadow-sm transition hover:bg-teal-800 active:scale-[0.98]"
                    >
                      <Eye className="h-4 w-4 shrink-0" />
                      <span>{t.viewClinicalResultsBtn}</span>
                    </button>

                    {isArrived && canActOnInbox && (
                      <button
                        type="button"
                        disabled={busyOrderId === order.id}
                        onClick={() => handleMarkSeen(order.id)}
                        className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-extrabold text-white transition hover:bg-slate-800 active:scale-[0.98] disabled:opacity-50"
                      >
                        <CheckCheck className="h-4 w-4 shrink-0" />
                        <span>{t.markSeenBtn}</span>
                      </button>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Doctor Clinical Result Inspection Modal */}
      {inspectingOrder && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/70 p-0 backdrop-blur-sm sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-teal-800 px-4 py-3.5 text-white">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-lg bg-white/15 px-2 py-0.5 font-mono text-sm font-black">
                    {formatLabNumber(inspectingOrder.lab_number)}
                  </span>
                  <h3 className="truncate text-base font-extrabold">
                    {inspectingOrder.patient_name}
                  </h3>
                  {(inspectingOrder.age || inspectingOrder.sex) && (
                    <span className="text-xs text-teal-100">
                      {[inspectingOrder.age, inspectingOrder.sex].filter(Boolean).join('/')}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-teal-100">
                  {getClinicLabel(inspectingOrder.clinic_id, clinics, lang)}
                  {inspectingOrder.doctor_name ? ` • ${inspectingOrder.doctor_name}` : ''}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setInspectingOrderId(null)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-white hover:bg-white/20"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Clinical Results Body */}
            <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
              {inspectingTests.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-500">
                  {t.noTestsFound}
                </p>
              ) : (
                inspectingTests.map((ot) => {
                  const cat = catalogById.get(ot.test_id);
                  if (!cat) return null;
                  const sec = SECTION_MAP[cat.section];
                  const parsedPanel =
                    cat.result_type === 'panel'
                      ? parsePanelResult(ot.result_value)
                      : null;
                  const isHa360 =
                    cat.result_type === 'panel' &&
                    cat.panel_mode !== 'qualitative' &&
                    isCbcHa360Panel(cat.id, cat.sub_fields);
                  const refText =
                    cat.result_type === 'numeric'
                      ? formatReferenceRange(cat, inspectingOrder.sex)
                      : '';

                  return (
                    <div
                      key={ot.id}
                      className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className={`h-2.5 w-2.5 rounded-full ${sec.dotClass}`} />
                          <span className="text-sm font-extrabold text-slate-900">
                            {lang === 'ar' ? cat.name_ar : cat.name_en}
                          </span>
                        </div>
                        <ResultFlagBadge flag={ot.flag} />
                      </div>

                      {parsedPanel ? (
                        <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                          {Object.entries(parsedPanel).map(([k, v]) => {
                            const subFlag =
                              cat.panel_mode === 'qualitative'
                                ? evaluateQualitativeFlag(v, cat)
                                : isHa360
                                  ? evaluateHa360FieldFlag(k, v, inspectingOrder.sex)
                                  : '';
                            return (
                              <div
                                key={k}
                                className={`rounded-xl border px-2.5 py-1.5 text-xs ${
                                  subFlag === 'REACTIVE' || subFlag === 'HIGH'
                                    ? 'border-rose-300 bg-rose-100 text-rose-900'
                                    : subFlag === 'LOW'
                                      ? 'border-sky-300 bg-sky-100 text-sky-900'
                                      : subFlag === 'INVALID'
                                        ? 'border-amber-300 bg-amber-100 text-amber-950'
                                        : 'border-slate-200 bg-white text-slate-800'
                                }`}
                              >
                                <div className="text-[10px] font-semibold text-slate-500">
                                  {k}
                                </div>
                                <div className="font-extrabold">
                                  {v}{' '}
                                  {subFlag === 'HIGH'
                                    ? '↑'
                                    : subFlag === 'LOW'
                                      ? '↓'
                                      : ''}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                          <span className="text-lg font-black text-slate-900">
                            {ot.result_value || '-'}
                            {cat.unit ? ` ${cat.unit}` : ''}
                          </span>
                          {refText && (
                            <span className="text-xs text-slate-500">
                              ({t.refRangeLabel}: {refText})
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer Actions */}
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-slate-50 px-4 py-3">
              <button
                type="button"
                onClick={() => handleCopyClinicalResult(inspectingOrder, inspectingTests)}
                className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-extrabold text-slate-700 hover:bg-slate-100"
              >
                <Copy className="h-4 w-4" />
                <span>
                  {copiedId === inspectingOrder.id ? t.copiedTextBtn : t.copyTextBtn}
                </span>
              </button>

              {onOpenPrintCard && (
                <button
                  type="button"
                  onClick={() => {
                    const id = inspectingOrder.id;
                    setInspectingOrderId(null);
                    onOpenPrintCard(id);
                  }}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-teal-600 bg-teal-50 px-3 text-xs font-extrabold text-teal-800 hover:bg-teal-100"
                >
                  <Printer className="h-4 w-4" />
                  <span>{t.copyPrintBtn}</span>
                </button>
              )}

              {inspectingOrder.status !== 'DELIVERED' && canActOnInbox && (
                <button
                  type="button"
                  disabled={busyOrderId === inspectingOrder.id}
                  onClick={() => handleMarkSeen(inspectingOrder.id)}
                  className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <FileText className="h-4 w-4" />
                  <span>{t.markSeenBtn}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
