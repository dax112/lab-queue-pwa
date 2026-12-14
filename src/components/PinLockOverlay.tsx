import { useState } from 'react';
import { Delete, Lock, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';

interface PinLockOverlayProps {
  expectedPin: string;
  onUnlock: () => void;
  onCancel?: () => void;
}

export function PinLockOverlay({
  expectedPin,
  onUnlock,
  onCancel
}: PinLockOverlayProps) {
  const { t } = useLanguage();
  const [digits, setDigits] = useState('');
  const [error, setError] = useState(false);

  const handlePressDigit = (digit: string) => {
    if (digits.length >= 4) return;
    setError(false);
    const next = digits + digit;
    setDigits(next);

    if (next.length === 4) {
      if (next === expectedPin) {
        onUnlock();
      } else {
        setError(true);
        if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
          navigator.vibrate([50, 40, 50]);
        }
        window.setTimeout(() => {
          setDigits('');
        }, 420);
      }
    }
  };

  const handleBackspace = () => {
    setError(false);
    setDigits((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setError(false);
    setDigits('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/90 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-xs rounded-3xl border border-slate-800 bg-slate-900 p-6 text-center text-white shadow-2xl">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="absolute end-4 top-4 flex h-8 w-8 items-center justify-center rounded-xl bg-slate-800 text-slate-400 hover:bg-slate-700 hover:text-white"
            aria-label="Cancel"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-600/20 text-teal-400 ring-1 ring-teal-500/40">
          <Lock className="h-6 w-6" />
        </div>

        <h2 className="text-lg font-extrabold">{t.pinTitle}</h2>
        <p className="mt-1 text-xs text-slate-400">{t.pinSubtitle}</p>

        {/* 4 PIN Dots */}
        <div className="my-5 flex items-center justify-center gap-3.5" dir="ltr">
          {[0, 1, 2, 3].map((idx) => {
            const filled = idx < digits.length;
            return (
              <span
                key={idx}
                className={`h-4 w-4 rounded-full border-2 transition-all ${
                  error
                    ? 'border-rose-500 bg-rose-500'
                    : filled
                      ? 'scale-110 border-teal-400 bg-teal-400'
                      : 'border-slate-600 bg-transparent'
                }`}
              />
            );
          })}
        </div>

        {error && (
          <p className="mb-3 text-xs font-bold text-rose-400">{t.pinWrongError}</p>
        )}

        {/* Touch Keypad */}
        <div className="grid grid-cols-3 gap-2.5" dir="ltr">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((num) => (
            <button
              key={num}
              type="button"
              onClick={() => handlePressDigit(num)}
              className="flex h-14 items-center justify-center rounded-2xl bg-slate-800 text-xl font-black text-white transition active:scale-95 hover:bg-slate-700"
            >
              {num}
            </button>
          ))}

          <button
            type="button"
            onClick={handleClear}
            className="flex h-14 items-center justify-center rounded-2xl bg-slate-800/60 text-xs font-bold text-slate-300 transition active:scale-95 hover:bg-slate-700"
          >
            {t.pinClearBtn}
          </button>

          <button
            type="button"
            onClick={() => handlePressDigit('0')}
            className="flex h-14 items-center justify-center rounded-2xl bg-slate-800 text-xl font-black text-white transition active:scale-95 hover:bg-slate-700"
          >
            0
          </button>

          <button
            type="button"
            onClick={handleBackspace}
            className="flex h-14 items-center justify-center rounded-2xl bg-slate-800/60 text-slate-300 transition active:scale-95 hover:bg-slate-700"
            aria-label="Backspace"
          >
            <Delete className="h-5 w-5" />
          </button>
        </div>
      </div>
    </div>
  );
}
