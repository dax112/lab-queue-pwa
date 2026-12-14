import { useLanguage } from '../i18n/LanguageContext';
import type { ResultFlag } from '../types/lab';

interface ResultFlagBadgeProps {
  flag: ResultFlag;
  compact?: boolean;
}

export function ResultFlagBadge({ flag, compact = false }: ResultFlagBadgeProps) {
  const { t } = useLanguage();

  if (!flag) return null;

  const styles: Record<Exclude<ResultFlag, ''>, { label: string; cls: string }> = {
    NORMAL: {
      label: t.flagNormal,
      cls: 'bg-emerald-100 text-emerald-800 border-emerald-200'
    },
    HIGH: {
      label: t.flagHigh,
      cls: 'bg-rose-100 text-rose-800 border-rose-300'
    },
    LOW: {
      label: t.flagLow,
      cls: 'bg-amber-100 text-amber-900 border-amber-300'
    },
    REACTIVE: {
      label: t.flagReactive,
      cls: 'bg-rose-600 text-white border-rose-700'
    },
    INVALID: {
      label: t.flagInvalid,
      cls: 'bg-amber-500 text-white border-amber-600'
    }
  };

  const config = styles[flag];

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-md border font-extrabold uppercase tracking-wide ${
        compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
      } ${config.cls}`}
    >
      {config.label}
    </span>
  );
}
