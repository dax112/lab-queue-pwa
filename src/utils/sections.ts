import type { SectionId } from '../types/lab';

export interface SectionMeta {
  id: SectionId;
  name_en: string;
  short_en: string;
  name_ar: string;
  short_ar: string;
  dotClass: string;
  pillActiveClass: string;
  badgeClass: string;
}

export const SECTIONS: SectionMeta[] = [
  {
    id: 'serology',
    name_en: 'Virology & Serology',
    short_en: 'Serology',
    name_ar: 'الفيروسات والأمصال',
    short_ar: 'الأمصال',
    dotClass: 'bg-rose-500',
    pillActiveClass: 'bg-rose-600 text-white border-rose-600',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
  },
  {
    id: 'hematology',
    name_en: 'Hematology',
    short_en: 'Hematology',
    name_ar: 'أمراض الدم',
    short_ar: 'الدم',
    dotClass: 'bg-red-600',
    pillActiveClass: 'bg-red-700 text-white border-red-700',
    badgeClass: 'bg-red-50 text-red-700 border-red-200'
  },
  {
    id: 'chemistry',
    name_en: 'Chemistry',
    short_en: 'Chemistry',
    name_ar: 'الكيمياء السريرية',
    short_ar: 'الكيمياء',
    dotClass: 'bg-blue-600',
    pillActiveClass: 'bg-blue-700 text-white border-blue-700',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200'
  },
  {
    id: 'hormones',
    name_en: 'Hormones & Immunoassay',
    short_en: 'Hormones',
    name_ar: 'الهرمونات والمناعة',
    short_ar: 'الهرمونات',
    dotClass: 'bg-purple-600',
    pillActiveClass: 'bg-purple-700 text-white border-purple-700',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200'
  },
  {
    id: 'parasitology',
    name_en: 'Parasitology',
    short_en: 'Parasitology',
    name_ar: 'الطفيليات',
    short_ar: 'الطفيليات',
    dotClass: 'bg-amber-600',
    pillActiveClass: 'bg-amber-700 text-white border-amber-700',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200'
  }
];

export const SECTION_MAP: Record<SectionId, SectionMeta> = SECTIONS.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<SectionId, SectionMeta>
);
