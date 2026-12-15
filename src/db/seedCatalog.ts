import type { TestCatalogItem } from '../types/lab';

export interface LookAlikeGuard {
  badge_en: string;
  badge_ar: string;
  tone: 'amber' | 'indigo';
  pair_id: string;
}

/**
 * Look-alike pairs with different prices or clinical meaning.
 * Displayed prominently on test chips and search results to prevent cashier/intake pricing errors.
 */
export const LOOK_ALIKE_GUARDS: Record<string, LookAlikeGuard> = {
  crp_qual: {
    badge_en: 'QUAL',
    badge_ar: 'نوعي',
    tone: 'amber',
    pair_id: 'crp_quant'
  },
  crp_quant: {
    badge_en: 'QUANT',
    badge_ar: 'كمي',
    tone: 'indigo',
    pair_id: 'crp_qual'
  },
  hcg_qual: {
    badge_en: 'QUAL',
    badge_ar: 'نوعي',
    tone: 'amber',
    pair_id: 'beta_hcg'
  },
  beta_hcg: {
    badge_en: 'QUANT',
    badge_ar: 'رقمي',
    tone: 'indigo',
    pair_id: 'hcg_qual'
  }
};

/**
 * Exact 39-test hospital menu (SDG) seeded into IndexedDB on first launch.
 */
export const SEED_TESTS_CATALOG: TestCatalogItem[] = [
  {
    id: 'rft',
    name_en: 'RFT (Renal Function)',
    name_ar: 'وظائف الكلى',
    section: 'chemistry',
    price_sdg: 15000,
    active: true,
    result_type: 'panel',
    panel_mode: 'fields',
    sub_fields: ['Urea (mg/dL)', 'Creatinine (mg/dL)']
  },
  {
    id: 'electrolyte',
    name_en: 'Electrolytes',
    name_ar: 'أملاح الدم',
    section: 'chemistry',
    price_sdg: 25000,
    active: true,
    result_type: 'panel',
    panel_mode: 'fields',
    sub_fields: ['Na+ (mmol/L)', 'K+ (mmol/L)', 'Cl- (mmol/L)']
  },
  {
    id: 'uric_acid',
    name_en: 'Uric Acid',
    name_ar: 'حمض اليوريك',
    section: 'chemistry',
    price_sdg: 7000,
    active: true,
    result_type: 'numeric',
    ref_min: 3.5,
    ref_max: 7.2,
    ref_min_f: 2.6,
    ref_max_f: 6.0,
    unit: 'mg/dL'
  },
  {
    id: 'lft_e',
    name_en: 'LFT + Electrolytes',
    name_ar: 'وظائف الكبد والأملاح',
    section: 'chemistry',
    price_sdg: 56000,
    active: true,
    result_type: 'panel',
    panel_mode: 'fields',
    sub_fields: [
      'Total Bilirubin',
      'Direct Bilirubin',
      'AST',
      'ALT',
      'ALP',
      'Albumin',
      'Na+',
      'K+'
    ]
  },
  {
    id: 'viral_screening',
    name_en: 'Viral Screening (ICT)',
    name_ar: 'مسح الفيروسات',
    section: 'serology',
    price_sdg: 20000,
    active: true,
    result_type: 'panel',
    panel_mode: 'qualitative',
    sub_fields: ['HBsAg', 'Anti-HCV', 'HIV 1/2'],
    options: ['Non-Reactive', 'Reactive', 'Invalid']
  },
  {
    id: 'hba1c',
    name_en: 'HbA1c',
    name_ar: 'السكر التراكمي',
    section: 'chemistry',
    price_sdg: 25000,
    active: false,
    result_type: 'numeric',
    ref_min: 4.0,
    ref_max: 5.6,
    unit: '%'
  },
  {
    id: 'crp_quant',
    name_en: 'CRP (Quantitative)',
    name_ar: 'CRP كمي',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    ref_min: 0,
    ref_max: 5.0,
    unit: 'mg/L'
  },
  {
    id: 'vit_d',
    name_en: 'Vitamin D',
    name_ar: 'فيتامين د',
    section: 'hormones',
    price_sdg: 50000,
    active: true,
    result_type: 'numeric',
    ref_min: 30,
    ref_max: 100,
    unit: 'ng/mL'
  },
  {
    id: 'beta_hcg',
    name_en: 'Beta-hCG (Quant)',
    name_ar: 'هرمون الحمل الرقمي',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    ref_min: 0,
    ref_max: 5.0,
    unit: 'mIU/mL'
  },
  {
    id: 'dengue_ict',
    name_en: 'Dengue Fever (ICT)',
    name_ar: 'حمى الضنك',
    section: 'serology',
    price_sdg: 20000,
    active: true,
    result_type: 'panel',
    panel_mode: 'qualitative',
    sub_fields: ['NS1 Ag', 'IgM', 'IgG'],
    options: ['Negative', 'Positive', 'Invalid']
  },
  {
    id: 'troponin_quant',
    name_en: 'Troponin (Quant)',
    name_ar: 'تروبونين كمي',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    ref_min: 0,
    ref_max: 0.04,
    unit: 'ng/mL'
  },
  {
    id: 'd_dimer',
    name_en: 'D-Dimer',
    name_ar: 'دي دايمر',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    ref_min: 0,
    ref_max: 0.5,
    unit: 'ug/mL'
  },
  {
    id: 'tsh',
    name_en: 'TSH',
    name_ar: 'هرمون TSH',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    ref_min: 0.4,
    ref_max: 4.2,
    unit: 'uIU/mL'
  },
  {
    id: 't4',
    name_en: 'T4',
    name_ar: 'هرمون T4',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    ref_min: 5.1,
    ref_max: 14.1,
    unit: 'ug/dL'
  },
  {
    id: 't3',
    name_en: 'T3',
    name_ar: 'هرمون T3',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    ref_min: 0.8,
    ref_max: 2.0,
    unit: 'ng/mL'
  },
  {
    id: 'prolactin',
    name_en: 'Prolactin',
    name_ar: 'هرمون الحليب',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    ref_min: 4.0,
    ref_max: 15.2,
    ref_min_f: 4.8,
    ref_max_f: 23.3,
    unit: 'ng/mL'
  },
  {
    id: 'fsh',
    name_en: 'FSH',
    name_ar: 'هرمون FSH',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    unit: 'mIU/mL'
  },
  {
    id: 'lh',
    name_en: 'LH',
    name_ar: 'هرمون LH',
    section: 'hormones',
    price_sdg: 30000,
    active: true,
    result_type: 'numeric',
    unit: 'mIU/mL'
  },
  {
    id: 'cbc',
    name_en: 'CBC (Mission HA-360)',
    name_ar: 'صورة دم كاملة (HA-360)',
    section: 'hematology',
    price_sdg: 8000,
    active: true,
    result_type: 'panel',
    panel_mode: 'fields',
    sub_fields: [
      'WBC (10^9/L)',
      'LYM% (%)',
      'MID% (%)',
      'GRA% (%)',
      'RBC (10^12/L)',
      'HGB (g/dL)',
      'HCT (%)',
      'MCV (fL)',
      'MCH (pg)',
      'MCHC (g/dL)',
      'RDW-CV (%)',
      'PLT (10^9/L)'
    ]
  },
  {
    id: 'rbg',
    name_en: 'RBG (Random Glucose)',
    name_ar: 'سكر عشوائي',
    section: 'chemistry',
    price_sdg: 7000,
    active: true,
    result_type: 'numeric',
    ref_min: 70,
    ref_max: 140,
    unit: 'mg/dL'
  },
  {
    id: 'fbg',
    name_en: 'FBG (Fasting Glucose)',
    name_ar: 'سكر صائم',
    section: 'chemistry',
    price_sdg: 7000,
    active: true,
    result_type: 'numeric',
    ref_min: 70,
    ref_max: 100,
    unit: 'mg/dL'
  },
  {
    id: 'crp_qual',
    name_en: 'CRP (Qualitative)',
    name_ar: 'CRP نوعي',
    section: 'serology',
    price_sdg: 7000,
    active: true,
    result_type: 'qualitative',
    options: ['Negative', 'Positive']
  },
  {
    id: 'aso',
    name_en: 'ASO',
    name_ar: 'فحص ASO',
    section: 'serology',
    price_sdg: 7000,
    active: true,
    result_type: 'qualitative',
    options: ['Negative', 'Positive (200)', 'Positive (400)', 'Positive (800)']
  },
  {
    id: 'hcg_qual',
    name_en: 'hCG Test (Qual)',
    name_ar: 'فحص حمل نوعي',
    section: 'serology',
    price_sdg: 7000,
    active: true,
    result_type: 'qualitative',
    options: ['Negative', 'Positive', 'Invalid']
  },
  {
    id: 'typhoid',
    name_en: 'Typhoid',
    name_ar: 'التيفوئيد',
    section: 'serology',
    price_sdg: 8000,
    active: true,
    result_type: 'qualitative',
    options: ['Negative', 'Positive (IgM)', 'Positive (IgG)', 'Positive (IgM+IgG)']
  },
  {
    id: 'h_pylori',
    name_en: 'H. pylori',
    name_ar: 'جرثومة المعدة',
    section: 'serology',
    price_sdg: 8000,
    active: true,
    result_type: 'qualitative',
    options: ['Negative', 'Positive', 'Invalid']
  },
  {
    id: 'blood_group',
    name_en: 'Blood Group (B.G)',
    name_ar: 'فصيلة الدم',
    section: 'hematology',
    price_sdg: 5000,
    active: true,
    result_type: 'qualitative',
    options: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']
  },
  {
    id: 'esr',
    name_en: 'ESR',
    name_ar: 'سرعة الترسيب',
    section: 'hematology',
    price_sdg: 7000,
    active: true,
    result_type: 'numeric',
    ref_min: 0,
    ref_max: 15,
    ref_min_f: 0,
    ref_max_f: 20,
    unit: 'mm/hr'
  },
  {
    id: 'bffm',
    name_en: 'B.F.F.M (Malaria)',
    name_ar: 'فحص الملاريا',
    section: 'parasitology',
    price_sdg: 5000,
    active: true,
    result_type: 'qualitative',
    options: [
      'No Malaria Parasite Seen',
      'P. falciparum (+)',
      'P. falciparum (++)',
      'P. falciparum (+++)',
      'P. vivax'
    ]
  },
  {
    id: 'stool_general',
    name_en: 'Stool General (S.G)',
    name_ar: 'فحص براز عام',
    section: 'parasitology',
    price_sdg: 5000,
    active: true,
    result_type: 'panel',
    panel_mode: 'fields',
    sub_fields: ['Appearance', 'Pus Cells', 'RBCs', 'Ova / Parasites']
  },
  {
    id: 'urine_general',
    name_en: 'Urine General (U.G)',
    name_ar: 'فحص بول عام',
    section: 'parasitology',
    price_sdg: 5000,
    active: true,
    result_type: 'panel',
    panel_mode: 'fields',
    sub_fields: [
      'Color/Appearance',
      'Protein',
      'Glucose',
      'Pus Cells',
      'RBCs',
      'Crystals/Casts'
    ]
  },
  {
    id: 'rf',
    name_en: 'Rheumatoid Factor (R.F)',
    name_ar: 'عامل الروماتويد',
    section: 'serology',
    price_sdg: 7000,
    active: true,
    result_type: 'qualitative',
    options: ['Negative', 'Positive']
  },
  {
    id: 'cholesterol',
    name_en: 'Cholesterol',
    name_ar: 'الكوليسترول',
    section: 'chemistry',
    price_sdg: 10000,
    active: true,
    result_type: 'numeric',
    ref_min: 0,
    ref_max: 200,
    unit: 'mg/dL'
  },
  {
    id: 'triglyceride',
    name_en: 'Triglyceride',
    name_ar: 'الدهون الثلاثية',
    section: 'chemistry',
    price_sdg: 7000,
    active: true,
    result_type: 'numeric',
    ref_min: 0,
    ref_max: 150,
    unit: 'mg/dL'
  },
  {
    id: 'calcium',
    name_en: 'Calcium',
    name_ar: 'الكالسيوم',
    section: 'chemistry',
    price_sdg: 8000,
    active: true,
    result_type: 'numeric',
    ref_min: 8.5,
    ref_max: 10.5,
    unit: 'mg/dL'
  },
  {
    id: 'brucella',
    name_en: 'Brucella',
    name_ar: 'البروسيلا',
    section: 'serology',
    price_sdg: 7000,
    active: true,
    result_type: 'qualitative',
    options: ['Negative', 'Positive (Abortus)', 'Positive (Melitensis)', 'Positive (Both)']
  },
  {
    id: 'inr',
    name_en: 'PT / INR',
    name_ar: 'سيولة الدم INR',
    section: 'hematology',
    price_sdg: 15000,
    active: true,
    result_type: 'numeric',
    ref_min: 0.8,
    ref_max: 1.2,
    unit: 'INR'
  },
  {
    id: 'ptt',
    name_en: 'APTT / PTT',
    name_ar: 'زمن التجلط الجزئي',
    section: 'hematology',
    price_sdg: 15000,
    active: true,
    result_type: 'numeric',
    ref_min: 25,
    ref_max: 35,
    unit: 'sec'
  },
  {
    id: 'amh',
    name_en: 'AMH',
    name_ar: 'مخزون المبيض AMH',
    section: 'hormones',
    price_sdg: 0,
    active: false,
    result_type: 'numeric',
    unit: 'ng/mL'
  }
];
