import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  RotateCcw,
  ShieldAlert,
  TicketCheck,
  X
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  computeSuggestedNextLabNumber,
  createPaidOrder,
  findDuplicateReceiptToday
} from '../repositories/orderRepository';
import type {
  ClinicOption,
  CreatedOrderResult,
  Order,
  OrderTest,
  SectionId,
  Sex,
  TestCatalogItem
} from '../types/lab';
import { formatLabNumber, formatSdg, formatShortTime } from '../utils/format';
import { SECTION_MAP } from '../utils/sections';
import { getClinicLabel } from '../utils/shiftsAndClinics';
import { TestSelector } from './TestSelector';

type CollectionTab = 'price_check' | 'paid_checkin';

interface CollectionScreenProps {
  catalog: TestCatalogItem[];
  clinics: ClinicOption[];
  todaysOrders: Order[];
  todaysOrderTests: OrderTest[];
  hasBottomNav?: boolean;
}

export function CollectionScreen({
  catalog,
  clinics,
  todaysOrders,
  todaysOrderTests,
  hasBottomNav = true
}: CollectionScreenProps) {
  const { lang, isRtl, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<CollectionTab>('price_check');

  // Stage 1: Zero-persistence Price Calculator state
  const [priceSelectedIds, setPriceSelectedIds] = useState<Set<string>>(() => new Set());

  // Stage 2: Paid Check-In state
  const [paidSelectedIds, setPaidSelectedIds] = useState<Set<string>>(() => new Set());
  const [suggestedLabNumber, setSuggestedLabNumber] = useState<number>(1);
  const [labNumberDraft, setLabNumberDraft] = useState<string>('1');
  const [labNumberEdited, setLabNumberEdited] = useState<boolean>(false);
  const [patientName, setPatientName] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState<Sex>('');
  const [clinicId, setClinicId] = useState<string>(() => clinics[0]?.id ?? 'outpatient');
  const [doctorName, setDoctorName] = useState('');
  const [receiptNo, setReceiptNo] = useState('');
  const [isExempt, setIsExempt] = useState(false);
  const [duplicateOrder, setDuplicateOrder] = useState<Order | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mintedResult, setMintedResult] = useState<CreatedOrderResult | null>(null);

  const patientNameInputRef = useRef<HTMLInputElement | null>(null);

  const catalogById = useMemo(() => {
    const map = new Map<string, TestCatalogItem>();
    for (const item of catalog) {
      map.set(item.id, item);
    }
    return map;
  }, [catalog]);

  // Keep suggested next Lab # synced with today's/continuous register unless manually overridden
  useEffect(() => {
    let active = true;
    void computeSuggestedNextLabNumber().then((nextNum) => {
      if (!active) return;
      setSuggestedLabNumber(nextNum);
      if (!labNumberEdited) {
        setLabNumberDraft(String(nextNum));
      }
    });
    return () => {
      active = false;
    };
  }, [todaysOrders.length, labNumberEdited]);

  const parsedLabNumber = useMemo(() => {
    const n = Number(labNumberDraft.trim());
    return Number.isInteger(n) && n >= 1 ? n : null;
  }, [labNumberDraft]);

  const duplicateLabNumberOrder = useMemo(() => {
    if (!parsedLabNumber) return null;
    return todaysOrders.find((o) => o.lab_number === parsedLabNumber) ?? null;
  }, [todaysOrders, parsedLabNumber]);

  // Real-time duplicate receipt check for today
  useEffect(() => {
    if (isExempt || !receiptNo.trim()) {
      setDuplicateOrder(null);
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const existing = await findDuplicateReceiptToday(receiptNo);
      if (!cancelled) {
        setDuplicateOrder(existing ?? null);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [receiptNo, isExempt, todaysOrders.length]);

  const currentSelectedIds =
    activeTab === 'price_check' ? priceSelectedIds : paidSelectedIds;

  const selectedTests = useMemo(() => {
    const list: TestCatalogItem[] = [];
    currentSelectedIds.forEach((id) => {
      const item = catalogById.get(id);
      if (item) list.push(item);
    });
    return list;
  }, [currentSelectedIds, catalogById]);

  const selectedTotalSdg = useMemo(
    () => selectedTests.reduce((sum, test) => sum + (Number(test.price_sdg) || 0), 0),
    [selectedTests]
  );

  const toggleTest = (testId: string) => {
    setFormError(null);
    if (activeTab === 'price_check') {
      setPriceSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(testId)) next.delete(testId);
        else next.add(testId);
        return next;
      });
    } else {
      setPaidSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(testId)) next.delete(testId);
        else next.add(testId);
        return next;
      });
    }
  };

  const handleClearPriceCheck = () => {
    setPriceSelectedIds(new Set());
  };

  const handleCarryToPaidCheckIn = () => {
    setPaidSelectedIds(new Set(priceSelectedIds));
    setActiveTab('paid_checkin');
    setFormError(null);
    window.setTimeout(() => {
      patientNameInputRef.current?.focus();
    }, 80);
  };

  const resetPaidForm = () => {
    setPaidSelectedIds(new Set());
    setLabNumberEdited(false);
    setPatientName('');
    setAge('');
    setSex('');
    setDoctorName('');
    setReceiptNo('');
    setIsExempt(false);
    setDuplicateOrder(null);
    setFormError(null);
  };

  const handleAssignNumber = async () => {
    setFormError(null);
    if (!patientName.trim()) {
      setFormError(t.validationNameRequired);
      patientNameInputRef.current?.focus();
      return;
    }
    if (selectedTests.length === 0) {
      setFormError(t.validationTestsRequired);
      return;
    }
    if (labNumberDraft.trim() && !parsedLabNumber) {
      setFormError(t.validationLabNumberInvalid);
      return;
    }

    setIsSubmitting(true);
    try {
      const created = await createPaidOrder({
        lab_number: parsedLabNumber ?? undefined,
        patient_name: patientName,
        age,
        sex,
        clinic_id: clinicId,
        doctor_name: doctorName,
        receipt_no: receiptNo,
        is_exempt: isExempt,
        tests: selectedTests
      });
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(40);
      }
      setMintedResult(created);
      resetPaidForm();
      const nextNum = created.order.lab_number + 1;
      setSuggestedLabNumber(nextNum);
      setLabNumberDraft(String(nextNum));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create order.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseMintedModal = () => {
    setMintedResult(null);
    window.setTimeout(() => {
      patientNameInputRef.current?.focus();
    }, 80);
  };

  // Group today's order tests by order_id for the Recent Check-Ins strip
  const testsByOrderId = useMemo(() => {
    const map = new Map<string, OrderTest[]>();
    for (const ot of todaysOrderTests) {
      const arr = map.get(ot.order_id);
      if (arr) arr.push(ot);
      else map.set(ot.order_id, [ot]);
    }
    return map;
  }, [todaysOrderTests]);

  const recentOrders = useMemo(
    () => [...todaysOrders].sort((a, b) => b.lab_number - a.lab_number).slice(0, 6),
    [todaysOrders]
  );

  const mintedSections = useMemo(() => {
    if (!mintedResult) return [] as SectionId[];
    return Array.from(new Set(mintedResult.orderTests.map((ot) => ot.section)));
  }, [mintedResult]);

  return (
    <div className="mx-auto max-w-4xl px-3 pb-44 pt-3 sm:px-4">
      {/* Stage 1 / Stage 2 Mode Switcher */}
      <div className="mb-3 grid grid-cols-2 gap-1.5 rounded-2xl bg-slate-200/80 p-1">
        <button
          type="button"
          onClick={() => {
            setActiveTab('price_check');
            setFormError(null);
          }}
          className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-bold transition ${
            activeTab === 'price_check'
              ? 'bg-white text-teal-800 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Calculator className="h-4 w-4" />
          <span>{t.tabPriceCheck}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('paid_checkin');
            setFormError(null);
          }}
          className={`flex h-11 items-center justify-center gap-2 rounded-xl text-sm font-bold transition ${
            activeTab === 'paid_checkin'
              ? 'bg-teal-700 text-white shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <ClipboardCheck className="h-4 w-4" />
          <span>{t.tabPaidCheckIn}</span>
        </button>
      </div>

      {/* Stage Banner */}
      {activeTab === 'price_check' ? (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600">
          <span>{t.priceCheckHint}</span>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-bold text-slate-700">
            {t.zeroPersistenceBadge}
          </span>
        </div>
      ) : (
        <div className="mb-3 space-y-2.5 rounded-2xl border border-teal-200 bg-white p-3 shadow-sm">
          <p className="text-xs font-medium text-teal-800">{t.paidCheckInHint}</p>

          {/* Row 1: Lab # (editable custom start) + Patient Name + Age + Sex */}
          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-4 sm:col-span-3">
              <label className="mb-1 flex items-center justify-between text-[11px] font-bold text-slate-600">
                <span>{t.labNumberInputLabel}</span>
                {labNumberEdited && (
                  <button
                    type="button"
                    onClick={() => {
                      setLabNumberEdited(false);
                      setLabNumberDraft(String(suggestedLabNumber));
                    }}
                    className="text-[10px] font-bold text-teal-700 hover:underline"
                  >
                    Auto
                  </button>
                )}
              </label>
              <div className="relative">
                <span className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 font-mono text-sm font-black text-teal-700">
                  #
                </span>
                <input
                  type="number"
                  min={1}
                  inputMode="numeric"
                  dir="ltr"
                  value={labNumberDraft}
                  onChange={(e) => {
                    setLabNumberEdited(true);
                    setLabNumberDraft(e.target.value);
                    setFormError(null);
                  }}
                  placeholder={String(suggestedLabNumber)}
                  className="h-11 w-full rounded-xl border border-teal-300 bg-teal-50/50 pe-2 ps-6 font-mono text-sm font-black text-teal-900 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20"
                />
              </div>
            </div>

            <div className="col-span-8 sm:col-span-5">
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                {t.patientNameLabel} *
              </label>
              <input
                ref={patientNameInputRef}
                type="text"
                value={patientName}
                onChange={(e) => {
                  setPatientName(e.target.value);
                  setFormError(null);
                }}
                placeholder={t.patientNamePlaceholder}
                autoComplete="off"
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div className="col-span-5 sm:col-span-2">
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                {t.ageLabel}
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={age}
                onChange={(e) => setAge(e.target.value)}
                placeholder={t.agePlaceholder}
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>

            <div className="col-span-7 sm:col-span-2">
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                {t.sexLabel}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(['M', 'F'] as const).map((option) => {
                  const selected = sex === option;
                  return (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setSex(selected ? '' : option)}
                      className={`h-11 rounded-xl border text-sm font-bold transition active:scale-95 ${
                        selected
                          ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
                          : 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {option === 'M' ? t.sexMale : t.sexFemale}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {duplicateLabNumberOrder && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                {t.duplicateLabNumberWarning}{' '}
                <span className="font-extrabold">
                  {formatLabNumber(duplicateLabNumberOrder.lab_number)}
                </span>{' '}
                ({duplicateLabNumberOrder.patient_name})
              </span>
            </div>
          )}

          {/* Row 2: Referring Clinic / Ward + Optional Doctor Name */}
          <div className="grid grid-cols-12 gap-2">
            <div className="col-span-6">
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                {t.clinicLabel}
              </label>
              <select
                value={clinicId}
                onChange={(e) => setClinicId(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              >
                {clinics.map((clinic) => (
                  <option key={clinic.id} value={clinic.id}>
                    {lang === 'ar' ? clinic.name_ar : clinic.name_en}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-span-6">
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                {t.doctorNameLabel}
              </label>
              <input
                type="text"
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder={t.doctorNamePlaceholder}
                autoComplete="off"
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20"
              />
            </div>
          </div>

          {/* Row 3: Receipt # + Exempt/Emergency Toggle */}
          <div className="grid grid-cols-12 items-end gap-2">
            <div className="col-span-6 sm:col-span-5">
              <label className="mb-1 block text-[11px] font-bold text-slate-600">
                {t.receiptNoLabel}
              </label>
              <input
                type="text"
                inputMode="text"
                disabled={isExempt}
                value={isExempt ? '' : receiptNo}
                onChange={(e) => setReceiptNo(e.target.value)}
                placeholder={isExempt ? t.exemptBadge : t.receiptNoPlaceholder}
                autoComplete="off"
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-teal-600 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-600/20 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400"
              />
            </div>

            <div className="col-span-6 sm:col-span-7">
              <button
                type="button"
                onClick={() => {
                  setIsExempt((prev) => !prev);
                  setDuplicateOrder(null);
                }}
                className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl border px-3 text-xs font-bold transition active:scale-[0.98] sm:text-sm ${
                  isExempt
                    ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
                    : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span className="truncate">{t.exemptToggleLabel}</span>
              </button>
            </div>
          </div>

          {/* Duplicate Receipt Warning */}
          {duplicateOrder && !isExempt && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                {t.duplicateReceiptWarning}{' '}
                <span className="font-extrabold">
                  {formatLabNumber(duplicateOrder.lab_number)}
                </span>{' '}
                ({duplicateOrder.patient_name})
              </span>
            </div>
          )}

          {/* Validation Error */}
          {formError && (
            <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
              <span>{formError}</span>
            </div>
          )}
        </div>
      )}

      {/* Compact Selected Tests Strip (Quick Remove) */}
      {selectedTests.length > 0 && (
        <div className="mb-3 rounded-xl border border-teal-200/80 bg-teal-50/50 p-2.5">
          <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-teal-900">
            <span>
              {t.selectedTestsList} ({selectedTests.length})
            </span>
            <button
              type="button"
              onClick={
                activeTab === 'price_check'
                  ? handleClearPriceCheck
                  : () => setPaidSelectedIds(new Set())
              }
              className="text-rose-700 underline-offset-2 hover:underline"
            >
              {t.clearSelection}
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {selectedTests.map((test) => (
              <button
                key={test.id}
                type="button"
                onClick={() => toggleTest(test.id)}
                className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-white px-2 py-1 text-xs font-semibold text-slate-800 shadow-sm hover:border-rose-300 hover:bg-rose-50"
              >
                <span>{lang === 'ar' ? test.name_ar : test.name_en}</span>
                <span className="text-[11px] font-bold text-teal-700">
                  {formatSdg(test.price_sdg, lang, false)}
                </span>
                <X className="h-3 w-3 text-slate-400" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Fast Test Selector Grid */}
      <TestSelector
        tests={catalog}
        selectedIds={currentSelectedIds}
        onToggleTest={toggleTest}
      />

      {/* Today's Recent Check-Ins (visible in Paid Check-In tab) */}
      {activeTab === 'paid_checkin' && (
        <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-3.5">
          <div className="mb-2.5 flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              {t.recentCheckInsTitle} ({todaysOrders.length})
            </h2>
          </div>

          {recentOrders.length === 0 ? (
            <p className="py-3 text-center text-xs text-slate-400">
              {t.noCheckInsToday}
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {recentOrders.map((order) => {
                const ots = testsByOrderId.get(order.id) ?? [];
                const sections = Array.from(new Set(ots.map((item) => item.section)));
                return (
                  <div
                    key={order.id}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex min-w-[54px] items-center justify-center rounded-lg bg-teal-50 px-2 py-1 font-mono text-sm font-extrabold text-teal-800 ring-1 ring-teal-200">
                        {formatLabNumber(order.lab_number)}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-slate-900">
                          {order.patient_name}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span>{formatShortTime(order.created_at)}</span>
                          <span>•</span>
                          <span className="font-semibold text-teal-700">
                            {getClinicLabel(order.clinic_id, clinics, lang)}
                          </span>
                          <span>•</span>
                          <span>
                            {ots.length} {t.testsShort}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            {sections.map((secId) => (
                              <span
                                key={secId}
                                className={`h-2 w-2 rounded-full ${SECTION_MAP[secId].dotClass}`}
                                title={
                                  lang === 'ar'
                                    ? SECTION_MAP[secId].name_ar
                                    : SECTION_MAP[secId].name_en
                                }
                              />
                            ))}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-end">
                      {order.is_exempt ? (
                        <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700">
                          {t.exemptBadge}
                        </span>
                      ) : (
                        <span className="text-xs font-extrabold tabular-nums text-slate-800">
                          {formatSdg(order.total_paid, lang)}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Sticky Bottom Summary / Action Dock */}
      <div
        className={`fixed inset-x-0 z-20 border-t border-slate-200 bg-white/95 px-3 py-2.5 shadow-[0_-4px_16px_rgba(15,23,42,0.08)] backdrop-blur sm:px-4 ${
          hasBottomNav ? 'bottom-[62px]' : 'bottom-0 pb-[calc(0.625rem+env(safe-area-inset-bottom))]'
        }`}
      >
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
          {activeTab === 'price_check' ? (
            <>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-slate-500">
                  {t.estimatedTotal} • {selectedTests.length} {t.selectedCount}
                </div>
                <div className="truncate text-2xl font-black tabular-nums tracking-tight text-teal-800">
                  {formatSdg(selectedTotalSdg, lang)}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={handleClearPriceCheck}
                  disabled={selectedTests.length === 0}
                  className="inline-flex h-12 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 transition active:scale-95 hover:bg-slate-50 disabled:opacity-40"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>{t.clearSelection}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCarryToPaidCheckIn}
                  disabled={selectedTests.length === 0}
                  className="inline-flex h-12 items-center gap-1.5 rounded-xl bg-teal-700 px-4 text-sm font-bold text-white shadow-sm transition active:scale-95 hover:bg-teal-800 disabled:opacity-40"
                >
                  <span>{t.proceedToCheckIn}</span>
                  <ArrowRight className={`h-4 w-4 ${isRtl ? 'rotate-180' : ''}`} />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-slate-500">
                  {selectedTests.length} {t.selectedCount}
                  {isExempt && (
                    <span className="ms-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-extrabold text-rose-700">
                      {t.exemptBadge}
                    </span>
                  )}
                </div>
                <div className="truncate text-xl font-black tabular-nums tracking-tight text-slate-900">
                  {isExempt
                    ? formatSdg(0, lang)
                    : formatSdg(selectedTotalSdg, lang)}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={resetPaidForm}
                  disabled={
                    selectedTests.length === 0 &&
                    !patientName &&
                    !receiptNo &&
                    !isExempt
                  }
                  className="inline-flex h-12 items-center justify-center rounded-xl border border-slate-300 bg-white px-3.5 text-sm font-bold text-slate-700 transition active:scale-95 hover:bg-slate-50 disabled:opacity-40"
                  aria-label={t.clearSelection}
                >
                  <RotateCcw className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={handleAssignNumber}
                  disabled={isSubmitting}
                  className="inline-flex h-12 items-center gap-2 rounded-xl bg-teal-700 px-5 text-sm font-extrabold text-white shadow-md transition active:scale-95 hover:bg-teal-800 disabled:opacity-60"
                >
                  <TicketCheck className="h-5 w-5" />
                  <span>{isSubmitting ? t.assigningBtn : t.assignNumberBtn}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* High-Contrast Minted Lab Number Confirmation Modal */}
      {mintedResult && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm overflow-hidden rounded-3xl bg-white shadow-2xl">
            <div className="bg-teal-700 px-5 py-6 text-center text-white">
              <div className="mx-auto mb-2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-white/15">
                <CheckCircle2 className="h-7 w-7 text-emerald-300" />
              </div>
              <p className="text-xs font-bold uppercase tracking-wider text-teal-100">
                {t.labNumberAssignedTitle}
              </p>
              <div className="mt-2 font-mono text-6xl font-black tracking-tight tabular-nums">
                {formatLabNumber(mintedResult.order.lab_number)}
              </div>
              <p className="mt-2 text-xs text-teal-100">{t.writeOnSampleHint}</p>
            </div>

            <div className="space-y-3 p-5">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div>
                  <div className="text-base font-extrabold text-slate-900">
                    {mintedResult.order.patient_name}
                  </div>
                  {(mintedResult.order.age || mintedResult.order.sex) && (
                    <div className="text-xs text-slate-500">
                      {[mintedResult.order.age, mintedResult.order.sex]
                        .filter(Boolean)
                        .join(' • ')}
                    </div>
                  )}
                  <div className="mt-0.5 text-xs font-bold text-teal-700">
                    {getClinicLabel(mintedResult.order.clinic_id, clinics, lang)}
                    {mintedResult.order.doctor_name
                      ? ` • ${mintedResult.order.doctor_name}`
                      : ''}
                  </div>
                </div>

                <div className="text-end">
                  {mintedResult.order.is_exempt ? (
                    <span className="rounded-full bg-rose-100 px-2.5 py-1 text-xs font-extrabold text-rose-700">
                      {t.exemptBadge}
                    </span>
                  ) : (
                    <div>
                      <div className="text-[10px] font-semibold text-slate-400">
                        {t.paidAmountLabel}
                      </div>
                      <div className="text-sm font-extrabold text-teal-800">
                        {formatSdg(mintedResult.order.total_paid, lang)}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  {t.sectionsInvolved} ({mintedResult.orderTests.length} {t.testsShort})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {mintedSections.map((secId) => {
                    const sec = SECTION_MAP[secId];
                    return (
                      <span
                        key={secId}
                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${sec.badgeClass}`}
                      >
                        <span className={`h-2 w-2 rounded-full ${sec.dotClass}`} />
                        {lang === 'ar' ? sec.name_ar : sec.name_en}
                      </span>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={handleCloseMintedModal}
                className="mt-2 h-12 w-full rounded-2xl bg-slate-900 text-sm font-extrabold text-white transition active:scale-95 hover:bg-slate-800"
              >
                {t.nextPatientBtn}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
