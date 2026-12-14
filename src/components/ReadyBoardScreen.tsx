import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Maximize2,
  Minimize2,
  ShieldCheck,
  Volume2,
  VolumeX
} from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import type { ReadyBoardItem } from '../types/lab';
import { formatLabNumber } from '../utils/format';
import { announceLabNumberArabic } from '../utils/speech';

interface ReadyBoardScreenProps {
  /**
   * Privacy-isolated Ready Board entries (`{ lab_number, status: 'READY', updated_at }` ONLY).
   * Full `Order` objects containing `patient_name` are never passed into this component.
   */
  readyItems: ReadyBoardItem[];
  onExitToStaff: () => void;
}

export function ReadyBoardScreen({
  readyItems,
  onExitToStaff
}: ReadyBoardScreenProps) {
  const { t } = useLanguage();
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [nowCalling, setNowCalling] = useState<number | null>(null);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  );

  const seenReadyNumbersRef = useRef<Set<number> | null>(null);

  const sortedItems = useMemo(
    () =>
      [...readyItems].sort((a, b) => {
        const aTime = a.updated_at ? new Date(a.updated_at).getTime() : 0;
        const bTime = b.updated_at ? new Date(b.updated_at).getTime() : 0;
        if (bTime !== aTime) return bTime - aTime;
        return b.lab_number - a.lab_number;
      }),
    [readyItems]
  );

  // Live waiting-room clock
  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
      );
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  // Track fullscreen state
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Auto-announce newly added READY numbers in Arabic when Sound is ON
  useEffect(() => {
    const currentNumbers = new Set(sortedItems.map((item) => item.lab_number));
    if (seenReadyNumbersRef.current === null) {
      seenReadyNumbersRef.current = currentNumbers;
      return;
    }

    const newlyReady = sortedItems.filter(
      (item) => !seenReadyNumbersRef.current?.has(item.lab_number)
    );
    seenReadyNumbersRef.current = currentNumbers;

    if (newlyReady.length > 0 && soundEnabled) {
      const latest = newlyReady[0];
      setNowCalling(latest.lab_number);
      announceLabNumberArabic(latest.lab_number);
      const clearTimer = window.setTimeout(() => {
        setNowCalling((prev) => (prev === latest.lab_number ? null : prev));
      }, 6000);
      return () => window.clearTimeout(clearTimer);
    }
  }, [sortedItems, soundEnabled]);

  const handleCallNumber = (labNumber: number) => {
    setNowCalling(labNumber);
    announceLabNumberArabic(labNumber);
    window.setTimeout(() => {
      setNowCalling((prev) => (prev === labNumber ? null : prev));
    }, 5000);
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if browser restricts fullscreen
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-white">
      {/* Subtle Top Control Bar */}
      <header className="border-b border-slate-800/90 bg-slate-900/80 px-4 py-3 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onExitToStaff}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-bold text-slate-200 transition active:scale-95 hover:bg-slate-700"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>{t.exitBoardBtn}</span>
            </button>

            <span className="hidden items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-bold text-emerald-300 sm:inline-flex">
              <ShieldCheck className="h-3.5 w-3.5" />
              {t.privacyNumbersOnlyBadge}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="font-mono text-base font-bold text-slate-300">
              {clockText}
            </span>

            <button
              type="button"
              onClick={() => setSoundEnabled((prev) => !prev)}
              className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition active:scale-95 ${
                soundEnabled
                  ? 'border-emerald-500/50 bg-emerald-600/20 text-emerald-300 hover:bg-emerald-600/30'
                  : 'border-slate-700 bg-slate-800 text-slate-400 hover:bg-slate-700'
              }`}
            >
              {soundEnabled ? (
                <Volume2 className="h-4 w-4" />
              ) : (
                <VolumeX className="h-4 w-4" />
              )}
              <span className="hidden sm:inline">
                {soundEnabled ? t.soundOnLabel : t.soundOffLabel}
              </span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 px-3 text-xs font-bold text-slate-200 transition active:scale-95 hover:bg-slate-700"
              aria-label={t.fullscreenLabel}
            >
              {isFullscreen ? (
                <Minimize2 className="h-4 w-4" />
              ) : (
                <Maximize2 className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main High-Contrast Waiting Room Display */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-6 sm:px-6 sm:py-8">
        {/* Bilingual Heading */}
        <div className="mb-6 text-center sm:mb-8">
          <h1 dir="rtl" className="text-3xl font-black tracking-tight text-emerald-400 sm:text-5xl">
            {t.readyBoardHeadingAr}
          </h1>
          <p className="mt-1.5 text-sm font-bold tracking-widest text-slate-400 sm:text-base">
            {t.readyBoardHeadingEn}
          </p>
          <p dir="rtl" className="mt-2 text-sm text-slate-300 sm:text-base">
            {t.readyBoardSubAr}
          </p>
        </div>

        {/* Now Calling Highlight Strip */}
        {nowCalling !== null && (
          <div className="mb-6 flex items-center justify-center gap-3 rounded-2xl border border-emerald-400/50 bg-emerald-500/15 px-5 py-3 text-emerald-200 shadow-lg">
            <Volume2 className="h-6 w-6 animate-pulse text-emerald-400" />
            <span className="text-sm font-bold uppercase tracking-wider">
              {t.nowCallingLabel}:
            </span>
            <span className="font-mono text-2xl font-black text-white">
              {formatLabNumber(nowCalling)}
            </span>
          </div>
        )}

        {/* Giant Lab Numbers Grid (STRICTLY NO PATIENT NAMES) */}
        {sortedItems.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-3xl border border-dashed border-slate-800 bg-slate-900/40 p-10 text-center">
            <p dir="rtl" className="text-2xl font-extrabold text-slate-400 sm:text-3xl">
              {t.readyBoardEmptyAr}
            </p>
            <p className="mt-2 text-sm text-slate-500">{t.readyBoardEmptyEn}</p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {sortedItems.map((item, idx) => {
                const isCalling = nowCalling === item.lab_number;
                const isNewest = idx === 0;
                return (
                  <button
                    key={item.lab_number}
                    type="button"
                    onClick={() => handleCallNumber(item.lab_number)}
                    className={`group relative flex min-h-[130px] flex-col items-center justify-center rounded-3xl border-2 px-4 py-6 transition active:scale-95 sm:min-h-[168px] ${
                      isCalling
                        ? 'border-emerald-400 bg-emerald-500/25 shadow-[0_0_40px_rgba(16,185,129,0.35)]'
                        : isNewest
                          ? 'border-emerald-500/80 bg-slate-900 shadow-xl hover:bg-slate-800'
                          : 'border-slate-800 bg-slate-900/90 hover:border-emerald-500/50 hover:bg-slate-800'
                    }`}
                  >
                    <span className="font-mono text-5xl font-black tracking-tight tabular-nums text-white sm:text-6xl">
                      {formatLabNumber(item.lab_number)}
                    </span>
                    <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-400 opacity-80 group-hover:opacity-100">
                      <Volume2 className="h-3.5 w-3.5" />
                      <span>{t.nowCallingLabel}</span>
                    </span>
                  </button>
                );
              })}
            </div>

            <p className="mt-6 text-center text-xs text-slate-500">
              {t.tapToCallHint}
            </p>
          </>
        )}
      </main>
    </div>
  );
}
