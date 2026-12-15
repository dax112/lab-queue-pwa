import type { UserRole } from '../types/lab';

export type StationLoginId = 'collection' | 'bench' | 'doctor' | 'manager' | 'admin';

const DEFAULT_STATION_DOMAIN = 'umdawnban.lab';

export function getStationEmailDomain(): string {
  const fromEnv = (
    import.meta.env.VITE_STATION_EMAIL_DOMAIN as string | undefined
  )?.trim();
  if (fromEnv && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(fromEnv)) {
    return fromEnv.toLowerCase();
  }
  return DEFAULT_STATION_DOMAIN;
}

/**
 * Maps a hospital station tile (plus optional clinic ID for clinic-scoped doctors)
 * to its deterministic Firebase Authentication email address so non-technical staff
 * only need to tap their station and enter a single station password.
 */
export function resolveStationEmail(
  station: StationLoginId,
  clinicId?: string
): string {
  const domain = getStationEmailDomain();
  if (station === 'doctor' && clinicId && clinicId !== 'all') {
    const cleanClinic = clinicId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '');
    if (cleanClinic) {
      return `doctor.${cleanClinic}@${domain}`;
    }
  }
  return `${station}@${domain}`;
}

/**
 * Offline-first fallback ONLY when RTDB is unreachable/timed out after Firebase Auth
 * has already verified an admin-provisioned `@<stationDomain>` station account
 * (public sign-up is disabled in Firebase Console, and all RTDB reads/writes remain
 * strictly enforced server-side by firebase/database.rules.json).
 */
export function inferStationRoleFromVerifiedEmail(
  email: string | null | undefined
): { role: UserRole; doctorClinicScope: string | null } | null {
  if (!email) return null;
  const clean = email.trim().toLowerCase();
  const domain = getStationEmailDomain();
  const suffix = `@${domain}`;
  if (!clean.endsWith(suffix)) return null;

  const localPart = clean.slice(0, -suffix.length);
  if (localPart === 'admin') return { role: 'admin', doctorClinicScope: null };
  if (localPart === 'collection') return { role: 'collection', doctorClinicScope: null };
  if (localPart === 'bench') return { role: 'bench', doctorClinicScope: null };
  if (localPart === 'manager') return { role: 'manager', doctorClinicScope: null };
  if (localPart === 'doctor') return { role: 'doctor', doctorClinicScope: null };
  if (localPart.startsWith('doctor.')) {
    const clinic = localPart.slice('doctor.'.length).trim();
    if (clinic) {
      return { role: 'doctor', doctorClinicScope: clinic };
    }
  }
  return null;
}
