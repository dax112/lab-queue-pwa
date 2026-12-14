import { useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  Copy,
  FileText,
  Monitor,
  Printer,
  Receipt,
  X
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { updateOrderStatus } from '../repositories/orderRepository';
import type { Order, OrderTest, SectionId, TestCatalogItem } from '../types/lab';
import {
  buildPlainTextReport,
  copyTextOfflineSafe
} from '../utils/exportAndPrint';
import { formatLabNumber, formatShortTime } from '../utils/format';
import {
  evaluateQualitativeFlag,
  formatReferenceRange,
  parsePanelResult
} from '../utils/results';
import { SECTION_MAP } from '../utils/sections';
import { ResultFlagBadge } from './ResultFlagBadge';

type PrintLayoutMode = 'a4' | 'thermal58';

interface PrintCardModalProps {
  order: Order;
  orderTests: OrderTest[];
  catalogById: Map<string, TestCatalogItem>;
  labDisplayName: string;
  onClose: () => void;
}

export function PrintCardModal({
  order,
  orderTests,
  catalogById,
  labDisplayName,
  onClose
}: PrintCardModalProps) {
  const { lang, t } = useLanguage();
  const [layoutMode, setLayoutMode] = useState<PrintLayoutMode>('a4');
  const [copied, setCopied] = useState(false);
  const [busyStatus, setBusyStatus] = useState(false);

  const groupedBySection = useMemo(() => {
    const groups = new Map<SectionId, OrderTest[]>();
    const sorted = [...orderTests].sort((a, b) => a.section.localeCompare(b.section));
    for (const ot of sorted) {
      const arr = groups.get(ot.section);
      if (arr) arr.push(ot);
      else groups.set(ot.section, [ot]);
    }
    return Array.from(groups.entries());
  }, [orderTests]);

  const completedTechs = useMemo(() => {
    const set = new Set<string>();
    for (const ot of orderTests) {
      if (ot.completed_by) set.add(ot.completed_by);
    }
    return Array.from(set).join(', ');
  }, [orderTests]);

  const headerTitle = labDisplayName.trim() || t.defaultLabHeader;

  const handleCopyText = async () => {
    const text = buildPlainTextReport(
      order,
      orderTests,
      catalogById,
      lang,
      headerTitle
    );
    const ok = await copyTextOfflineSafe(text);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const handleStatusChange = async (nextStatus: 'READY' | 'DELIVERED') => {
    setBusyStatus(true);
    try {
      await updateOrderStatus(order.id, nextStatus);
      if (nextStatus === 'DELIVERED') {
        onClose();
      }
    } finally {
      setBusyStatus(false);
    }
  };

  return (
    <div
      className="print-overlay-root fixed inset-0 z-50 flex flex-col bg-slate-900/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      {/* Top Action Toolbar (hidden when printing) */}
      <div className="no-print border-b border-slate-700 bg-slate-900 px-3 py-2.5 text-white sm:px-4">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-lg bg-teal-600 px-2.5 py-1 font-mono text-sm font-black">
              {formatLabNumber(order.lab_number)}
            </span>
            <h2 className="text-sm font-extrabold">{t.printCardTitle}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* A4 vs 58mm Thermal Switcher */}
            <div className="flex rounded-xl bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setLayoutMode('a4')}
                className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-bold transition ${
                  layoutMode === 'a4'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>{t.layoutA4Label}</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('thermal58')}
                className={`inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-bold transition ${
                  layoutMode === 'thermal58'
                    ? 'bg-white text-slate-900'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Receipt className="h-3.5 w-3.5" />
                <span>{t.layoutThermalLabel}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={handleCopyText}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-extrabold transition active:scale-95 ${
                copied
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-white hover:bg-slate-700'
              }`}
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              <span>{copied ? t.copiedTextBtn : t.copyTextBtn}</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-xs font-extrabold text-white transition active:scale-95 hover:bg-teal-500"
            >
              <Printer className="h-4 w-4" />
              <span>{t.printNowBtn}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Preview Area */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-6">
        <div
          data-print-mode={layoutMode}
          className={`print-sheet mx-auto rounded-2xl border border-slate-200 bg-white text-slate-950 shadow-2xl ${
            layoutMode === 'thermal58'
              ? 'max-w-[270px] p-3 text-xs'
              : 'max-w-2xl p-5 sm:p-7'
          }`}
        >
          {/* Clinical Header */}
          <div className="border-b-2 border-slate-900 pb-2.5 text-center">
            <h1
              className={`font-black tracking-tight text-slate-950 ${
                layoutMode === 'thermal58' ? 'text-sm' : 'text-lg'
              }`}
            >
              {headerTitle}
            </h1>
            <p className="mt-0.5 text-[11px] font-semibold text-slate-600">
              {t.reportDateLabel}: {order.work_date} • {formatShortTime(order.created_at)}
            </p>
          </div>

          {/* Patient & Lab Number Strip */}
          <div
            className={`mt-3 grid gap-2 border-b border-slate-300 pb-3 ${
              layoutMode === 'thermal58' ? 'grid-cols-1' : 'grid-cols-12 items-center'
            }`}
          >
            <div className={layoutMode === 'thermal58' ? '' : 'col-span-8'}>
              <div className="text-[11px] font-semibold text-slate-500">
                {t.patientNameLabel}
              </div>
              <div
                className={`font-black text-slate-950 ${
                  layoutMode === 'thermal58' ? 'text-sm' : 'text-base'
                }`}
              >
                {order.patient_name}
              </div>
              <div className="mt-0.5 flex flex-wrap gap-2 text-[11px] text-slate-700">
                {order.age && (
                  <span>
                    {t.ageLabel}: <strong>{order.age}</strong>
                  </span>
                )}
                {order.sex && (
                  <span>
                    {t.sexLabel}: <strong>{order.sex}</strong>
                  </span>
                )}
                {order.receipt_no && (
                  <span>
                    {t.receiptNoLabel}: <strong>{order.receipt_no}</strong>
                  </span>
                )}
              </div>
            </div>

            <div
              className={
                layoutMode === 'thermal58'
                  ? 'flex items-center justify-between rounded-lg border border-slate-900 px-2.5 py-1'
                  : 'col-span-4 text-end'
              }
            >
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Lab #
              </span>
              <div
                className={`font-mono font-black text-slate-950 ${
                  layoutMode === 'thermal58' ? 'text-lg' : 'text-3xl'
                }`}
              >
                {formatLabNumber(order.lab_number)}
              </div>
            </div>
          </div>

          {/* Results Body */}
          <div className="mt-3 space-y-3">
            {groupedBySection.map(([secId, tests]) => {
              const sec = SECTION_MAP[secId];
              return (
                <section key={secId}>
                  <div className="mb-1.5 border-b border-slate-300 pb-0.5 text-[11px] font-black uppercase tracking-wider text-slate-800">
                    {lang === 'ar' ? sec.name_ar : sec.name_en}
                  </div>

                  {layoutMode === 'a4' ? (
                    <table className="w-full border-collapse text-start text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-[10px] font-bold uppercase text-slate-500">
                          <th className="py-1 pe-2 text-start">{t.colTest}</th>
                          <th className="py-1 pe-2 text-start">{t.colResult}</th>
                          <th className="py-1 pe-2 text-start">{t.colRefRange}</th>
                          <th className="py-1 text-end">{t.colFlag}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {tests.map((ot) => {
                          const cat = catalogById.get(ot.test_id);
                          if (!cat) return null;
                          const isPanel = cat.result_type === 'panel';
                          const parsedPanel = isPanel
                            ? parsePanelResult(ot.result_value)
                            : null;
                          const refStr =
                            cat.result_type === 'numeric'
                              ? formatReferenceRange(cat, order.sex)
                              : '—';

                          if (isPanel && parsedPanel) {
                            const entries = Object.entries(parsedPanel);
                            return (
                              <tr key={ot.id} className="align-top">
                                <td className="py-1.5 pe-2 font-bold text-slate-900">
                                  {lang === 'ar' ? cat.name_ar : cat.name_en}
                                </td>
                                <td className="py-1.5 pe-2" colSpan={2}>
                                  <div className="grid grid-cols-2 gap-x-3 gap-y-0.5">
                                    {entries.map(([k, v]) => {
                                      const subFlag =
                                        cat.panel_mode === 'qualitative'
                                          ? evaluateQualitativeFlag(v, cat)
                                          : '';
                                      return (
                                        <div
                                          key={k}
                                          className="flex items-baseline justify-between gap-1 text-[11px]"
                                        >
                                          <span className="text-slate-600">{k}:</span>
                                          <span
                                            className={`font-bold ${
                                              subFlag === 'REACTIVE'
                                                ? 'text-rose-700 underline'
                                                : 'text-slate-950'
                                            }`}
                                          >
                                            {v}
                                          </span>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </td>
                                <td className="py-1.5 text-end">
                                  <ResultFlagBadge flag={ot.flag} compact />
                                </td>
                              </tr>
                            );
                          }

                          return (
                            <tr key={ot.id} className="align-top">
                              <td className="py-1.5 pe-2 font-bold text-slate-900">
                                {lang === 'ar' ? cat.name_ar : cat.name_en}
                              </td>
                              <td className="py-1.5 pe-2 font-extrabold text-slate-950">
                                {ot.result_value || '—'}
                                {cat.unit ? ` ${cat.unit}` : ''}
                              </td>
                              <td className="py-1.5 pe-2 text-[11px] text-slate-600">
                                {refStr}
                              </td>
                              <td className="py-1.5 text-end">
                                <ResultFlagBadge flag={ot.flag} compact />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    /* 58mm Thermal Narrow Receipt Stack */
                    <div className="space-y-2">
                      {tests.map((ot) => {
                        const cat = catalogById.get(ot.test_id);
                        if (!cat) return null;
                        const isPanel = cat.result_type === 'panel';
                        const parsedPanel = isPanel
                          ? parsePanelResult(ot.result_value)
                          : null;
                        const refStr =
                          cat.result_type === 'numeric'
                            ? formatReferenceRange(cat, order.sex)
                            : '';

                        return (
                          <div
                            key={ot.id}
                            className="border-b border-dashed border-slate-300 pb-1.5 last:border-b-0"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-slate-950">
                                {lang === 'ar' ? cat.name_ar : cat.name_en}
                              </span>
                              {ot.flag && ot.flag !== 'NORMAL' && (
                                <span className="font-mono text-[10px] font-black">
                                  [{ot.flag}]
                                </span>
                              )}
                            </div>

                            {isPanel && parsedPanel ? (
                              <div className="mt-0.5 space-y-0.5 ps-1.5">
                                {Object.entries(parsedPanel).map(([k, v]) => (
                                  <div
                                    key={k}
                                    className="flex justify-between gap-1 text-[11px]"
                                  >
                                    <span>{k}</span>
                                    <span className="font-bold">{v}</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <div className="mt-0.5 flex items-baseline justify-between gap-1">
                                <span className="font-extrabold">
                                  {ot.result_value || '—'}
                                  {cat.unit ? ` ${cat.unit}` : ''}
                                </span>
                                {refStr && (
                                  <span className="text-[10px] text-slate-600">
                                    ({refStr})
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>

          {/* Footer Sign-off */}
          <div className="mt-4 flex items-center justify-between border-t border-slate-300 pt-2 text-[10px] text-slate-600">
            <span>
              {completedTechs ? `${t.verifiedByLabel}: ${completedTechs}` : 'LabFlow'}
            </span>
            <span>{formatLabNumber(order.lab_number)}</span>
          </div>
        </div>
      </div>

      {/* Bottom Quick Hand-Off Dock (hidden when printing) */}
      {order.status !== 'DELIVERED' && (
        <div className="no-print border-t border-slate-700 bg-slate-900 px-3 py-2.5 sm:px-4">
          <div className="mx-auto flex max-w-2xl items-center gap-2">
            {order.status !== 'READY' && (
              <button
                type="button"
                disabled={busyStatus}
                onClick={() => handleStatusChange('READY')}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-emerald-500 bg-emerald-600/20 px-4 text-xs font-extrabold text-emerald-300 transition active:scale-[0.98] hover:bg-emerald-600/30 disabled:opacity-50 sm:text-sm"
              >
                <Monitor className="h-4 w-4" />
                <span>{t.putOnReadyBoardBtn}</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyStatus}
              onClick={() => handleStatusChange('DELIVERED')}
              className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white transition active:scale-[0.98] hover:bg-emerald-500 disabled:opacity-50 sm:text-sm"
            >
              <CheckCheck className="h-4 w-4" />
              <span>{t.markDeliveredBtn}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
