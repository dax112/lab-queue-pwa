import { useMemo, useState } from 'react';
import { AlertTriangle, Check, Eye, EyeOff, Layers, Search, X } from 'lucide-react';
import { LOOK_ALIKE_GUARDS } from '../db/seedCatalog';
import { useLanguage } from '../i18n/LanguageContext';
import type { SectionId, TestCatalogItem } from '../types/lab';
import { formatSdg } from '../utils/format';
import { SECTION_MAP, SECTIONS } from '../utils/sections';

interface TestSelectorProps {
  tests: TestCatalogItem[];
  selectedIds: Set<string>;
  onToggleTest: (testId: string) => void;
}

export function TestSelector({ tests, selectedIds, onToggleTest }: TestSelectorProps) {
  const { lang, t } = useLanguage();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSection, setSelectedSection] = useState<SectionId | 'all'>('all');
  const [showInactive, setShowInactive] = useState(false);

  const inactiveCount = useMemo(
    () => tests.filter((item) => !item.active).length,
    [tests]
  );

  const filteredTests = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();

    return tests
      .filter((item) => {
        if (!showInactive && !item.active && !selectedIds.has(item.id)) {
          return false;
        }
        if (selectedSection !== 'all' && item.section !== selectedSection) {
          return false;
        }
        if (!query) return true;
        return (
          item.name_en.toLowerCase().includes(query) ||
          item.name_ar.toLowerCase().includes(query) ||
          item.id.toLowerCase().includes(query) ||
          item.section.toLowerCase().includes(query)
        );
      })
      .sort((a, b) => {
        // Keep active tests ahead of inactive when showInactive is enabled
        if (a.active !== b.active) return a.active ? -1 : 1;
        // Prioritize look-alike pairs side-by-side when searching
        if (query) {
          const aName = lang === 'ar' ? a.name_ar : a.name_en;
          const bName = lang === 'ar' ? b.name_ar : b.name_en;
          return aName.localeCompare(bName);
        }
        return 0;
      });
  }, [tests, showInactive, selectedIds, selectedSection, searchQuery, lang]);

  // Show look-alike alert banner when search matches a look-alike pair (e.g. CRP or hCG)
  const hasVisibleLookAlikePair = useMemo(() => {
    const visibleIds = new Set(filteredTests.map((item) => item.id));
    return filteredTests.some((item) => {
      const guard = LOOK_ALIKE_GUARDS[item.id];
      return guard && visibleIds.has(guard.pair_id);
    });
  }, [filteredTests]);

  return (
    <div className="space-y-3">
      {/* Search + Show Inactive Toggle */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.searchTestsPlaceholder}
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

        {inactiveCount > 0 && (
          <button
            type="button"
            onClick={() => setShowInactive((prev) => !prev)}
            className={`inline-flex h-11 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition active:scale-95 ${
              showInactive
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {showInactive ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            <span className="hidden sm:inline">{t.showInactive}</span>
            <span className="rounded-full bg-black/10 px-1.5 py-0.5 text-[10px]">
              {inactiveCount}
            </span>
          </button>
        )}
      </div>

      {/* 5 Section Filter Pills */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedSection('all')}
          className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
            selectedSection === 'all'
              ? 'border-teal-700 bg-teal-700 text-white shadow-sm'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          {t.allSections}
        </button>

        {SECTIONS.map((sec) => {
          const isActive = selectedSection === sec.id;
          return (
            <button
              key={sec.id}
              type="button"
              onClick={() => setSelectedSection(sec.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition active:scale-95 ${
                isActive
                  ? sec.pillActiveClass
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${isActive ? 'bg-white' : sec.dotClass}`}
              />
              <span>{lang === 'ar' ? sec.short_ar : sec.short_en}</span>
            </button>
          );
        })}
      </div>

      {/* Look-Alike Warning Banner when searching CRP / hCG */}
      {searchQuery.trim().length > 0 && hasVisibleLookAlikePair && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>{t.lookAlikeHint}</span>
        </div>
      )}

      {/* Large Touch-Friendly Test Grid */}
      {filteredTests.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-10 text-center text-sm text-slate-500">
          {t.noTestsFound}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {filteredTests.map((test) => {
            const isSelected = selectedIds.has(test.id);
            const sectionMeta = SECTION_MAP[test.section];
            const guard = LOOK_ALIKE_GUARDS[test.id];
            const primaryName = lang === 'ar' ? test.name_ar : test.name_en;
            const secondaryName = lang === 'ar' ? test.name_en : test.name_ar;

            return (
              <button
                key={test.id}
                type="button"
                onClick={() => onToggleTest(test.id)}
                className={`group relative flex min-h-[82px] flex-col justify-between rounded-2xl border p-3 text-start transition active:scale-[0.98] ${
                  isSelected
                    ? 'border-teal-600 bg-teal-50/90 shadow-sm ring-2 ring-teal-600/30'
                    : test.active
                      ? 'border-slate-200 bg-white hover:border-slate-300'
                      : 'border-dashed border-slate-300 bg-slate-100/80 opacity-80'
                }`}
              >
                {/* Top row: section dot + look-alike/panel badge + check */}
                <div className="flex items-start justify-between gap-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${sectionMeta.dotClass}`}
                    />
                    {guard && (
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide ${
                          guard.tone === 'amber'
                            ? 'bg-amber-200/90 text-amber-950'
                            : 'bg-indigo-600 text-white'
                        }`}
                      >
                        {lang === 'ar' ? guard.badge_ar : guard.badge_en}
                      </span>
                    )}
                    {test.result_type === 'panel' && (
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                        <Layers className="h-2.5 w-2.5" />
                        {test.sub_fields?.length ?? ''}
                      </span>
                    )}
                    {!test.active && (
                      <span className="rounded-md bg-slate-300 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        {t.inactiveTag}
                      </span>
                    )}
                  </div>

                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                      isSelected
                        ? 'border-teal-600 bg-teal-600 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {isSelected && <Check className="h-3.5 w-3.5 stroke-[3]" />}
                  </span>
                </div>

                {/* Middle: Bilingual Test Name */}
                <div className="my-1.5">
                  <div className="line-clamp-2 text-[13px] font-bold leading-tight text-slate-900">
                    {primaryName}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-slate-500">
                    {secondaryName}
                  </div>
                </div>

                {/* Bottom: Price SDG */}
                <div className="flex items-center justify-between gap-1 pt-0.5">
                  <span
                    className={`text-sm font-extrabold tabular-nums ${
                      guard?.tone === 'indigo'
                        ? 'text-indigo-700'
                        : guard?.tone === 'amber'
                          ? 'text-amber-800'
                          : isSelected
                            ? 'text-teal-800'
                            : 'text-slate-800'
                    }`}
                  >
                    {formatSdg(test.price_sdg, lang)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
