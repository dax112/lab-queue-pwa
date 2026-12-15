import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Download,
  KeyRound,
  Lock,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  X
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  resetCatalogToHospitalDefaults,
  toggleTestActive,
  upsertCatalogTest
} from '../repositories/catalogRepository';
import {
  getContinuousNumbering,
  getEnvFirebaseDefaults,
  getNextLabNumberSeed,
  setClinicsList,
  setContinuousNumbering,
  setDataMinimization,
  setLabDisplayName,
  setManagerPhone,
  setNextLabNumberSeed,
  setShiftSchedule,
  setStaffPin,
  setSyncConfig
} from '../repositories/settingsRepository';
import {
  signInStaffWithEmailPassword,
  signOutStaff
} from '../sync/firebaseAuth';
import {
  testFirebaseConnection,
  type SyncSnapshot
} from '../sync/syncAdapter';
import type {
  ClinicOption,
  Order,
  OrderTest,
  PanelMode,
  ResultType,
  SectionId,
  ShiftDefinition,
  SyncConfig,
  TestCatalogItem
} from '../types/lab';
import {
  buildDailyRegisterCsv,
  copyTextOfflineSafe,
  downloadCsvFile
} from '../utils/exportAndPrint';
import { formatSdg, formatShortTime } from '../utils/format';
import { SECTION_MAP, SECTIONS } from '../utils/sections';

type DrawerTab = 'catalog' | 'shift' | 'security';

interface CatalogDrawerProps {
  open: boolean;
  workDate: string;
  catalog: TestCatalogItem[];
  todaysOrders: Order[];
  todaysOrderTests: OrderTest[];
  staffPin: string | null;
  labDisplayName: string;
  shifts: ShiftDefinition[];
  clinics: ClinicOption[];
  managerPhone: string;
  syncConfig: SyncConfig | null;
  dataMinimization: boolean;
  syncSnapshot: SyncSnapshot;
  onPinUpdated: (nextPin: string | null) => void;
  onLabNameUpdated: (nextName: string) => void;
  onShiftsUpdated: (nextShifts: ShiftDefinition[]) => void;
  onClinicsUpdated: (nextClinics: ClinicOption[]) => void;
  onManagerPhoneUpdated: (nextPhone: string) => void;
  onSyncConfigUpdated: (nextConfig: SyncConfig | null) => Promise<void>;
  onDataMinimizationUpdated: (enabled: boolean) => void;
  onSyncNow: () => void;
  onLockNow: () => void;
  onClose: () => void;
}

interface TestFormState {
  isNew: boolean;
  id: string;
  name_en: string;
  name_ar: string;
  section: SectionId;
  price_sdg: string;
  active: boolean;
  result_type: ResultType;
  panel_mode: PanelMode;
  sub_fields: string;
  options: string;
  ref_min: string;
  ref_max: string;
  ref_min_f: string;
  ref_max_f: string;
  unit: string;
}

function toFormState(item?: TestCatalogItem): TestFormState {
  if (!item) {
    return {
      isNew: true,
      id: '',
      name_en: '',
      name_ar: '',
      section: 'chemistry',
      price_sdg: '0',
      active: true,
      result_type: 'numeric',
      panel_mode: 'fields',
      sub_fields: '',
      options: 'Negative, Positive',
      ref_min: '',
      ref_max: '',
      ref_min_f: '',
      ref_max_f: '',
      unit: ''
    };
  }
  return {
    isNew: false,
    id: item.id,
    name_en: item.name_en,
    name_ar: item.name_ar,
    section: item.section,
    price_sdg: String(item.price_sdg),
    active: item.active,
    result_type: item.result_type,
    panel_mode: item.panel_mode ?? 'fields',
    sub_fields: (item.sub_fields ?? []).join(', '),
    options: (item.options ?? []).join(', '),
    ref_min: item.ref_min != null ? String(item.ref_min) : '',
    ref_max: item.ref_max != null ? String(item.ref_max) : '',
    ref_min_f: item.ref_min_f != null ? String(item.ref_min_f) : '',
    ref_max_f: item.ref_max_f != null ? String(item.ref_max_f) : '',
    unit: item.unit ?? ''
  };
}

function parseOptionalNumber(val: string): number | null | undefined {
  const trimmed = val.trim();
  if (!trimmed) return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function parseCsvList(val: string): string[] | undefined {
  const items = val
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return items.length > 0 ? items : undefined;
}

function slugifyId(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return slug || `test_${Date.now()}`;
}

export function CatalogDrawer({
  open,
  workDate,
  catalog,
  todaysOrders,
  todaysOrderTests,
  staffPin,
  labDisplayName,
  shifts,
  clinics,
  managerPhone,
  syncConfig,
  dataMinimization,
  syncSnapshot,
  onPinUpdated,
  onLabNameUpdated,
  onShiftsUpdated,
  onClinicsUpdated,
  onManagerPhoneUpdated,
  onSyncConfigUpdated,
  onDataMinimizationUpdated,
  onSyncNow,
  onLockNow,
  onClose
}: CatalogDrawerProps) {
  const { lang, t } = useLanguage();
  const [activeTab, setActiveTab] = useState<DrawerTab>('catalog');
  const [search, setSearch] = useState('');
  const [sectionFilter, setSectionFilter] = useState<SectionId | 'all'>('all');
  const [editing, setEditing] = useState<TestFormState | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const envDefaults = useMemo(() => getEnvFirebaseDefaults(), []);

  // Security / Lab Name / Locked-Down Firebase Sync state
  const [pinDraft, setPinDraft] = useState('');
  const [pinSavedFeedback, setPinSavedFeedback] = useState(false);
  const [labNameDraft, setLabNameDraft] = useState(labDisplayName);
  const [labNameSaved, setLabNameSaved] = useState(false);
  const [shiftsDraft, setShiftsDraft] = useState<ShiftDefinition[]>(shifts);
  const [shiftsSaved, setShiftsSaved] = useState(false);
  const [managerPhoneDraft, setManagerPhoneDraft] = useState(managerPhone);
  const [managerPhoneSaved, setManagerPhoneSaved] = useState(false);
  const [nextLabNumDraft, setNextLabNumDraft] = useState('1');
  const [continuousNum, setContinuousNum] = useState(true);
  const [labNumSaved, setLabNumSaved] = useState(false);
  const [newClinicEn, setNewClinicEn] = useState('');
  const [newClinicAr, setNewClinicAr] = useState('');
  const [firebaseApiKeyDraft, setFirebaseApiKeyDraft] = useState(
    syncConfig?.apiKey ?? envDefaults.apiKey ?? ''
  );
  const [firebaseUrlDraft, setFirebaseUrlDraft] = useState(
    syncConfig?.databaseUrl ?? envDefaults.databaseUrl ?? ''
  );
  const [syncLabIdDraft, setSyncLabIdDraft] = useState(
    syncConfig?.labId ?? envDefaults.labId ?? 'default'
  );
  const [staffEmailDraft, setStaffEmailDraft] = useState('');
  const [staffPasswordDraft, setStaffPasswordDraft] = useState('');
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [uidCopied, setUidCopied] = useState(false);
  const [syncTesting, setSyncTesting] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    setLabNameDraft(labDisplayName);
  }, [labDisplayName]);

  useEffect(() => {
    setShiftsDraft(shifts);
  }, [shifts]);

  useEffect(() => {
    setManagerPhoneDraft(managerPhone);
  }, [managerPhone]);

  useEffect(() => {
    if (!open) return;
    void Promise.all([getNextLabNumberSeed(), getContinuousNumbering()]).then(
      ([seed, cont]) => {
        setNextLabNumDraft(String(seed));
        setContinuousNum(cont);
      }
    );
  }, [open]);

  useEffect(() => {
    setFirebaseApiKeyDraft(syncConfig?.apiKey ?? envDefaults.apiKey ?? '');
    setFirebaseUrlDraft(syncConfig?.databaseUrl ?? envDefaults.databaseUrl ?? '');
    setSyncLabIdDraft(syncConfig?.labId ?? envDefaults.labId ?? 'default');
  }, [syncConfig, envDefaults]);

  const catalogById = useMemo(() => {
    const map = new Map<string, TestCatalogItem>();
    for (const item of catalog) {
      map.set(item.id, item);
    }
    return map;
  }, [catalog]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog
      .filter((item) => {
        if (sectionFilter !== 'all' && item.section !== sectionFilter) return false;
        if (!q) return true;
        return (
          item.name_en.toLowerCase().includes(q) ||
          item.name_ar.toLowerCase().includes(q) ||
          item.id.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.name_en.localeCompare(b.name_en));
  }, [catalog, search, sectionFilter]);

  // Live Shift Summary metrics
  const shiftStats = useMemo(() => {
    let totalRevenue = 0;
    let paidCount = 0;
    let exemptCount = 0;
    const statusCounts = {
      COLLECTED: 0,
      COMPLETE: 0,
      READY: 0,
      DELIVERED: 0
    };

    for (const order of todaysOrders) {
      totalRevenue += Number(order.total_paid) || 0;
      if (order.is_exempt) exemptCount += 1;
      else paidCount += 1;
      statusCounts[order.status] += 1;
    }

    const sectionCounts: Record<SectionId, { total: number; done: number }> = {
      serology: { total: 0, done: 0 },
      hematology: { total: 0, done: 0 },
      chemistry: { total: 0, done: 0 },
      hormones: { total: 0, done: 0 },
      parasitology: { total: 0, done: 0 }
    };

    let doneTests = 0;
    for (const ot of todaysOrderTests) {
      sectionCounts[ot.section].total += 1;
      if (ot.status === 'DONE') {
        sectionCounts[ot.section].done += 1;
        doneTests += 1;
      }
    }

    return {
      totalPatients: todaysOrders.length,
      totalRevenue,
      paidCount,
      exemptCount,
      statusCounts,
      sectionCounts,
      totalTests: todaysOrderTests.length,
      doneTests
    };
  }, [todaysOrders, todaysOrderTests]);

  if (!open) return null;

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    const nameEn = editing.name_en.trim();
    const nameAr = editing.name_ar.trim() || nameEn;
    if (!nameEn) return;

    const id = editing.isNew
      ? (editing.id.trim() || slugifyId(nameEn)).toLowerCase().replace(/\s+/g, '_')
      : editing.id;

    const payload: TestCatalogItem = {
      id,
      name_en: nameEn,
      name_ar: nameAr,
      section: editing.section,
      price_sdg: Math.max(0, Number(editing.price_sdg) || 0),
      active: editing.active,
      result_type: editing.result_type,
      panel_mode: editing.result_type === 'panel' ? editing.panel_mode : undefined,
      sub_fields:
        editing.result_type === 'panel' ? parseCsvList(editing.sub_fields) : undefined,
      options:
        editing.result_type === 'qualitative' ||
        (editing.result_type === 'panel' && editing.panel_mode === 'qualitative')
          ? parseCsvList(editing.options)
          : undefined,
      ref_min:
        editing.result_type === 'numeric'
          ? parseOptionalNumber(editing.ref_min)
          : undefined,
      ref_max:
        editing.result_type === 'numeric'
          ? parseOptionalNumber(editing.ref_max)
          : undefined,
      ref_min_f:
        editing.result_type === 'numeric'
          ? parseOptionalNumber(editing.ref_min_f)
          : undefined,
      ref_max_f:
        editing.result_type === 'numeric'
          ? parseOptionalNumber(editing.ref_max_f)
          : undefined,
      unit: editing.unit.trim() || undefined
    };

    setIsSaving(true);
    try {
      await upsertCatalogTest(payload);
      setEditing(null);
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    if (!window.confirm(t.resetDefaultsConfirm)) return;
    await resetCatalogToHospitalDefaults();
  };

  const handleExportCsv = () => {
    const csv = buildDailyRegisterCsv(
      workDate,
      todaysOrders,
      todaysOrderTests,
      catalogById
    );
    downloadCsvFile(`labflow-register-${workDate}.csv`, csv);
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}$/.test(pinDraft)) return;
    await setStaffPin(pinDraft);
    onPinUpdated(pinDraft);
    setPinDraft('');
    setPinSavedFeedback(true);
    window.setTimeout(() => setPinSavedFeedback(false), 2000);
  };

  const handleDisablePin = async () => {
    await setStaffPin(null);
    onPinUpdated(null);
    setPinDraft('');
  };

  const handleSaveLabName = async (e: React.FormEvent) => {
    e.preventDefault();
    await setLabDisplayName(labNameDraft);
    onLabNameUpdated(labNameDraft.trim());
    setLabNameSaved(true);
    window.setTimeout(() => setLabNameSaved(false), 2000);
  };

  const handleSaveShifts = async (e: React.FormEvent) => {
    e.preventDefault();
    await setShiftSchedule(shiftsDraft);
    onShiftsUpdated(shiftsDraft);
    setShiftsSaved(true);
    window.setTimeout(() => setShiftsSaved(false), 2000);
  };

  const handleSaveManagerPhone = async (e: React.FormEvent) => {
    e.preventDefault();
    await setManagerPhone(managerPhoneDraft);
    onManagerPhoneUpdated(managerPhoneDraft.trim());
    setManagerPhoneSaved(true);
    window.setTimeout(() => setManagerPhoneSaved(false), 2000);
  };

  const handleSaveLabNumbering = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Math.max(1, Math.floor(Number(nextLabNumDraft) || 1));
    await setNextLabNumberSeed(num);
    await setContinuousNumbering(continuousNum);
    setNextLabNumDraft(String(num));
    setLabNumSaved(true);
    window.setTimeout(() => setLabNumSaved(false), 2000);
  };

  const handleAddClinic = async (e: React.FormEvent) => {
    e.preventDefault();
    const en = newClinicEn.trim();
    const ar = newClinicAr.trim() || en;
    if (!en) return;
    const id = slugifyId(en);
    if (clinics.some((c) => c.id === id)) return;
    const next = [...clinics, { id, name_en: en, name_ar: ar }];
    await setClinicsList(next);
    onClinicsUpdated(next);
    setNewClinicEn('');
    setNewClinicAr('');
  };

  const handleRemoveClinic = async (clinicId: string) => {
    if (clinics.length <= 1) return;
    const next = clinics.filter((c) => c.id !== clinicId);
    await setClinicsList(next);
    onClinicsUpdated(next);
  };

  const handleConnectSync = async (e: React.FormEvent) => {
    e.preventDefault();
    setSyncError(null);
    const apiKey = firebaseApiKeyDraft.trim();
    const databaseUrl = firebaseUrlDraft.trim().replace(/\/+$/, '');
    const labId = syncLabIdDraft.trim() || 'default';

    if (!apiKey || !databaseUrl) {
      setSyncError('Firebase Web API Key and Realtime Database URL are required.');
      return;
    }

    const candidate: SyncConfig = {
      provider: 'firebase',
      apiKey,
      authDomain: syncConfig?.authDomain ?? envDefaults.authDomain,
      databaseUrl,
      projectId: syncConfig?.projectId ?? envDefaults.projectId,
      appId: syncConfig?.appId ?? envDefaults.appId,
      labId
    };

    setSyncTesting(true);
    try {
      const check = await testFirebaseConnection(candidate);
      if (!check.ok) {
        setSyncError(check.error ?? 'Connection verification failed.');
        return;
      }
      await setSyncConfig(candidate);
      await onSyncConfigUpdated(candidate);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : 'Failed to enable sync.');
    } finally {
      setSyncTesting(false);
    }
  };

  const handleStaffSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const apiKey = firebaseApiKeyDraft.trim();
    const databaseUrl = firebaseUrlDraft.trim().replace(/\/+$/, '');
    const labId = syncLabIdDraft.trim() || 'default';

    if (!apiKey) {
      setAuthError('Enter the Firebase Web API Key below first.');
      return;
    }

    setAuthSubmitting(true);
    try {
      await signInStaffWithEmailPassword(apiKey, staffEmailDraft, staffPasswordDraft);
      setStaffPasswordDraft('');
      if (!syncConfig && databaseUrl) {
        const autoConfig: SyncConfig = {
          provider: 'firebase',
          apiKey,
          authDomain: envDefaults.authDomain,
          databaseUrl,
          projectId: envDefaults.projectId,
          appId: envDefaults.appId,
          labId
        };
        await setSyncConfig(autoConfig);
        await onSyncConfigUpdated(autoConfig);
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Staff sign-in failed.');
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleStaffSignOut = () => {
    setAuthError(null);
    signOutStaff();
  };

  const handleCopyUid = async () => {
    if (!syncSnapshot.authUser?.uid) return;
    const ok = await copyTextOfflineSafe(syncSnapshot.authUser.uid);
    if (ok) {
      setUidCopied(true);
      window.setTimeout(() => setUidCopied(false), 2000);
    }
  };

  const handleToggleDataMinimization = async (next: boolean) => {
    await setDataMinimization(next);
    onDataMinimizationUpdated(next);
  };

  const handleDisconnectSync = async () => {
    setSyncError(null);
    await setSyncConfig(null);
    await onSyncConfigUpdated(null);
  };

  const isSyncConnectDisabled =
    syncTesting || !firebaseApiKeyDraft.trim() || !firebaseUrlDraft.trim();

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end bg-slate-900/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex h-full w-full max-w-lg flex-col bg-slate-50 shadow-2xl">
        {/* Drawer Header */}
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3.5">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              {t.catalogTitle}
            </h2>
            <p className="text-xs text-slate-500">{t.catalogSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 3 Drawer Tabs */}
        <div className="grid grid-cols-3 gap-1 border-b border-slate-200 bg-slate-100 p-1.5">
          <button
            type="button"
            onClick={() => {
              setActiveTab('catalog');
              setEditing(null);
            }}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition ${
              activeTab === 'catalog'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>{t.catalogDrawerTab}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('shift');
              setEditing(null);
            }}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition ${
              activeTab === 'shift'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>{t.shiftDrawerTab}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('security');
              setEditing(null);
            }}
            className={`flex h-9 items-center justify-center gap-1.5 rounded-lg text-xs font-bold transition ${
              activeTab === 'security'
                ? 'bg-white text-teal-800 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Lock className="h-3.5 w-3.5" />
            <span>{t.pinDrawerTab}</span>
          </button>
        </div>

        {/* ==================== TAB 1: CATALOG ==================== */}
        {activeTab === 'catalog' &&
          (editing ? (
            <form onSubmit={handleSaveForm} className="flex-1 space-y-3 overflow-y-auto p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-teal-800">
                  {editing.isNew ? t.newTestTitle : t.editTestTitle}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  {t.cancel}
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600">
                    {t.fieldNameEn} *
                  </label>
                  <input
                    type="text"
                    required
                    value={editing.name_en}
                    onChange={(e) => setEditing({ ...editing, name_en: e.target.value })}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600">
                    {t.fieldNameAr}
                  </label>
                  <input
                    type="text"
                    dir="rtl"
                    value={editing.name_ar}
                    onChange={(e) => setEditing({ ...editing, name_ar: e.target.value })}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>

                {editing.isNew && (
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      {t.fieldId}
                    </label>
                    <input
                      type="text"
                      value={editing.id}
                      onChange={(e) => setEditing({ ...editing, id: e.target.value })}
                      placeholder="auto_generated"
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 font-mono text-xs"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600">
                    {t.fieldSection}
                  </label>
                  <select
                    value={editing.section}
                    onChange={(e) =>
                      setEditing({ ...editing, section: e.target.value as SectionId })
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    {SECTIONS.map((sec) => (
                      <option key={sec.id} value={sec.id}>
                        {lang === 'ar' ? sec.name_ar : sec.name_en}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600">
                    {t.fieldPriceSdg}
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={500}
                    value={editing.price_sdg}
                    onChange={(e) => setEditing({ ...editing, price_sdg: e.target.value })}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600">
                    {t.fieldResultType}
                  </label>
                  <select
                    value={editing.result_type}
                    onChange={(e) =>
                      setEditing({ ...editing, result_type: e.target.value as ResultType })
                    }
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  >
                    <option value="numeric">numeric</option>
                    <option value="qualitative">qualitative</option>
                    <option value="panel">panel</option>
                  </select>
                </div>

                {editing.result_type === 'panel' && (
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      {t.fieldPanelMode}
                    </label>
                    <select
                      value={editing.panel_mode}
                      onChange={(e) =>
                        setEditing({ ...editing, panel_mode: e.target.value as PanelMode })
                      }
                      className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                    >
                      <option value="fields">fields (numeric / mixed)</option>
                      <option value="qualitative">qualitative (1-tap rows)</option>
                    </select>
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                <span className="text-xs font-bold text-slate-700">{t.fieldActive}</span>
                <input
                  type="checkbox"
                  checked={editing.active}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked })}
                  className="h-5 w-5 accent-teal-700"
                />
              </label>

              {editing.result_type === 'panel' && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600">
                    {t.fieldSubFields}
                  </label>
                  <input
                    type="text"
                    value={editing.sub_fields}
                    onChange={(e) => setEditing({ ...editing, sub_fields: e.target.value })}
                    placeholder={t.fieldSubFieldsHint}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
              )}

              {(editing.result_type === 'qualitative' ||
                (editing.result_type === 'panel' &&
                  editing.panel_mode === 'qualitative')) && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-600">
                    {t.fieldOptions}
                  </label>
                  <input
                    type="text"
                    value={editing.options}
                    onChange={(e) => setEditing({ ...editing, options: e.target.value })}
                    placeholder={t.fieldOptionsHint}
                    className="h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm"
                  />
                </div>
              )}

              {editing.result_type === 'numeric' && (
                <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-slate-200 bg-white p-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">
                      {t.fieldRefMin}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={editing.ref_min}
                      onChange={(e) => setEditing({ ...editing, ref_min: e.target.value })}
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">
                      {t.fieldRefMax}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={editing.ref_max}
                      onChange={(e) => setEditing({ ...editing, ref_max: e.target.value })}
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">
                      {t.fieldRefMinF}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={editing.ref_min_f}
                      onChange={(e) =>
                        setEditing({ ...editing, ref_min_f: e.target.value })
                      }
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">
                      {t.fieldRefMaxF}
                    </label>
                    <input
                      type="number"
                      step="any"
                      value={editing.ref_max_f}
                      onChange={(e) =>
                        setEditing({ ...editing, ref_max_f: e.target.value })
                      }
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-slate-600">
                      {t.fieldUnit}
                    </label>
                    <input
                      type="text"
                      value={editing.unit}
                      onChange={(e) => setEditing({ ...editing, unit: e.target.value })}
                      placeholder="mg/dL, ng/mL, %"
                      className="h-9 w-full rounded-lg border border-slate-300 px-2.5 text-sm"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="h-11 flex-1 rounded-xl bg-teal-700 text-sm font-bold text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  {t.saveChanges}
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 hover:bg-slate-50"
                >
                  {t.cancel}
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="space-y-2.5 border-b border-slate-200 bg-white px-4 py-3">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder={t.searchTestsPlaceholder}
                      className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 pe-3 ps-9 text-sm focus:border-teal-600 focus:bg-white focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditing(toFormState())}
                    className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-teal-700 px-3 text-xs font-bold text-white hover:bg-teal-800"
                  >
                    <Plus className="h-4 w-4" />
                    <span>{t.addNewTest}</span>
                  </button>
                </div>

                <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setSectionFilter('all')}
                    className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${
                      sectionFilter === 'all'
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-white text-slate-600'
                    }`}
                  >
                    {t.allSections}
                  </button>
                  {SECTIONS.map((sec) => (
                    <button
                      key={sec.id}
                      type="button"
                      onClick={() => setSectionFilter(sec.id)}
                      className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${
                        sectionFilter === sec.id
                          ? sec.pillActiveClass
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {lang === 'ar' ? sec.short_ar : sec.short_en}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex-1 divide-y divide-slate-200 overflow-y-auto px-4">
                {filtered.map((item) => {
                  const sec = SECTION_MAP[item.section];
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${sec.dotClass}`} />
                          <span className="truncate text-sm font-bold text-slate-900">
                            {lang === 'ar' ? item.name_ar : item.name_en}
                          </span>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span>{lang === 'ar' ? item.name_en : item.name_ar}</span>
                          <span>•</span>
                          <span className="font-bold text-teal-800">
                            {formatSdg(item.price_sdg, lang)}
                          </span>
                          <span>•</span>
                          <span className="uppercase">{item.result_type}</span>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={() => toggleTestActive(item.id, !item.active)}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                            item.active
                              ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                          }`}
                        >
                          {item.active ? t.activeLabel : t.inactiveLabel}
                        </button>

                        <button
                          type="button"
                          onClick={() => setEditing(toFormState(item))}
                          className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                          aria-label={t.editTestTitle}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="border-t border-slate-200 bg-white px-4 py-3">
                <button
                  type="button"
                  onClick={handleResetDefaults}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-300 bg-slate-50 px-3 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{t.resetDefaults}</span>
                </button>
              </div>
            </>
          ))}

        {/* ==================== TAB 2: SHIFT SUMMARY & CSV EXPORT ==================== */}
        {activeTab === 'shift' && (
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                {t.shiftSummaryTitle} ({workDate})
              </h3>
              <p className="text-xs text-slate-500">{t.shiftSummarySubtitle}</p>
            </div>

            {/* 4 KPI Cards */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
                <div className="text-[11px] font-bold text-slate-500">
                  {t.kpiTotalPatients}
                </div>
                <div className="mt-1 text-2xl font-black text-slate-900 tabular-nums">
                  {shiftStats.totalPatients}
                </div>
              </div>

              <div className="rounded-2xl border border-teal-200 bg-teal-50/70 p-3.5">
                <div className="text-[11px] font-bold text-teal-800">
                  {t.kpiTotalRevenue}
                </div>
                <div className="mt-1 text-lg font-black text-teal-900 tabular-nums">
                  {formatSdg(shiftStats.totalRevenue, lang)}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
                <div className="text-[11px] font-bold text-slate-500">
                  {t.kpiPaidVsExempt}
                </div>
                <div className="mt-1 text-lg font-black text-slate-900 tabular-nums">
                  {shiftStats.paidCount}{' '}
                  <span className="text-xs font-semibold text-slate-400">/</span>{' '}
                  <span className="text-rose-600">{shiftStats.exemptCount}</span>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
                <div className="text-[11px] font-bold text-slate-500">
                  {t.kpiTestsCompleted}
                </div>
                <div className="mt-1 text-lg font-black text-slate-900 tabular-nums">
                  {shiftStats.doneTests}
                  <span className="text-xs font-semibold text-slate-400">
                    /{shiftStats.totalTests}
                  </span>
                </div>
              </div>
            </div>

            {/* Order Status Breakdown */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
              <h4 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                {t.statusBreakdownTitle}
              </h4>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="flex items-center justify-between rounded-xl bg-amber-50 px-3 py-2 font-bold text-amber-900">
                  <span>{t.pendingStatus}</span>
                  <span className="font-mono text-sm">
                    {shiftStats.statusCounts.COLLECTED}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-teal-50 px-3 py-2 font-bold text-teal-900">
                  <span>{t.completeStatus}</span>
                  <span className="font-mono text-sm">
                    {shiftStats.statusCounts.COMPLETE}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-3 py-2 font-bold text-emerald-900">
                  <span>{t.onReadyBoardStatus}</span>
                  <span className="font-mono text-sm">
                    {shiftStats.statusCounts.READY}
                  </span>
                </div>
                <div className="flex items-center justify-between rounded-xl bg-slate-100 px-3 py-2 font-bold text-slate-700">
                  <span>{t.deliveredStatus}</span>
                  <span className="font-mono text-sm">
                    {shiftStats.statusCounts.DELIVERED}
                  </span>
                </div>
              </div>
            </div>

            {/* 5-Section Volume */}
            <div className="rounded-2xl border border-slate-200 bg-white p-3.5">
              <h4 className="mb-2.5 text-xs font-extrabold uppercase tracking-wider text-slate-500">
                {t.sectionVolumeTitle}
              </h4>
              <div className="space-y-2">
                {SECTIONS.map((sec) => {
                  const counts = shiftStats.sectionCounts[sec.id];
                  return (
                    <div
                      key={sec.id}
                      className="flex items-center justify-between text-xs"
                    >
                      <div className="flex items-center gap-2">
                        <span className={`h-2.5 w-2.5 rounded-full ${sec.dotClass}`} />
                        <span className="font-bold text-slate-800">
                          {lang === 'ar' ? sec.name_ar : sec.name_en}
                        </span>
                      </div>
                      <span className="font-mono font-bold text-slate-700">
                        {counts.done}/{counts.total}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Export CSV Action */}
            <div className="rounded-2xl border border-teal-200 bg-white p-4">
              <button
                type="button"
                disabled={todaysOrders.length === 0}
                onClick={handleExportCsv}
                className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-4 text-sm font-extrabold text-white shadow-sm transition active:scale-[0.98] hover:bg-teal-800 disabled:opacity-40"
              >
                <Download className="h-4 w-4" />
                <span>{t.exportCsvBtn}</span>
              </button>
              <p className="mt-2 text-center text-[11px] text-slate-500">
                {todaysOrders.length === 0 ? t.noOrdersToExport : t.exportCsvHint}
              </p>
            </div>
          </div>
        )}

        {/* ==================== TAB 3: STAFF PIN & LAB HEADER ==================== */}
        {activeTab === 'security' && (
          <div className="flex-1 space-y-4 overflow-y-auto p-4">
            {/* 4-Digit Staff PIN Card */}
            <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {t.pinSettingsTitle}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {t.pinSettingsDesc}
                  </p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                    staffPin
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {staffPin ? t.pinStatusEnabled : t.pinStatusDisabled}
                </span>
              </div>

              <form onSubmit={handleSavePin} className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-700">
                  {t.pinInputLabel}
                </label>
                <div className="flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    pattern="\d{4}"
                    value={pinDraft}
                    onChange={(e) =>
                      setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))
                    }
                    placeholder="••••"
                    dir="ltr"
                    className="h-11 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 text-center font-mono text-lg font-black tracking-[0.5em] text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={pinDraft.length !== 4}
                    className="h-11 shrink-0 rounded-xl bg-teal-700 px-4 text-xs font-extrabold text-white hover:bg-teal-800 disabled:opacity-40"
                  >
                    {t.pinSaveBtn}
                  </button>
                </div>
              </form>

              {pinSavedFeedback && (
                <p className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                  <Check className="h-4 w-4" />
                  {t.pinSavedToast}
                </p>
              )}

              {staffPin && (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onLockNow();
                    }}
                    className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 text-xs font-extrabold text-white hover:bg-slate-800"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>{t.pinLockNowBtn}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleDisablePin}
                    className="h-10 rounded-xl border border-rose-200 bg-rose-50 px-3.5 text-xs font-bold text-rose-700 hover:bg-rose-100"
                  >
                    {t.pinDisableBtn}
                  </button>
                </div>
              )}
            </div>

            {/* Hospital / Lab Display Header for Print Card */}
            <form
              onSubmit={handleSaveLabName}
              className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4"
            >
              <label className="block text-xs font-extrabold text-slate-800">
                {t.labNameLabel}
              </label>
              <input
                type="text"
                value={labNameDraft}
                onChange={(e) => setLabNameDraft(e.target.value)}
                placeholder={t.labNamePlaceholder}
                className="h-11 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 text-sm font-semibold text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
              />
              <div className="flex items-center justify-between">
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-teal-700 px-4 text-xs font-extrabold text-white hover:bg-teal-800"
                >
                  {t.labNameSaveBtn}
                </button>
                {labNameSaved && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                    <Check className="h-4 w-4" />
                    {t.saveChanges}
                  </span>
                )}
              </div>
            </form>

            {/* Lab Numbering (Custom Start # & Continuous Across Days) */}
            <form
              onSubmit={handleSaveLabNumbering}
              className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4"
            >
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {t.labNumberingTitle}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t.labNumberingDesc}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <span className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 font-mono text-sm font-black text-teal-700">
                    #
                  </span>
                  <input
                    type="number"
                    min={1}
                    dir="ltr"
                    value={nextLabNumDraft}
                    onChange={(e) => setNextLabNumDraft(e.target.value)}
                    placeholder="1000"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 pe-3 ps-7 font-mono text-sm font-bold text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-teal-700 px-4 text-xs font-extrabold text-white hover:bg-teal-800"
                >
                  {t.saveResultBtn}
                </button>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={continuousNum}
                  onChange={(e) => setContinuousNum(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                />
                <span>{t.continuousNumberingLabel}</span>
              </label>
              {labNumSaved && (
                <p className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                  <Check className="h-4 w-4" />
                  {t.savedLabel}
                </p>
              )}
            </form>

            {/* 3-Shift Schedule + Lab Manager WhatsApp Phone */}
            <form
              onSubmit={handleSaveShifts}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4"
            >
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {t.shiftsSettingsTitle}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t.shiftsSettingsDesc}
                </p>
              </div>
              <div className="space-y-2">
                {shiftsDraft.map((shift, idx) => (
                  <div
                    key={shift.id}
                    className="grid grid-cols-12 items-center gap-2 rounded-xl bg-slate-50 px-3 py-2"
                  >
                    <span className="col-span-5 text-xs font-bold text-slate-800">
                      {lang === 'ar' ? shift.name_ar : shift.name_en}
                    </span>
                    <div className="col-span-7 flex items-center justify-end gap-1.5" dir="ltr">
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={shift.start_hour}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(23, Number(e.target.value) || 0));
                          setShiftsDraft((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, start_hour: val } : item
                            )
                          );
                        }}
                        className="h-9 w-16 rounded-lg border border-slate-300 bg-white px-2 text-center text-xs font-bold text-slate-900"
                      />
                      <span className="text-xs font-bold text-slate-400">→</span>
                      <input
                        type="number"
                        min={0}
                        max={23}
                        value={shift.end_hour}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(23, Number(e.target.value) || 0));
                          setShiftsDraft((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, end_hour: val } : item
                            )
                          );
                        }}
                        className="h-9 w-16 rounded-lg border border-slate-300 bg-white px-2 text-center text-xs font-bold text-slate-900"
                      />
                      <span className="text-[10px] font-semibold text-slate-400">h</span>
                    </div>
                  </div>
                ))}
              </div>
              <div className="flex items-center justify-between">
                <button
                  type="submit"
                  className="h-9 rounded-xl bg-teal-700 px-4 text-xs font-extrabold text-white hover:bg-teal-800"
                >
                  {t.saveShiftsBtn}
                </button>
                {shiftsSaved && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                    <Check className="h-4 w-4" />
                    {t.savedLabel}
                  </span>
                )}
              </div>
            </form>

            {/* Lab Manager WhatsApp Phone */}
            <form
              onSubmit={handleSaveManagerPhone}
              className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4"
            >
              <label className="block text-xs font-extrabold text-slate-800">
                {t.managerPhoneLabel}
              </label>
              <p className="text-[11px] text-slate-500">{t.managerPhoneHint}</p>
              <div className="flex items-center gap-2">
                <input
                  type="tel"
                  dir="ltr"
                  value={managerPhoneDraft}
                  onChange={(e) => setManagerPhoneDraft(e.target.value)}
                  placeholder="+249912345678"
                  className="h-10 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 font-mono text-xs font-bold text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-10 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white hover:bg-emerald-700"
                >
                  {t.saveResultBtn}
                </button>
              </div>
              {managerPhoneSaved && (
                <p className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700">
                  <Check className="h-4 w-4" />
                  {t.savedLabel}
                </p>
              )}
            </form>

            {/* Hospital Clinics / Wards List */}
            <div className="space-y-2.5 rounded-2xl border border-slate-200 bg-white p-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {t.clinicsSettingsTitle}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {t.clinicsSettingsDesc}
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {clinics.map((clinic) => (
                  <span
                    key={clinic.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-bold text-slate-800"
                  >
                    <span>{lang === 'ar' ? clinic.name_ar : clinic.name_en}</span>
                    {clinics.length > 1 && (
                      <button
                        type="button"
                        onClick={() => void handleRemoveClinic(clinic.id)}
                        className="text-slate-400 hover:text-rose-600"
                        aria-label="Remove clinic"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <form onSubmit={handleAddClinic} className="grid grid-cols-12 gap-1.5 pt-1">
                <input
                  type="text"
                  value={newClinicEn}
                  onChange={(e) => setNewClinicEn(e.target.value)}
                  placeholder={t.clinicAddEnPlaceholder}
                  className="col-span-5 h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-900"
                />
                <input
                  type="text"
                  value={newClinicAr}
                  onChange={(e) => setNewClinicAr(e.target.value)}
                  placeholder={t.clinicAddArPlaceholder}
                  className="col-span-5 h-9 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-xs font-semibold text-slate-900"
                />
                <button
                  type="submit"
                  disabled={!newClinicEn.trim()}
                  className="col-span-2 inline-flex h-9 items-center justify-center rounded-lg bg-slate-900 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </form>
            </div>

            {/* Locked-Down Multi-Device Sync (Firebase Auth + UID Allowlist + Privacy Controls) */}
            <div className="space-y-3.5 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {t.syncTitle}
                    </h3>
                    <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-extrabold text-teal-800 ring-1 ring-teal-200">
                      {t.syncSudanReadyBadge}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">{t.syncDesc}</p>
                </div>
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold ${
                    syncSnapshot.mode !== 'local'
                      ? syncSnapshot.status === 'auth_required'
                        ? 'bg-amber-100 text-amber-900'
                        : syncSnapshot.realtimeConnected
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-sky-100 text-sky-800'
                      : 'bg-slate-200 text-slate-600'
                  }`}
                >
                  {syncSnapshot.mode !== 'local' ? (
                    syncSnapshot.status === 'auth_required' ? (
                      <KeyRound className="h-3.5 w-3.5" />
                    ) : (
                      <Cloud className="h-3.5 w-3.5" />
                    )
                  ) : (
                    <CloudOff className="h-3.5 w-3.5" />
                  )}
                  {syncSnapshot.mode !== 'local'
                    ? syncSnapshot.status === 'auth_required'
                      ? t.syncStatusAuthRequired
                      : syncSnapshot.realtimeConnected
                        ? t.syncRealtimeLive
                        : t.syncRealtimePolling
                    : t.syncStatusLocal}
                </span>
              </div>

              {syncSnapshot.mode !== 'local' && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-600">
                  <span>
                    {t.syncPendingQueueLabel}:{' '}
                    <strong className="font-mono text-slate-900">
                      {syncSnapshot.pendingOutboxCount}
                    </strong>
                  </span>
                  {syncSnapshot.lastSyncedAt && (
                    <span>
                      {t.syncLastSyncedLabel}:{' '}
                      <strong className="font-mono text-slate-900">
                        {formatShortTime(syncSnapshot.lastSyncedAt)}
                      </strong>
                    </span>
                  )}
                </div>
              )}

              {/* Data Minimization Toggle (Lab # + Age/Sex Only) */}
              <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/50 p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-extrabold text-teal-950">
                    {t.dataMinimizationLabel}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-600">
                    {t.dataMinimizationDesc}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={dataMinimization}
                  onChange={(e) => void handleToggleDataMinimization(e.target.checked)}
                  className="mt-0.5 h-5 w-5 shrink-0 accent-teal-700"
                />
              </label>

              {/* Staff Authentication Box (Sign-In Only — Zero Public Sign-Up) */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-800">
                  <KeyRound className="h-3.5 w-3.5 text-teal-700" />
                  <span>{t.staffAuthTitle}</span>
                </div>

                {syncSnapshot.authUser ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-slate-600">
                        {t.staffSignedInAs}:{' '}
                        <strong className="font-semibold text-slate-900">
                          {syncSnapshot.authUser.email}
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={handleStaffSignOut}
                        className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                      >
                        <LogOut className="h-3 w-3" />
                        <span>{t.staffSignOutBtn}</span>
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]">
                      <div className="min-w-0 truncate">
                        <span className="font-bold text-slate-500">
                          {t.staffUidLabel}:{' '}
                        </span>
                        <code className="font-mono text-slate-900">
                          {syncSnapshot.authUser.uid}
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyUid()}
                        className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-slate-100 px-2 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
                      >
                        {uidCopied ? (
                          <Check className="h-3 w-3 text-emerald-700" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span>
                          {uidCopied ? t.staffCopiedUidBtn : t.staffCopyUidBtn}
                        </span>
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      {t.staffAllowlistHint}
                    </p>
                  </div>
                ) : (
                  <form onSubmit={handleStaffSignIn} className="space-y-2">
                    <p className="text-[11px] text-slate-600">{t.staffAuthDesc}</p>
                    <input
                      type="email"
                      required
                      autoComplete="username"
                      dir="ltr"
                      value={staffEmailDraft}
                      onChange={(e) => setStaffEmailDraft(e.target.value)}
                      placeholder="tech@hospital.org"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                    <input
                      type="password"
                      required
                      autoComplete="current-password"
                      dir="ltr"
                      value={staffPasswordDraft}
                      onChange={(e) => setStaffPasswordDraft(e.target.value)}
                      placeholder="••••••••"
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none"
                    />
                    {authError && (
                      <p className="rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-700">
                        {authError}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={
                        authSubmitting ||
                        !staffEmailDraft.trim() ||
                        !staffPasswordDraft
                      }
                      className="h-9 w-full rounded-lg bg-slate-900 px-3 text-xs font-extrabold text-white hover:bg-slate-800 disabled:opacity-40"
                    >
                      {authSubmitting ? t.staffSigningInBtn : t.staffSignInBtn}
                    </button>
                  </form>
                )}
              </div>

              {/* Firebase Connection Configuration */}
              <form onSubmit={handleConnectSync} className="space-y-2.5">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    {t.syncApiKeyLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={firebaseApiKeyDraft}
                    onChange={(e) => setFirebaseApiKeyDraft(e.target.value)}
                    placeholder="AIzaSy..."
                    className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 font-mono text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    {t.syncFirebaseUrlLabel}
                  </label>
                  <input
                    type="url"
                    dir="ltr"
                    value={firebaseUrlDraft}
                    onChange={(e) => setFirebaseUrlDraft(e.target.value)}
                    placeholder="https://your-project-default-rtdb.europe-west1.firebasedatabase.app"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 font-mono text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    {t.syncFirebaseHint}
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    {t.syncLabIdLabel}
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={syncLabIdDraft}
                    onChange={(e) => setSyncLabIdDraft(e.target.value)}
                    placeholder="default"
                    className="h-10 w-full rounded-xl border border-slate-300 bg-slate-50 px-3 font-mono text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none"
                  />
                </div>

                {(syncError || syncSnapshot.lastError) && (
                  <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700">
                    {syncError ?? syncSnapshot.lastError}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={isSyncConnectDisabled}
                    className="h-10 flex-1 rounded-xl bg-teal-700 px-3 text-xs font-extrabold text-white hover:bg-teal-800 disabled:opacity-40"
                  >
                    {syncTesting ? t.syncTestingBtn : t.syncConnectBtn}
                  </button>

                  {syncSnapshot.mode !== 'local' && (
                    <>
                      <button
                        type="button"
                        onClick={onSyncNow}
                        className="inline-flex h-10 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                      >
                        <RefreshCw
                          className={`h-3.5 w-3.5 ${
                            syncSnapshot.status === 'syncing' ? 'animate-spin' : ''
                          }`}
                        />
                        <span>{t.syncNowBtn}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDisconnectSync}
                        className="h-10 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-700 hover:bg-rose-100"
                      >
                        {t.syncDisconnectBtn}
                      </button>
                    </>
                  )}
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
