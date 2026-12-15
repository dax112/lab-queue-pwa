import { BarChart3, ClipboardList, Microscope, Stethoscope } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import type { AppScreen, UserRole } from '../types/lab';

interface BottomNavProps {
  activeScreen: AppScreen;
  userRole: UserRole;
  pendingOrdersCount: number;
  readyHandOffCount: number;
  doctorArrivedCount: number;
  onSelectScreen: (screen: AppScreen) => void;
}

export function BottomNav({
  activeScreen,
  userRole,
  pendingOrdersCount,
  readyHandOffCount,
  doctorArrivedCount,
  onSelectScreen
}: BottomNavProps) {
  const { t } = useLanguage();

  const itemBase =
    'relative flex flex-1 flex-col items-center justify-center gap-1 py-2 text-xs font-semibold transition active:scale-95';

  const canUseLabTabs = userRole === 'staff' || userRole === 'local';
  const canUseDoctorTab =
    userRole === 'staff' || userRole === 'local' || userRole === 'doctor';
  const canUseManagerTab =
    userRole === 'staff' || userRole === 'local' || userRole === 'manager';

  return (
    <nav className="no-print fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <div className="mx-auto flex max-w-4xl items-stretch">
        {canUseLabTabs && (
          <button
            type="button"
            onClick={() => onSelectScreen('collection')}
            className={`${itemBase} ${
              activeScreen === 'collection'
                ? 'text-teal-700'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <ClipboardList className="h-5 w-5" />
            <span>{t.navCollection}</span>
            {activeScreen === 'collection' && (
              <span className="absolute top-0 h-0.5 w-10 rounded-full bg-teal-700" />
            )}
          </button>
        )}

        {canUseLabTabs && (
          <button
            type="button"
            onClick={() => onSelectScreen('bench')}
            className={`${itemBase} ${
              activeScreen === 'bench'
                ? 'text-teal-700'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div className="relative">
              <Microscope className="h-5 w-5" />
              {(pendingOrdersCount > 0 || readyHandOffCount > 0) && (
                <span
                  className={`absolute -end-3.5 -top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white ${
                    readyHandOffCount > 0 ? 'bg-emerald-600' : 'bg-teal-600'
                  }`}
                >
                  {readyHandOffCount > 0 ? readyHandOffCount : pendingOrdersCount}
                </span>
              )}
            </div>
            <span>{t.navBench}</span>
            {activeScreen === 'bench' && (
              <span className="absolute top-0 h-0.5 w-10 rounded-full bg-teal-700" />
            )}
          </button>
        )}

        {canUseDoctorTab && (
          <button
            type="button"
            onClick={() => onSelectScreen('doctors')}
            className={`${itemBase} ${
              activeScreen === 'doctors'
                ? 'text-teal-700'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <div className="relative">
              <Stethoscope className="h-5 w-5" />
              {doctorArrivedCount > 0 && (
                <span className="absolute -end-3.5 -top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-emerald-600 px-1 text-[10px] font-bold text-white">
                  {doctorArrivedCount}
                </span>
              )}
            </div>
            <span>{t.navDoctors}</span>
            {activeScreen === 'doctors' && (
              <span className="absolute top-0 h-0.5 w-10 rounded-full bg-teal-700" />
            )}
          </button>
        )}

        {canUseManagerTab && (
          <button
            type="button"
            onClick={() => onSelectScreen('manager')}
            className={`${itemBase} ${
              activeScreen === 'manager'
                ? 'text-teal-700'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <BarChart3 className="h-5 w-5" />
            <span>{t.navManager}</span>
            {activeScreen === 'manager' && (
              <span className="absolute top-0 h-0.5 w-10 rounded-full bg-teal-700" />
            )}
          </button>
        )}
      </div>
    </nav>
  );
}
