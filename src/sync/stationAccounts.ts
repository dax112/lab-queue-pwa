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
