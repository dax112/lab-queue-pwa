import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, FileUp, Pencil, Upload, Zap } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { saveOrderTestResult } from '../repositories/orderRepository';
import type {
  Order,
  OrderTest,
  ResultFlag,
  SaveOrderTestResultOutcome,
  TestCatalogItem
} from '../types/lab';
import {
  evaluateHa360FieldFlag,
  evaluateHa360PanelFlag,
  getHa360RangeText,
  isCbcHa360Panel,
  parseHa360ImportText
} from '../utils/ha360Parser';
import {
  evaluateNumericFlag,
  evaluateQualitativeFlag,
  evaluateQualitativePanelFlag,
  formatReferenceRange,
  getEffectiveReferenceRange,
  getFieldQuickPresets,
  getQualitativePanelNegativeOption,
  isNumericFieldPanel,
  parsePanelResult,
  serializePanelResult
} from '../utils/results';
import { SECTION_MAP } from '../utils/sections';
import { ResultFlagBadge } from './ResultFlagBadge';

interface ResultEntryCardProps {
  order: Order;
  orderTest: OrderTest;
  catalogItem: TestCatalogItem;
  techInitials: string;
  onResultSaved: (outcome: SaveOrderTestResultOutcome) => void;
}

export function ResultEntryCard({
  order,
  orderTest,
  catalogItem,
  techInitials,
  onResultSaved
}: ResultEntryCardProps) {
  const { lang, t } = useLanguage();
  const [isEditing, setIsEditing] = useState(orderTest.status === 'PENDING');
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Numeric state
  const [numericValue, setNumericValue] = useState(
    catalogItem.result_type === 'numeric' ? orderTest.result_value : ''
  );

  // Panel state (both qualitative & fields)
  const [panelValues, setPanelValues] = useState<Record<string, string>>(() =>
    catalogItem.result_type === 'panel' ? parsePanelResult(orderTest.result_value) : {}
  );
  const [showHa360Importer, setShowHa360Importer] = useState(false);
  const [ha360PasteText, setHa360PasteText] = useState('');
  const [ha360StatusMsg, setHa360StatusMsg] = useState<string | null>(null);
  const ha360FileRef = useRef<HTMLInputElement | null>(null);

  const isHa360Cbc = useMemo(
    () =>
      catalogItem.result_type === 'panel' &&
      catalogItem.panel_mode !== 'qualitative' &&
      isCbcHa360Panel(catalogItem.id, catalogItem.sub_fields),
    [catalogItem.id, catalogItem.result_type, catalogItem.panel_mode, catalogItem.sub_fields]
  );

  const liveHa360Flag = useMemo(
    () => (isHa360Cbc ? evaluateHa360PanelFlag(panelValues, order.sex) : ''),
    [isHa360Cbc, panelValues, order.sex]
  );

  // Keep local state in sync when orderTest changes externally or reopens
  useEffect(() => {
    if (catalogItem.result_type === 'numeric') {
      setNumericValue(orderTest.result_value);
    } else if (catalogItem.result_type === 'panel') {
      setPanelValues(parsePanelResult(orderTest.result_value));
    }
    if (orderTest.status === 'PENDING') {
      setIsEditing(true);
    }
  }, [orderTest.id, orderTest.result_value, orderTest.status, catalogItem.result_type]);

  const sectionMeta = SECTION_MAP[catalogItem.section];
  const testName = lang === 'ar' ? catalogItem.name_ar : catalogItem.name_en;
  const secondaryName = lang === 'ar' ? catalogItem.name_en : catalogItem.name_ar;

  const refRangeText = useMemo(
    () => formatReferenceRange(catalogItem, order.sex),
    [catalogItem, order.sex]
  );

  const effectiveRange = useMemo(
    () => getEffectiveReferenceRange(catalogItem, order.sex),
    [catalogItem, order.sex]
  );

  const liveNumericFlag = useMemo(
    () =>
      catalogItem.result_type === 'numeric'
        ? evaluateNumericFlag(numericValue, catalogItem, order.sex)
        : '',
    [catalogItem, numericValue, order.sex]
  );

  const liveQualPanelFlag = useMemo(
    () =>
      catalogItem.result_type === 'panel' && catalogItem.panel_mode === 'qualitative'
        ? evaluateQualitativePanelFlag(panelValues, catalogItem)
        : '',
    [catalogItem, panelValues]
  );

  const negativeShortcutOption = useMemo(
    () =>
      catalogItem.result_type === 'panel' && catalogItem.panel_mode === 'qualitative'
        ? getQualitativePanelNegativeOption(catalogItem)
        : null,
    [catalogItem]
  );

  const commitSave = async (value: string, flag: ResultFlag) => {
    setErrorMsg(null);
    setIsSaving(true);
    try {
      const outcome = await saveOrderTestResult({
        orderTestId: orderTest.id,
        resultValue: value,
        flag,
        completedBy: techInitials || null
      });
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(25);
      }
      setIsEditing(false);
      onResultSaved(outcome);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save result.');
    } finally {
      setIsSaving(false);
    }
  };

  // 1-tap Qualitative Save
  const handleSelectQualitative = async (option: string) => {
    const flag = evaluateQualitativeFlag(option, catalogItem);
    await commitSave(option, flag);
  };

  // Numeric Save
  const handleSaveNumeric = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = numericValue.trim();
    if (!trimmed) return;
    const flag = evaluateNumericFlag(trimmed, catalogItem, order.sex);
    await commitSave(trimmed, flag);
  };

  // 1-tap "All Non-Reactive / All Negative" Shortcut for Qualitative Panels
  const handleAllNegativePanel = async () => {
    if (!negativeShortcutOption) return;
    const fields = catalogItem.sub_fields ?? [];
    if (fields.length === 0) return;

    const filled: Record<string, string> = {};
    for (const f of fields) {
      filled[f] = negativeShortcutOption;
    }
    setPanelValues(filled);
    const flag = evaluateQualitativePanelFlag(filled, catalogItem);
    await commitSave(serializePanelResult(filled), flag);
  };

  // Manual Qualitative Panel Save
  const handleSaveQualPanel = async () => {
    const fields = catalogItem.sub_fields ?? [];
    const filledCount = fields.filter((f) => Boolean(panelValues[f]?.trim())).length;
    if (filledCount === 0) {
      setErrorMsg(t.panelFillAtLeastOne);
      return;
    }
    const flag = evaluateQualitativePanelFlag(panelValues, catalogItem);
    await commitSave(serializePanelResult(panelValues), flag);
  };

  // Numeric / Mixed Fields Panel Save
  const handleSaveFieldsPanel = async (e: React.FormEvent) => {
    e.preventDefault();
    const hasAnyValue = Object.values(panelValues).some((v) => v.trim().length > 0);
    if (!hasAnyValue) {
      setErrorMsg(t.panelFillAtLeastOne);
      return;
    }
    const panelFlag: ResultFlag = isHa360Cbc
      ? evaluateHa360PanelFlag(panelValues, order.sex)
      : '';
    await commitSave(serializePanelResult(panelValues), panelFlag);
  };

  const applyHa360Text = (raw: string) => {
    const targetFields = catalogItem.sub_fields ?? [];
    const parsed = parseHa360ImportText(raw, targetFields);
    if (parsed.matchedCount === 0) {
      setHa360StatusMsg(t.ha360NoMatchError);
      return;
    }
    setPanelValues((prev) => ({ ...prev, ...parsed.values }));
    setHa360StatusMsg(
      `${t.ha360MatchedPrefix} ${parsed.matchedCount}/${targetFields.length} (${parsed.format.toUpperCase()})`
    );
    setShowHa360Importer(false);
    setHa360PasteText('');
    setErrorMsg(null);
  };

  const handleHa360FileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      applyHa360Text(text);
    } catch {
      setHa360StatusMsg(t.ha360NoMatchError);
    } finally {
      if (ha360FileRef.current) {
        ha360FileRef.current.value = '';
      }
    }
  };

  const getOptionButtonStyle = (option: string, isSelected: boolean): string => {
    const optFlag = evaluateQualitativeFlag(option, catalogItem);
    if (isSelected) {
      if (optFlag === 'REACTIVE') {
        return 'border-rose-700 bg-rose-600 text-white shadow-sm';
      }
      if (optFlag === 'INVALID') {
        return 'border-amber-600 bg-amber-500 text-white shadow-sm';
      }
      if (optFlag === 'NORMAL') {
        return 'border-emerald-700 bg-emerald-600 text-white shadow-sm';
      }
      return 'border-teal-700 bg-teal-700 text-white shadow-sm';
    }

    if (optFlag === 'REACTIVE') {
      return 'border-rose-200 bg-rose-50/70 text-rose-900 hover:border-rose-400 hover:bg-rose-100';
    }
    if (optFlag === 'INVALID') {
      return 'border-amber-200 bg-amber-50/70 text-amber-900 hover:border-amber-400 hover:bg-amber-100';
    }
    if (optFlag === 'NORMAL') {
      return 'border-emerald-200 bg-emerald-50/70 text-emerald-900 hover:border-emerald-400 hover:bg-emerald-100';
    }
    return 'border-slate-200 bg-slate-50 text-slate-800 hover:border-teal-400 hover:bg-teal-50';
  };

  // Compact Completed Display (when DONE and not actively editing)
  if (orderTest.status === 'DONE' && !isEditing) {
    const parsedPanel =
      catalogItem.result_type === 'panel'
        ? parsePanelResult(orderTest.result_value)
        : null;

    return (
      <div className="rounded-xl border border-emerald-200/90 bg-emerald-50/40 px-3 py-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span className={`h-2 w-2 shrink-0 rounded-full ${sectionMeta.dotClass}`} />
              <span className="text-sm font-bold text-slate-900">{testName}</span>
              <ResultFlagBadge flag={orderTest.flag} compact />
            </div>

            {parsedPanel ? (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {Object.entries(parsedPanel).map(([subKey, subVal]) => {
                  const subFlag =
                    catalogItem.panel_mode === 'qualitative'
                      ? evaluateQualitativeFlag(subVal, catalogItem)
                      : isHa360Cbc
                        ? evaluateHa360FieldFlag(subKey, subVal, order.sex)
                        : '';
                  return (
                    <span
                      key={subKey}
                      className={`inline-flex items-center gap-1 rounded-lg border px-2 py-0.5 text-xs font-semibold ${
                        subFlag === 'REACTIVE' || subFlag === 'HIGH'
                          ? 'border-rose-300 bg-rose-100 text-rose-900'
                          : subFlag === 'LOW'
                            ? 'border-sky-300 bg-sky-100 text-sky-900'
                            : subFlag === 'INVALID'
                              ? 'border-amber-300 bg-amber-100 text-amber-950'
                              : 'border-slate-200 bg-white text-slate-800'
                      }`}
                    >
                      <span className="text-slate-500">{subKey}:</span>
                      <span className="font-bold">{subVal}</span>
                      {(subFlag === 'HIGH' || subFlag === 'LOW') && (
                        <span className="text-[10px] font-black">
                          {subFlag === 'HIGH' ? '↑' : '↓'}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            ) : (
              <div className="mt-1 flex flex-wrap items-baseline gap-2">
                <span className="text-base font-extrabold text-slate-900">
                  {orderTest.result_value}
                </span>
                {catalogItem.unit && (
                  <span className="text-xs font-semibold text-slate-500">
                    {catalogItem.unit}
                  </span>
                )}
                {catalogItem.result_type === 'numeric' && refRangeText && (
                  <span className="text-[11px] text-slate-500">
                    ({t.refRangeLabel}: {refRangeText})
                  </span>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-600 transition hover:bg-slate-50 active:scale-95"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>{t.editBtn}</span>
          </button>
        </div>
      </div>
    );
  }

  // Active Fast Entry Card
  const subFields = catalogItem.sub_fields ?? [];
  const options = catalogItem.options ?? ['Negative', 'Positive'];
  const numericPanel = isNumericFieldPanel(catalogItem);

  const qualPanelFilledCount = subFields.filter((f) =>
    Boolean(panelValues[f]?.trim())
  ).length;
  const isQualPanelReady =
    subFields.length > 0 && qualPanelFilledCount === subFields.length;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      {/* Header Row */}
      <div className="mb-2.5 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${sectionMeta.dotClass}`} />
            <h4 className="text-sm font-extrabold text-slate-900">{testName}</h4>
            <span className="text-xs text-slate-400">• {secondaryName}</span>
          </div>
          {catalogItem.result_type === 'numeric' && refRangeText && (
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
              <span className="font-semibold">
                {t.refRangeLabel}: {refRangeText}
              </span>
              {effectiveRange.isFemaleSpecific && (
                <span className="rounded-full bg-pink-100 px-2 py-0.5 text-[10px] font-bold text-pink-800">
                  {t.femaleRangeTag}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {catalogItem.result_type === 'numeric' && (
            <ResultFlagBadge flag={liveNumericFlag} />
          )}
          {catalogItem.result_type === 'panel' &&
            catalogItem.panel_mode === 'qualitative' && (
              <ResultFlagBadge flag={liveQualPanelFlag} />
            )}
          {isHa360Cbc && <ResultFlagBadge flag={liveHa360Flag} />}
          {orderTest.status === 'DONE' && (
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              className="rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-100"
            >
              {t.cancel}
            </button>
          )}
        </div>
      </div>

      {/* TYPE 1: Qualitative 1-Tap Option Buttons */}
      {catalogItem.result_type === 'qualitative' && (
        <div
          className={`grid gap-2 ${
            options.length === 8
              ? 'grid-cols-4'
              : options.length >= 4
                ? 'grid-cols-2'
                : options.length === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-2'
          }`}
        >
          {options.map((opt) => {
            const isSelected = orderTest.result_value === opt;
            return (
              <button
                key={opt}
                type="button"
                disabled={isSaving}
                onClick={() => handleSelectQualitative(opt)}
                className={`flex min-h-[46px] items-center justify-center rounded-xl border px-2.5 py-2 text-center text-xs font-extrabold leading-tight transition active:scale-95 disabled:opacity-50 sm:text-sm ${getOptionButtonStyle(
                  opt,
                  isSelected
                )}`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      )}

      {/* TYPE 2: Numeric Keypad Entry with Sex-Aware Auto-Flagging */}
      {catalogItem.result_type === 'numeric' && (
        <form onSubmit={handleSaveNumeric} className="flex items-stretch gap-2">
          <div className="relative flex-1">
            <input
              type="text"
              inputMode="decimal"
              value={numericValue}
              onChange={(e) => {
                setNumericValue(e.target.value);
                setErrorMsg(null);
              }}
              placeholder={t.enterNumericPlaceholder}
              dir="ltr"
              className="h-12 w-full rounded-xl border border-slate-300 bg-slate-50 pe-16 ps-3.5 text-lg font-extrabold text-slate-900 placeholder:text-sm placeholder:font-normal placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20"
            />
            {catalogItem.unit && (
              <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                {catalogItem.unit}
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={isSaving || !numericValue.trim()}
            className="inline-flex h-12 shrink-0 items-center gap-1.5 rounded-xl bg-teal-700 px-5 text-sm font-extrabold text-white shadow-sm transition active:scale-95 hover:bg-teal-800 disabled:opacity-40"
          >
            <Check className="h-4 w-4 stroke-[3]" />
            <span>{t.saveResultBtn}</span>
          </button>
        </form>
      )}

      {/* TYPE 3A: Qualitative Multi-Field Panel (Viral Screening, Dengue ICT) */}
      {catalogItem.result_type === 'panel' &&
        catalogItem.panel_mode === 'qualitative' && (
          <div className="space-y-2.5">
            {/* 1-Tap "All Non-Reactive / All Negative" Shortcut */}
            {negativeShortcutOption && (
              <button
                type="button"
                disabled={isSaving}
                onClick={handleAllNegativePanel}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-600 bg-emerald-600 px-4 text-sm font-extrabold text-white shadow-sm transition active:scale-[0.98] hover:bg-emerald-700 disabled:opacity-50"
              >
                <Zap className="h-4 w-4 fill-current" />
                <span>
                  {t.allShortcutPrefix} {negativeShortcutOption}
                </span>
              </button>
            )}

            {/* Per Sub-Field 1-Tap Rows */}
            <div className="space-y-2 rounded-xl bg-slate-50 p-2.5">
              {subFields.map((field) => {
                const selectedVal = panelValues[field] ?? '';
                return (
                  <div
                    key={field}
                    className="flex flex-col gap-1.5 border-b border-slate-200/80 pb-2 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <span className="text-xs font-extrabold text-slate-800 sm:min-w-[96px]">
                      {field}
                    </span>
                    <div className="grid flex-1 grid-cols-3 gap-1.5">
                      {options.map((opt) => {
                        const isSelected = selectedVal === opt;
                        return (
                          <button
                            key={opt}
                            type="button"
                            disabled={isSaving}
                            onClick={() => {
                              setErrorMsg(null);
                              setPanelValues((prev) => ({ ...prev, [field]: opt }));
                            }}
                            className={`flex min-h-[40px] items-center justify-center rounded-lg border px-2 py-1.5 text-center text-[11px] font-bold leading-tight transition active:scale-95 sm:text-xs ${getOptionButtonStyle(
                              opt,
                              isSelected
                            )}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500">
                {qualPanelFilledCount}/{subFields.length} • {t.panelProgressHint}
              </span>
              <button
                type="button"
                disabled={isSaving || !isQualPanelReady}
                onClick={handleSaveQualPanel}
                className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-xs font-extrabold text-white shadow-sm transition active:scale-95 hover:bg-teal-800 disabled:opacity-40 sm:text-sm"
              >
                <Check className="h-4 w-4 stroke-[3]" />
                <span>{t.savePanelBtn}</span>
              </button>
            </div>
          </div>
        )}

      {/* TYPE 3B: Numeric / Mixed Fields Panel (RFT, Electrolytes, LFT+E, CBC HA-360, Stool, Urine) */}
      {catalogItem.result_type === 'panel' && catalogItem.panel_mode !== 'qualitative' && (
        <form onSubmit={handleSaveFieldsPanel} className="space-y-3">
          {isHa360Cbc && (
            <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-extrabold text-indigo-950">
                    {t.ha360BannerTitle}
                  </p>
                  <p className="text-[11px] text-indigo-800/80">{t.ha360BannerHint}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    ref={ha360FileRef}
                    type="file"
                    accept=".hl7,.txt,.csv,.dat,text/plain,text/csv"
                    onChange={handleHa360FileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => ha360FileRef.current?.click()}
                    className="inline-flex h-8 items-center gap-1 rounded-lg bg-indigo-700 px-2.5 text-[11px] font-extrabold text-white transition hover:bg-indigo-800 active:scale-95"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    <span>{t.ha360UploadFileBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHa360Importer((prev) => !prev)}
                    className="inline-flex h-8 items-center gap-1 rounded-lg border border-indigo-300 bg-white px-2.5 text-[11px] font-bold text-indigo-900 transition hover:bg-indigo-100 active:scale-95"
                  >
                    <FileUp className="h-3.5 w-3.5" />
                    <span>{t.ha360PasteBtn}</span>
                  </button>
                </div>
              </div>

              {showHa360Importer && (
                <div className="mt-2.5 space-y-2 border-t border-indigo-200 pt-2.5">
                  <textarea
                    rows={4}
                    dir="ltr"
                    value={ha360PasteText}
                    onChange={(e) => setHa360PasteText(e.target.value)}
                    placeholder={t.ha360PastePlaceholder}
                    className="w-full rounded-lg border border-indigo-300 bg-white p-2 font-mono text-xs text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowHa360Importer(false)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600"
                    >
                      {t.cancel}
                    </button>
                    <button
                      type="button"
                      disabled={!ha360PasteText.trim()}
                      onClick={() => applyHa360Text(ha360PasteText)}
                      className="rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-extrabold text-white disabled:opacity-40"
                    >
                      {t.ha360ParseFillBtn}
                    </button>
                  </div>
                </div>
              )}

              {ha360StatusMsg && (
                <p className="mt-1.5 text-[11px] font-bold text-indigo-900">
                  {ha360StatusMsg}
                </p>
              )}
            </div>
          )}

          <div
            className={`grid gap-2 ${
              numericPanel ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
            }`}
          >
            {subFields.map((field) => {
              const presets = numericPanel ? [] : getFieldQuickPresets(field);
              const val = panelValues[field] ?? '';
              const fieldFlag = isHa360Cbc
                ? evaluateHa360FieldFlag(field, val, order.sex)
                : '';
              const rangeHint = isHa360Cbc ? getHa360RangeText(field, order.sex) : '';
              return (
                <div
                  key={field}
                  className={`rounded-xl border p-2 ${
                    fieldFlag === 'HIGH'
                      ? 'border-rose-300 bg-rose-50/70'
                      : fieldFlag === 'LOW'
                        ? 'border-sky-300 bg-sky-50/70'
                        : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-1">
                    <label className="truncate text-[11px] font-bold text-slate-700">
                      {field}
                    </label>
                    {fieldFlag === 'HIGH' && (
                      <span className="shrink-0 rounded bg-rose-600 px-1 py-0.5 text-[9px] font-black text-white">
                        HIGH
                      </span>
                    )}
                    {fieldFlag === 'LOW' && (
                      <span className="shrink-0 rounded bg-sky-600 px-1 py-0.5 text-[9px] font-black text-white">
                        LOW
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    inputMode={numericPanel ? 'decimal' : 'text'}
                    dir={numericPanel ? 'ltr' : undefined}
                    value={val}
                    onChange={(e) => {
                      setErrorMsg(null);
                      setPanelValues((prev) => ({ ...prev, [field]: e.target.value }));
                    }}
                    placeholder={
                      numericPanel ? t.enterNumericPlaceholder : t.enterValuePlaceholder
                    }
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-bold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-teal-600 focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                  />
                  {rangeHint && (
                    <p className="mt-0.5 text-[10px] font-semibold text-slate-500" dir="ltr">
                      Ref: {rangeHint}
                    </p>
                  )}

                  {presets.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {presets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setErrorMsg(null);
                            setPanelValues((prev) => ({ ...prev, [field]: preset }));
                          }}
                          className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition active:scale-95 ${
                            val === preset
                              ? 'border-teal-700 bg-teal-700 text-white'
                              : 'border-slate-200 bg-white text-slate-700 hover:bg-teal-50'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-teal-700 px-4 text-sm font-extrabold text-white shadow-sm transition active:scale-[0.98] hover:bg-teal-800 disabled:opacity-50"
          >
            <Check className="h-4 w-4 stroke-[3]" />
            <span>{t.savePanelBtn}</span>
          </button>
        </form>
      )}

      {errorMsg && (
        <p className="mt-2 text-xs font-semibold text-rose-700">{errorMsg}</p>
      )}
    </div>
  );
}
