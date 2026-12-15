import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarDays,
  Clock,
  Copy,
  Download,
  Printer,
  RefreshCw,
  Send
} from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/schema';
import { useLanguage } from '../i18n/LanguageContext';
import { syncManager, type SyncSnapshot } from '../sync/syncAdapter';
import type {
  ShiftDefinition,
  ShiftId,
  TestCatalogItem
} from '../types/lab';
import { copyTextOfflineSafe, downloadCsvFile } from '../utils/exportAndPrint';
import { formatSdg } from '../utils/format';
import {
  buildManagerActivityReport,
  buildManagerReportCsv,
  buildManagerWhatsAppSummary
} from '../utils/managerReport';
import { SECTION_MAP } from '../utils/sections';
import {
  formatShiftRange,
  getDatesBetween,
  getShiftLabel,
  sanitizePhoneForWhatsApp,
  shiftDateString
} from '../utils/shiftsAndClinics';

interface ManagerReportScreenProps {
  workDate: string;
  catalog: TestCatalogItem[];
  shifts: ShiftDefinition[];
  labDisplayName: string;
  managerPhone: string;
  syncSnapshot: SyncSnapshot;
}

export function ManagerReportScreen({
  workDate,
  catalog,
  shifts,
  labDisplayName,
  managerPhone,
  syncSnapshot
}: ManagerReportScreenProps) {
  const { lang, t } = useLanguage();
  const [fromDate, setFromDate] = useState(workDate);
  const [toDate, setToDate] = useState(workDate);
  const [shiftFilter, setShiftFilter] = useState<ShiftId | 'all'>('all');
  const [syncingRange, setSyncingRange] = useState(false);
  const [copied, setCopied] = useState(false);

  const dateList = useMemo(
    () => getDatesBetween(fromDate, toDate),
    [fromDate, toDate]
  );

  // Pull selected range from Firebase automatically when cloud sync is authenticated & online
  useEffect(() => {
    if (
      syncSnapshot.mode !== 'firebase' ||
      !syncSnapshot.authUser ||
      dateList.length === 0
    ) {
      return;
    }
    let active = true;
    setSyncingRange(true);
    void syncManager
      .pullDateRange(dateList)
      .catch(() => undefined)
      .finally(() => {
        if (active) setSyncingRange(false);
      });
    return () => {
      active = false;
    };
  }, [fromDate, toDate, syncSnapshot.mode, syncSnapshot.authUser?.uid]);

  const rangeOrders = useLiveQuery(
    async () => {
      if (dateList.length === 0) return [];
      return db.orders.where('work_date').anyOf(dateList).toArray();
    },
    [fromDate, toDate],
    []
  );

  const rangeOrderIdsKey = useMemo(
    () => rangeOrders.map((o) => o.id).join(','),
    [rangeOrders]
  );

  const rangeOrderTests = useLiveQuery(
    async () => {
      if (rangeOrders.length === 0) return [];
      const ids = rangeOrders.map((o) => o.id);
      return db.order_tests.where('order_id').anyOf(ids).toArray();
    },
    [rangeOrderIdsKey],
    []
  );

  const catalogById = useMemo(() => {
    const map = new Map<string, TestCatalogItem>();
    for (const item of catalog) {
      map.set(item.id, item);
    }
    return map;
  }, [catalog]);

  const report = useMemo(
    () =>
      buildManagerActivityReport({
        fromDate,
        toDate,
        shiftFilter,
        orders: rangeOrders,
        orderTests: rangeOrderTests,
        catalogById,
        shifts
      }),
    [fromDate, toDate, shiftFilter, rangeOrders, rangeOrderTests, catalogById, shifts]
  );

  const labTitle = labDisplayName.trim() || t.defaultLabHeader;

  const handleSyncRangeNow = async () => {
    if (syncSnapshot.mode !== 'firebase' || !syncSnapshot.authUser) return;
    setSyncingRange(true);
    try {
      await syncManager.pullDateRange(dateList);
    } finally {
      setSyncingRange(false);
    }
  };

  const handleSendWhatsApp = () => {
    const text = buildManagerWhatsAppSummary(report, shifts, lang, labTitle);
    const digits = sanitizePhoneForWhatsApp(managerPhone);
    const base = digits ? `https://wa.me/${digits}` : 'https://wa.me/';
    const url = `${base}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCopySummary = async () => {
    const text = buildManagerWhatsAppSummary(report, shifts, lang, labTitle);
    const ok = await copyTextOfflineSafe(text);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleExportCsv = () => {
    const csv = buildManagerReportCsv(report, shifts);
    downloadCsvFile(`LabFlow-Manager-${fromDate}-to-${toDate}.csv`, csv);
  };

  const handlePrintReport = () => {
    window.print();
  };

  const setPreset = (daysBack: number, singleDayOffset?: number) => {
    if (singleDayOffset !== undefined) {
      const target = shiftDateString(workDate, singleDayOffset);
      setFromDate(target);
      setToDate(target);
      return;
    }
    setFromDate(shiftDateString(workDate, -daysBack));
    setToDate(workDate);
  };

  return (
    <div className="mx-auto max-w-4xl px-3 pb-24 pt-3 sm:px-4">
      {/* Printable Report Header */}
      <div className="mb-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white shadow-sm">
              <BarChart3 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                {t.managerReportTitle}
              </h2>
              <p className="text-xs text-slate-500">
                {labTitle} •{' '}
                {fromDate === toDate ? fromDate : `${fromDate} → ${toDate}`}
              </p>
            </div>
          </div>

          {/* Action Buttons (Hidden when printing) */}
          <div className="no-print flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={handleSendWhatsApp}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-700 active:scale-95"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{t.sendToManagerBtn}</span>
            </button>

            <button
              type="button"
              onClick={handleCopySummary}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>{copied ? t.copiedTextBtn : t.copyTextBtn}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>

            <button
              type="button"
              onClick={handlePrintReport}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-teal-600 bg-teal-50 px-3 text-xs font-extrabold text-teal-800 hover:bg-teal-100"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>{t.printNowBtn}</span>
            </button>
          </div>
        </div>

        {/* Date Range + Shift Filters (Hidden when printing) */}
        <div className="no-print mt-3.5 space-y-2.5 border-t border-slate-100 pt-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPreset(0, 0)}
              className={`h-8 rounded-lg border px-2.5 text-xs font-bold ${
                fromDate === workDate && toDate === workDate
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {t.presetToday}
            </button>
            <button
              type="button"
              onClick={() => setPreset(0, -1)}
              className={`h-8 rounded-lg border px-2.5 text-xs font-bold ${
                fromDate === shiftDateString(workDate, -1) && toDate === fromDate
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {t.presetYesterday}
            </button>
            <button
              type="button"
              onClick={() => setPreset(6)}
              className={`h-8 rounded-lg border px-2.5 text-xs font-bold ${
                fromDate === shiftDateString(workDate, -6) && toDate === workDate
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {t.presetLast7Days}
            </button>
            <button
              type="button"
              onClick={() => setPreset(29)}
              className={`h-8 rounded-lg border px-2.5 text-xs font-bold ${
                fromDate === shiftDateString(workDate, -29) && toDate === workDate
                  ? 'border-teal-700 bg-teal-700 text-white'
                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {t.presetLast30Days}
            </button>

            <div className="ms-auto flex flex-wrap items-center gap-1.5">
              <CalendarDays className="h-4 w-4 text-slate-400" />
              <input
                type="date"
                value={fromDate}
                max={toDate}
                onChange={(e) => e.target.value && setFromDate(e.target.value)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800"
              />
              <span className="text-xs text-slate-400">→</span>
              <input
                type="date"
                value={toDate}
                min={fromDate}
                max={workDate}
                onChange={(e) => e.target.value && setToDate(e.target.value)}
                className="h-8 rounded-lg border border-slate-300 bg-white px-2 text-xs font-semibold text-slate-800"
              />
              {syncSnapshot.mode === 'firebase' && syncSnapshot.authUser && (
                <button
                  type="button"
                  disabled={syncingRange}
                  onClick={handleSyncRangeNow}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncingRange ? 'animate-spin' : ''}`}
                  />
                </button>
              )}
            </div>
          </div>

          {/* 3-Shift Filter Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShiftFilter('all')}
              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold ${
                shiftFilter === 'all'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>{t.allShiftsLabel}</span>
            </button>

            {shifts.map((shift) => {
              const active = shiftFilter === shift.id;
              return (
                <button
                  key={shift.id}
                  type="button"
                  onClick={() => setShiftFilter(shift.id)}
                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-bold ${
                    active
                      ? 'border-teal-700 bg-teal-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span>{lang === 'ar' ? shift.name_ar : shift.name_en}</span>
                  <span
                    className={`text-[10px] ${
                      active ? 'text-teal-100' : 'text-slate-400'
                    }`}
                  >
                    ({formatShiftRange(shift)})
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            {t.metricTotalTests}
          </div>
          <div className="mt-1 text-2xl font-black tabular-nums text-teal-800">
            {report.totalTestsDone}
            <span className="ms-1 text-xs font-bold text-slate-400">
              / {report.totalTestsOrdered}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            {t.metricTotalOrders}
          </div>
          <div className="mt-1 text-2xl font-black tabular-nums text-slate-900">
            {report.totalOrders}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            {t.metricTotalRevenue}
          </div>
          <div className="mt-1 truncate text-xl font-black tabular-nums text-emerald-700">
            {formatSdg(report.totalRevenueSdg, lang)}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
            {t.metricPaidExempt}
          </div>
          <div className="mt-1 text-lg font-black tabular-nums text-slate-800">
            {report.paidOrders}{' '}
            <span className="text-xs font-bold text-rose-600">
              / {report.exemptOrders} {t.exemptBadge}
            </span>
          </div>
        </div>
      </div>

      {/* 3-Shift Breakdown Table */}
      <section className="mb-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-slate-50 px-4 py-2.5">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            {t.shiftBreakdownTitle}
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-100 bg-slate-50/50 text-[11px] font-bold text-slate-500">
              <tr>
                <th className="px-4 py-2 text-start">{t.colShift}</th>
                <th className="px-3 py-2 text-end">{t.metricTotalOrders}</th>
                <th className="px-3 py-2 text-end">{t.metricTotalTests}</th>
                <th className="px-3 py-2 text-end">{t.exemptBadge}</th>
                <th className="px-4 py-2 text-end">{t.metricTotalRevenue}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.byShift.map((row) => {
                const shiftDef = shifts.find((s) => s.id === row.shiftId);
                return (
                  <tr
                    key={row.shiftId}
                    className={
                      shiftFilter === row.shiftId ? 'bg-teal-50/50' : undefined
                    }
                  >
                    <td className="px-4 py-2.5 font-bold text-slate-900">
                      <div>{getShiftLabel(row.shiftId, shifts, lang)}</div>
                      {shiftDef && (
                        <div className="text-[10px] font-semibold text-slate-400">
                          {formatShiftRange(shiftDef)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-end font-bold tabular-nums text-slate-800">
                      {row.orders}
                    </td>
                    <td className="px-3 py-2.5 text-end font-extrabold tabular-nums text-teal-800">
                      {row.testsDone}
                      <span className="text-[10px] font-semibold text-slate-400">
                        /{row.testsTotal}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-end font-bold tabular-nums text-rose-700">
                      {row.exemptOrders}
                    </td>
                    <td className="px-4 py-2.5 text-end font-extrabold tabular-nums text-emerald-700">
                      {formatSdg(row.revenueSdg, lang)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Per-Test Volume Table (What Tests Were Done & Per-Shift Totals) */}
      <section className="mb-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-slate-50 px-4 py-2.5">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            {t.testsPerformedTitle} ({report.byTest.length})
          </h3>
        </div>
        {report.byTest.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs font-semibold text-slate-400">
            {t.managerNoDataInRange}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/50 text-[11px] font-bold text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-start">{t.colTest}</th>
                  <th className="px-2 py-2 text-end">{t.shiftMorningShort}</th>
                  <th className="px-2 py-2 text-end">{t.shiftEveningShort}</th>
                  <th className="px-2 py-2 text-end">{t.shiftNightShort}</th>
                  <th className="px-3 py-2 text-end">{t.colTotal}</th>
                  <th className="px-4 py-2 text-end">{t.metricTotalRevenue}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.byTest.map((row) => {
                  const sec = SECTION_MAP[row.section];
                  return (
                    <tr key={row.testId}>
                      <td className="px-4 py-2">
                        <div className="flex items-center gap-1.5">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${sec.dotClass}`} />
                          <span className="font-bold text-slate-900">
                            {lang === 'ar' ? row.nameAr : row.nameEn}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-2 text-end tabular-nums text-slate-600">
                        {row.morning}
                      </td>
                      <td className="px-2 py-2 text-end tabular-nums text-slate-600">
                        {row.evening}
                      </td>
                      <td className="px-2 py-2 text-end tabular-nums text-slate-600">
                        {row.night}
                      </td>
                      <td className="px-3 py-2 text-end font-extrabold tabular-nums text-teal-800">
                        {row.total}
                      </td>
                      <td className="px-4 py-2 text-end font-bold tabular-nums text-slate-700">
                        {formatSdg(row.revenueSdg, lang)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Day-by-Day Breakdown Table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-slate-50 px-4 py-2.5">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            {t.dailyActivityTitle} ({report.byDate.length})
          </h3>
        </div>
        {report.byDate.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs font-semibold text-slate-400">
            {t.managerNoDataInRange}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-100 bg-slate-50/50 text-[11px] font-bold text-slate-500">
                <tr>
                  <th className="px-4 py-2 text-start">{t.reportDateLabel}</th>
                  <th className="px-2 py-2 text-end">{t.metricTotalOrders}</th>
                  <th className="px-2 py-2 text-end">{t.shiftMorningShort}</th>
                  <th className="px-2 py-2 text-end">{t.shiftEveningShort}</th>
                  <th className="px-2 py-2 text-end">{t.shiftNightShort}</th>
                  <th className="px-3 py-2 text-end">{t.metricTotalTests}</th>
                  <th className="px-4 py-2 text-end">{t.metricTotalRevenue}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {report.byDate.map((day) => (
                  <tr key={day.workDate}>
                    <td className="px-4 py-2 font-mono font-bold text-slate-900">
                      {day.workDate}
                    </td>
                    <td className="px-2 py-2 text-end tabular-nums text-slate-700">
                      {day.orders}
                    </td>
                    <td className="px-2 py-2 text-end tabular-nums text-slate-600">
                      {day.morningTests}
                    </td>
                    <td className="px-2 py-2 text-end tabular-nums text-slate-600">
                      {day.eveningTests}
                    </td>
                    <td className="px-2 py-2 text-end tabular-nums text-slate-600">
                      {day.nightTests}
                    </td>
                    <td className="px-3 py-2 text-end font-extrabold tabular-nums text-teal-800">
                      {day.testsDone}/{day.testsTotal}
                    </td>
                    <td className="px-4 py-2 text-end font-bold tabular-nums text-emerald-700">
                      {formatSdg(day.revenueSdg, lang)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
