import type { Language } from '../types/lab';

export interface Translations {
  appName: string;
  offlineReady: string;
  todayLabel: string;
  navCollection: string;
  navBench: string;
  navReadyBoard: string;
  catalogBtn: string;
  lockBtn: string;

  // Collection tabs
  tabPriceCheck: string;
  tabPaidCheckIn: string;
  priceCheckHint: string;
  paidCheckInHint: string;
  zeroPersistenceBadge: string;

  // Test selector
  searchTestsPlaceholder: string;
  allSections: string;
  showInactive: string;
  inactiveTag: string;
  panelTag: string;
  noTestsFound: string;
  selectedCount: string;
  clearSelection: string;
  proceedToCheckIn: string;
  estimatedTotal: string;
  selectedTestsList: string;
  lookAlikeHint: string;

  // Paid check-in form
  patientNameLabel: string;
  patientNamePlaceholder: string;
  ageLabel: string;
  agePlaceholder: string;
  sexLabel: string;
  sexMale: string;
  sexFemale: string;
  receiptNoLabel: string;
  receiptNoPlaceholder: string;
  exemptToggleLabel: string;
  exemptBadge: string;
  duplicateReceiptWarning: string;
  assignNumberBtn: string;
  assigningBtn: string;
  validationNameRequired: string;
  validationTestsRequired: string;

  // Minted confirmation
  labNumberAssignedTitle: string;
  writeOnSampleHint: string;
  sectionsInvolved: string;
  nextPatientBtn: string;
  paidAmountLabel: string;

  // Recent check-ins
  recentCheckInsTitle: string;
  noCheckInsToday: string;
  testsShort: string;

  // Bench & Hand-Off (Milestone 2)
  benchQueueTab: string;
  readyHandOffTab: string;
  benchSearchPlaceholder: string;
  techInitialsLabel: string;
  techInitialsPlaceholder: string;
  noPendingOrders: string;
  noPendingInSection: string;
  noReadyOrders: string;
  waitingOnLabel: string;
  allDoneStatus: string;
  pendingStatus: string;
  doneStatus: string;
  completeStatus: string;
  onReadyBoardStatus: string;
  deliveredStatus: string;
  saveResultBtn: string;
  savePanelBtn: string;
  editBtn: string;
  allShortcutPrefix: string;
  enterNumericPlaceholder: string;
  enterValuePlaceholder: string;
  refRangeLabel: string;
  femaleRangeTag: string;
  panelProgressHint: string;
  panelFillAtLeastOne: string;
  orderCompleteBannerTitle: string;
  orderCompleteBannerSub: string;
  openReadyTabBtn: string;
  savedWaitingBanner: string;
  putOnReadyBoardBtn: string;
  markDeliveredBtn: string;
  editResultsBtn: string;
  doneEditingBtn: string;
  showDeliveredToday: string;
  hideDeliveredToday: string;
  deliveredCountLabel: string;
  copyPrintBtn: string;
  flagNormal: string;
  flagHigh: string;
  flagLow: string;
  flagReactive: string;
  flagInvalid: string;

  // Screen 3: Unified Copy & Print Card (Milestone 3)
  printCardTitle: string;
  layoutA4Label: string;
  layoutThermalLabel: string;
  copyTextBtn: string;
  copiedTextBtn: string;
  printNowBtn: string;
  defaultLabHeader: string;
  reportDateLabel: string;
  verifiedByLabel: string;
  colTest: string;
  colResult: string;
  colRefRange: string;
  colFlag: string;

  // Screen 4: Public Ready Board (Milestone 3)
  readyBoardHeadingAr: string;
  readyBoardHeadingEn: string;
  readyBoardSubAr: string;
  readyBoardSubEn: string;
  readyBoardEmptyAr: string;
  readyBoardEmptyEn: string;
  soundOnLabel: string;
  soundOffLabel: string;
  fullscreenLabel: string;
  exitBoardBtn: string;
  tapToCallHint: string;
  nowCallingLabel: string;
  privacyNumbersOnlyBadge: string;

  // Staff PIN Lock (Milestone 3)
  pinTitle: string;
  pinSubtitle: string;
  pinWrongError: string;
  pinClearBtn: string;
  pinDrawerTab: string;
  shiftDrawerTab: string;
  catalogDrawerTab: string;
  pinSettingsTitle: string;
  pinSettingsDesc: string;
  pinStatusEnabled: string;
  pinStatusDisabled: string;
  pinInputLabel: string;
  pinSaveBtn: string;
  pinDisableBtn: string;
  pinSavedToast: string;
  pinLockNowBtn: string;
  labNameLabel: string;
  labNamePlaceholder: string;
  labNameSaveBtn: string;

  // Cloud Sync & Staff Auth (Firebase)
  syncTitle: string;
  syncDesc: string;
  syncSudanReadyBadge: string;
  syncApiKeyLabel: string;
  syncFirebaseUrlLabel: string;
  syncFirebaseHint: string;
  syncLabIdLabel: string;
  syncStatusLocal: string;
  syncStatusAuthRequired: string;
  syncStatusConnected: string;
  syncStatusSyncing: string;
  syncStatusOffline: string;
  syncStatusError: string;
  syncQueuedSuffix: string;
  syncConnectBtn: string;
  syncTestingBtn: string;
  syncNowBtn: string;
  syncDisconnectBtn: string;
  syncLastSyncedLabel: string;
  syncRealtimeLive: string;
  syncRealtimePolling: string;
  syncPendingQueueLabel: string;
  staffAuthTitle: string;
  staffAuthDesc: string;
  staffEmailLabel: string;
  staffPasswordLabel: string;
  staffSignInBtn: string;
  staffSigningInBtn: string;
  staffSignOutBtn: string;
  staffSignedInAs: string;
  staffUidLabel: string;
  staffCopyUidBtn: string;
  staffCopiedUidBtn: string;
  staffAllowlistHint: string;
  dataMinimizationLabel: string;
  dataMinimizationDesc: string;

  // Shift Summary & CSV Export (Milestone 3)
  shiftSummaryTitle: string;
  shiftSummarySubtitle: string;
  kpiTotalPatients: string;
  kpiTotalRevenue: string;
  kpiPaidVsExempt: string;
  kpiTestsCompleted: string;
  statusBreakdownTitle: string;
  sectionVolumeTitle: string;
  exportCsvBtn: string;
  exportCsvHint: string;
  noOrdersToExport: string;

  // Catalog drawer
  catalogTitle: string;
  catalogSubtitle: string;
  addNewTest: string;
  resetDefaults: string;
  resetDefaultsConfirm: string;
  editTestTitle: string;
  newTestTitle: string;
  fieldId: string;
  fieldNameEn: string;
  fieldNameAr: string;
  fieldSection: string;
  fieldPriceSdg: string;
  fieldActive: string;
  fieldResultType: string;
  fieldPanelMode: string;
  fieldSubFields: string;
  fieldSubFieldsHint: string;
  fieldOptions: string;
  fieldOptionsHint: string;
  fieldRefMin: string;
  fieldRefMax: string;
  fieldRefMinF: string;
  fieldRefMaxF: string;
  fieldUnit: string;
  saveChanges: string;
  cancel: string;
  activeLabel: string;
  inactiveLabel: string;
}

export const TRANSLATIONS: Record<Language, Translations> = {
  en: {
    appName: 'LabFlow',
    offlineReady: 'Offline-First',
    todayLabel: 'Today',
    navCollection: 'Collection',
    navBench: 'Bench',
    navReadyBoard: 'Ready Board',
    catalogBtn: 'Settings',
    lockBtn: 'Lock',

    tabPriceCheck: 'Price Check',
    tabPaidCheckIn: 'Paid Check-In',
    priceCheckHint: 'Tap tests to sum SDG total for the paper slip. Nothing is saved.',
    paidCheckInHint: 'Select ONLY paid tests on the receipt, then mint daily Lab #.',
    zeroPersistenceBadge: 'No Save • No Lab #',

    searchTestsPlaceholder: 'Search test (e.g. CRP, CBC, hCG, سكر)...',
    allSections: 'All',
    showInactive: 'Show inactive',
    inactiveTag: 'Inactive',
    panelTag: 'Panel',
    noTestsFound: 'No matching tests found.',
    selectedCount: 'selected',
    clearSelection: 'Clear',
    proceedToCheckIn: 'Paid Check-In',
    estimatedTotal: 'Total for Slip',
    selectedTestsList: 'Selected Tests',
    lookAlikeHint: 'Verify QUAL vs QUANT price carefully',

    patientNameLabel: 'Patient Name',
    patientNamePlaceholder: 'Short name (e.g. Ahmed Ali)',
    ageLabel: 'Age',
    agePlaceholder: 'Yrs',
    sexLabel: 'Sex',
    sexMale: 'M',
    sexFemale: 'F',
    receiptNoLabel: 'Receipt #',
    receiptNoPlaceholder: 'Optional',
    exemptToggleLabel: 'Exempt / Emergency (طوارئ / معفى)',
    exemptBadge: 'EXEMPT',
    duplicateReceiptWarning: 'Receipt already used today on',
    assignNumberBtn: 'Assign Number',
    assigningBtn: 'Assigning...',
    validationNameRequired: 'Enter patient name first.',
    validationTestsRequired: 'Select at least one paid test.',

    labNumberAssignedTitle: 'Lab Number Assigned',
    writeOnSampleHint: 'Write this number on all tubes & slips:',
    sectionsInvolved: 'Sections',
    nextPatientBtn: 'Next Patient',
    paidAmountLabel: 'Paid',

    recentCheckInsTitle: "Today's Check-Ins",
    noCheckInsToday: 'No paid check-ins minted yet today.',
    testsShort: 'tests',

    benchQueueTab: 'Bench Queue',
    readyHandOffTab: 'Ready to Hand Out',
    benchSearchPlaceholder: 'Filter by #047 or patient name...',
    techInitialsLabel: 'Tech',
    techInitialsPlaceholder: 'Initials',
    noPendingOrders: 'All caught up! No pending samples waiting on the bench.',
    noPendingInSection: 'No pending samples in this section.',
    noReadyOrders: 'No completed orders waiting for hand-off yet.',
    waitingOnLabel: 'Waiting on',
    allDoneStatus: 'All tests done',
    pendingStatus: 'PENDING',
    doneStatus: 'DONE',
    completeStatus: 'COMPLETE',
    onReadyBoardStatus: 'ON READY BOARD',
    deliveredStatus: 'DELIVERED',
    saveResultBtn: 'Save',
    savePanelBtn: 'Save Panel',
    editBtn: 'Edit',
    allShortcutPrefix: 'All',
    enterNumericPlaceholder: 'Enter value',
    enterValuePlaceholder: 'Result...',
    refRangeLabel: 'Ref',
    femaleRangeTag: 'Female',
    panelProgressHint: 'Select each marker or tap 1-tap shortcut above',
    panelFillAtLeastOne: 'Enter at least one sub-field before saving.',
    orderCompleteBannerTitle: 'COMPLETE — Ready to Hand Out!',
    orderCompleteBannerSub: 'All sections finished for',
    openReadyTabBtn: 'Hand Out',
    savedWaitingBanner: 'Saved • Still waiting on:',
    putOnReadyBoardBtn: 'Put on Ready Board',
    markDeliveredBtn: 'Mark Delivered',
    editResultsBtn: 'Edit Results',
    doneEditingBtn: 'Done Editing',
    showDeliveredToday: 'Show Delivered Today',
    hideDeliveredToday: 'Hide Delivered',
    deliveredCountLabel: 'Delivered',
    copyPrintBtn: 'Copy / Print Card',
    flagNormal: 'NORMAL',
    flagHigh: 'HIGH',
    flagLow: 'LOW',
    flagReactive: 'REACTIVE',
    flagInvalid: 'INVALID',

    printCardTitle: 'Unified Result Card',
    layoutA4Label: 'A4 Compact',
    layoutThermalLabel: '58mm Thermal',
    copyTextBtn: 'Copy Text',
    copiedTextBtn: 'Copied!',
    printNowBtn: 'Print',
    defaultLabHeader: 'Umdawnban Teaching Hospital Laboratory',
    reportDateLabel: 'Date',
    verifiedByLabel: 'Tech',
    colTest: 'Test',
    colResult: 'Result',
    colRefRange: 'Ref. Range',
    colFlag: 'Flag',

    readyBoardHeadingAr: 'النتائج الجاهزة للاستلام',
    readyBoardHeadingEn: 'RESULTS READY FOR PICKUP',
    readyBoardSubAr: 'يرجى التوجه للشباك عند ظهور رقمك',
    readyBoardSubEn: 'Please proceed to the counter when your number appears',
    readyBoardEmptyAr: 'لا توجد نتائج جاهزة حالياً',
    readyBoardEmptyEn: 'No results currently on the Ready Board',
    soundOnLabel: 'Arabic Caller ON',
    soundOffLabel: 'Caller Muted',
    fullscreenLabel: 'Fullscreen',
    exitBoardBtn: 'Staff View',
    tapToCallHint: 'Tap any number to announce in Arabic',
    nowCallingLabel: 'Calling',
    privacyNumbersOnlyBadge: 'Numbers Only • Private Display',

    pinTitle: 'Staff PIN Required',
    pinSubtitle: 'Enter 4-digit PIN to access patient names & results',
    pinWrongError: 'Incorrect PIN. Try again.',
    pinClearBtn: 'Clear',
    pinDrawerTab: 'PIN & Lab',
    shiftDrawerTab: 'Shift & CSV',
    catalogDrawerTab: 'Catalog',
    pinSettingsTitle: '4-Digit Quick Screen Lock (Convenience Only)',
    pinSettingsDesc:
      'Local screen-lock convenience when leaving a phone on the Ready Board. Cloud security is enforced separately via Staff Login & Firebase UID Allowlist.',
    pinStatusEnabled: 'PIN Lock Active',
    pinStatusDisabled: 'PIN Lock Off',
    pinInputLabel: 'Set / Change 4-Digit PIN',
    pinSaveBtn: 'Save PIN',
    pinDisableBtn: 'Disable PIN',
    pinSavedToast: 'PIN updated',
    pinLockNowBtn: 'Lock App Now',
    labNameLabel: 'Hospital / Lab Header (for Print Card)',
    labNamePlaceholder: 'e.g. Umdawnban Teaching Hospital Lab',
    labNameSaveBtn: 'Save Header',

    syncTitle: 'Multi-Device Sync (Firebase Auth + RTDB)',
    syncDesc:
      'Locked-down hospital cloud sync. Only staff UIDs allowlisted in /allowed_staff can sync. Works 100% offline via IndexedDB queue.',
    syncSudanReadyBadge: 'UID Allowlisted',
    syncApiKeyLabel: 'Firebase Web API Key (Public Config)',
    syncFirebaseUrlLabel: 'Firebase Realtime Database URL',
    syncFirebaseHint:
      'Protected by firebase/database.rules.json (/allowed_staff UID allowlist) and isolated /ready_board node.',
    syncLabIdLabel: 'Lab Room / Branch ID',
    syncStatusLocal: 'Offline-First',
    syncStatusAuthRequired: 'Staff Login',
    syncStatusConnected: 'Synced',
    syncStatusSyncing: 'Syncing...',
    syncStatusOffline: 'Offline',
    syncStatusError: 'Sync Retry',
    syncQueuedSuffix: 'queued',
    syncConnectBtn: 'Save & Verify Config',
    syncTestingBtn: 'Verifying...',
    syncNowBtn: 'Sync Now',
    syncDisconnectBtn: 'Use Local Only',
    syncLastSyncedLabel: 'Last sync',
    syncRealtimeLive: 'Realtime Live',
    syncRealtimePolling: 'Auto-Retry Mode',
    syncPendingQueueLabel: 'Pending uploads',
    staffAuthTitle: 'Staff Login (Email & Password)',
    staffAuthDesc:
      'Sign in with an admin-provisioned hospital staff account. Public sign-up is disabled; your UID must be listed in /allowed_staff.',
    staffEmailLabel: 'Staff Email',
    staffPasswordLabel: 'Password',
    staffSignInBtn: 'Sign In to Sync',
    staffSigningInBtn: 'Signing in...',
    staffSignOutBtn: 'Sign Out',
    staffSignedInAs: 'Signed in as',
    staffUidLabel: 'Staff UID',
    staffCopyUidBtn: 'Copy UID',
    staffCopiedUidBtn: 'Copied!',
    staffAllowlistHint:
      'Admin step: Add /allowed_staff/<labId>/<UID>: true in Firebase Console -> Realtime Database.',
    dataMinimizationLabel: 'Data Minimization: Sync Lab # + Age/Sex Only',
    dataMinimizationDesc:
      'Keeps full patient names and receipt numbers local on the reception device/paper slip — never uploads patient names to Firebase.',

    shiftSummaryTitle: "Today's Shift Summary",
    shiftSummarySubtitle: 'Live local register totals & 1-tap CSV export for Excel.',
    kpiTotalPatients: 'Total Patients',
    kpiTotalRevenue: 'Total Collected',
    kpiPaidVsExempt: 'Paid / Exempt',
    kpiTestsCompleted: 'Tests Completed',
    statusBreakdownTitle: 'Order Status Breakdown',
    sectionVolumeTitle: 'Tests by Lab Section',
    exportCsvBtn: 'Export Daily Register CSV',
    exportCsvHint: 'UTF-8 with BOM — opens Arabic names cleanly in Excel & LibreOffice.',
    noOrdersToExport: 'No orders recorded today yet.',

    catalogTitle: 'Lab Settings & Catalog',
    catalogSubtitle: 'Prices, shift summary, CSV export & staff PIN (100% offline).',
    addNewTest: 'Add Test',
    resetDefaults: 'Reset 39 Defaults',
    resetDefaultsConfirm: 'Reset all tests and prices back to the 39 hospital defaults?',
    editTestTitle: 'Edit Test',
    newTestTitle: 'New Test',
    fieldId: 'Test ID (slug)',
    fieldNameEn: 'English Name',
    fieldNameAr: 'Arabic Name',
    fieldSection: 'Lab Section',
    fieldPriceSdg: 'Price (SDG)',
    fieldActive: 'Active in Collection',
    fieldResultType: 'Result Type',
    fieldPanelMode: 'Panel Mode',
    fieldSubFields: 'Panel Sub-Fields (comma separated)',
    fieldSubFieldsHint: 'e.g. HBsAg, Anti-HCV, HIV 1/2',
    fieldOptions: '1-Tap Options (comma separated)',
    fieldOptionsHint: 'e.g. Negative, Positive, Invalid',
    fieldRefMin: 'Ref Min (General / M)',
    fieldRefMax: 'Ref Max (General / M)',
    fieldRefMinF: 'Ref Min (Female)',
    fieldRefMaxF: 'Ref Max (Female)',
    fieldUnit: 'Unit',
    saveChanges: 'Save Test',
    cancel: 'Cancel',
    activeLabel: 'Active',
    inactiveLabel: 'Inactive'
  },
  ar: {
    appName: 'لاب فلو',
    offlineReady: 'يعمل بدون إنترنت',
    todayLabel: 'اليوم',
    navCollection: 'الاستقبال',
    navBench: 'المعمل',
    navReadyBoard: 'شاشة الجاهز',
    catalogBtn: 'الإعدادات',
    lockBtn: 'قفل',

    tabPriceCheck: 'حساب السعر',
    tabPaidCheckIn: 'تسجيل مدفوع',
    priceCheckHint: 'اضغط على الفحوصات لحساب المجموع بالجنيه وكتابته على الورقة. لا يتم حفظ شيء.',
    paidCheckInHint: 'اختر الفحوصات المدفوعة في الإيصال فقط ثم أصدر رقم المعمل اليومي.',
    zeroPersistenceBadge: 'حساب فقط • بدون رقم',

    searchTestsPlaceholder: 'ابحث عن فحص (CRP، صورة دم، سكر، ملاريا)...',
    allSections: 'الكل',
    showInactive: 'إظهار غير المتوفر',
    inactiveTag: 'غير متوفر',
    panelTag: 'حزمة',
    noTestsFound: 'لا توجد فحوصات مطابقة.',
    selectedCount: 'محدد',
    clearSelection: 'مسح',
    proceedToCheckIn: 'تسجيل مدفوع',
    estimatedTotal: 'إجمالي الإيصال',
    selectedTestsList: 'الفحوصات المختارة',
    lookAlikeHint: 'انتبه للفرق بين النوعي والكمي في السعر',

    patientNameLabel: 'اسم المريض',
    patientNamePlaceholder: 'الاسم المختصر (مثال: أحمد علي)',
    ageLabel: 'العمر',
    agePlaceholder: 'سنة',
    sexLabel: 'النوع',
    sexMale: 'ذكر',
    sexFemale: 'أنثى',
    receiptNoLabel: 'رقم الإيصال',
    receiptNoPlaceholder: 'اختياري',
    exemptToggleLabel: 'طوارئ / معفى من الدفع',
    exemptBadge: 'معفى / طوارئ',
    duplicateReceiptWarning: 'تم استخدام رقم الإيصال اليوم مسبقاً في',
    assignNumberBtn: 'إصدار رقم',
    assigningBtn: 'جارٍ الإصدار...',
    validationNameRequired: 'أدخل اسم المريض أولاً.',
    validationTestsRequired: 'اختر فحصاً مدفوعاً واحداً على الأقل.',

    labNumberAssignedTitle: 'تم إصدار رقم المعمل',
    writeOnSampleHint: 'اكتب هذا الرقم على العينات والأوراق:',
    sectionsInvolved: 'الأقسام',
    nextPatientBtn: 'المريض التالي',
    paidAmountLabel: 'المدفوع',

    recentCheckInsTitle: 'تسجيلات اليوم الأخيرة',
    noCheckInsToday: 'لم يتم إصدار أرقام معمل اليوم بعد.',
    testsShort: 'فحوصات',

    benchQueueTab: 'قائمة المعمل',
    readyHandOffTab: 'جاهز للتسليم',
    benchSearchPlaceholder: 'ابحث برقم المعمل #047 أو اسم المريض...',
    techInitialsLabel: 'الفني',
    techInitialsPlaceholder: 'الاسم',
    noPendingOrders: 'ممتاز! لا توجد عينات منتظرة في المعمل حالياً.',
    noPendingInSection: 'لا توجد عينات منتظرة في هذا القسم.',
    noReadyOrders: 'لا توجد نتائج مكتملة جاهزة للتسليم بعد.',
    waitingOnLabel: 'بانتظار',
    allDoneStatus: 'اكتملت الفحوصات',
    pendingStatus: 'قيد الانتظار',
    doneStatus: 'مكتمل',
    completeStatus: 'جاهز للمراجعة',
    onReadyBoardStatus: 'على شاشة الجاهز',
    deliveredStatus: 'تم التسليم',
    saveResultBtn: 'حفظ',
    savePanelBtn: 'حفظ الحزمة',
    editBtn: 'تعديل',
    allShortcutPrefix: 'الكل',
    enterNumericPlaceholder: 'أدخل القيمة',
    enterValuePlaceholder: 'النتيجة...',
    refRangeLabel: 'المدى',
    femaleRangeTag: 'إناث',
    panelProgressHint: 'اختر لكل مؤشر أو استخدم زر الاختصار السريع أعلاه',
    panelFillAtLeastOne: 'أدخل حقلاً واحداً على الأقل قبل الحفظ.',
    orderCompleteBannerTitle: 'مكتمل — جاهز للتسليم!',
    orderCompleteBannerSub: 'اكتملت جميع الأقسام للرقم',
    openReadyTabBtn: 'عرض للتسليم',
    savedWaitingBanner: 'تم الحفظ • ما زال بانتظار:',
    putOnReadyBoardBtn: 'عرض على شاشة الجاهز',
    markDeliveredBtn: 'تم التسليم',
    editResultsBtn: 'تعديل النتائج',
    doneEditingBtn: 'إنهاء التعديل',
    showDeliveredToday: 'إظهار المُسلّم اليوم',
    hideDeliveredToday: 'إخفاء المُسلّم',
    deliveredCountLabel: 'تم تسليمه',
    copyPrintBtn: 'نسخ / طباعة البطاقة',
    flagNormal: 'طبيعي',
    flagHigh: 'مرتفع H',
    flagLow: 'منخفض L',
    flagReactive: 'إيجابي / تفاعلي',
    flagInvalid: 'غير صالح',

    printCardTitle: 'بطاقة النتيجة الموحدة',
    layoutA4Label: 'A4 مضغوط',
    layoutThermalLabel: 'حراري 58mm',
    copyTextBtn: 'نسخ النص',
    copiedTextBtn: 'تم النسخ!',
    printNowBtn: 'طباعة',
    defaultLabHeader: 'معمل مستشفى أم ضوابان التعليمي',
    reportDateLabel: 'التاريخ',
    verifiedByLabel: 'الفني',
    colTest: 'الفحص',
    colResult: 'النتيجة',
    colRefRange: 'المدى الطبيعي',
    colFlag: 'الحالة',

    readyBoardHeadingAr: 'النتائج الجاهزة للاستلام',
    readyBoardHeadingEn: 'RESULTS READY FOR PICKUP',
    readyBoardSubAr: 'يرجى التوجه للشباك عند ظهور رقمك',
    readyBoardSubEn: 'Please proceed to the counter when your number appears',
    readyBoardEmptyAr: 'لا توجد نتائج جاهزة حالياً',
    readyBoardEmptyEn: 'No results currently on the Ready Board',
    soundOnLabel: 'النداء الصوتي مفعّل',
    soundOffLabel: 'النداء مكتوم',
    fullscreenLabel: 'ملء الشاشة',
    exitBoardBtn: 'شاشة الموظفين',
    tapToCallHint: 'اضغط على أي رقم لإعادة النداء الصوتي',
    nowCallingLabel: 'جارٍ النداء',
    privacyNumbersOnlyBadge: 'أرقام فقط • خصوصية المرضى',

    pinTitle: 'رمز الموظفين مطلوب',
    pinSubtitle: 'أدخل الرمز المكون من 4 أرقام للوصول لأسماء ونتائج المرضى',
    pinWrongError: 'الرمز غير صحيح، حاول مجدداً.',
    pinClearBtn: 'مسح',
    pinDrawerTab: 'القفل والمعمل',
    shiftDrawerTab: 'الوردية و CSV',
    catalogDrawerTab: 'القائمة',
    pinSettingsTitle: 'قفل الشاشة السريع (4 أرقام — للراحة فقط)',
    pinSettingsDesc:
      'قفل محلي سريع عند ترك الجهاز على شاشة الجاهز. حماية البيانات السحابية تتم عبر تسجيل دخول الموظفين وقائمة UID المصرّح بها.',
    pinStatusEnabled: 'القفل مفعّل',
    pinStatusDisabled: 'القفل غير مفعّل',
    pinInputLabel: 'تعيين / تغيير رمز من 4 أرقام',
    pinSaveBtn: 'حفظ الرمز',
    pinDisableBtn: 'إلغاء القفل',
    pinSavedToast: 'تم تحديث الرمز',
    pinLockNowBtn: 'قفل الشاشة الآن',
    labNameLabel: 'اسم المستشفى / المعمل (في بطاقة الطباعة)',
    labNamePlaceholder: 'مثال: معمل مستشفى أم ضوابان التعليمي',
    labNameSaveBtn: 'حفظ الاسم',

    syncTitle: 'المزامنة المؤمّنة (Firebase Auth + RTDB)',
    syncDesc:
      'مزامنة سحابية محمية للمعمل. يُسمح فقط لحسابات الموظفين المضافة في /allowed_staff بالمزامنة. يعمل 100% بدون إنترنت.',
    syncSudanReadyBadge: 'قائمة UID محمية',
    syncApiKeyLabel: 'مفتاح واجهة الويب (Firebase Web API Key)',
    syncFirebaseUrlLabel: 'رابط قاعدة بيانات Firebase Realtime',
    syncFirebaseHint:
      'محمي بقواعد firebase/database.rules.json (قائمة الموظفين /allowed_staff) ومسار /ready_board المعزول.',
    syncLabIdLabel: 'معرّف المعمل / الفرع',
    syncStatusLocal: 'محلي بدون إنترنت',
    syncStatusAuthRequired: 'تسجيل دخول',
    syncStatusConnected: 'متصل ومتزامن',
    syncStatusSyncing: 'جارٍ المزامنة...',
    syncStatusOffline: 'غير متصل',
    syncStatusError: 'إعادة المحاولة',
    syncQueuedSuffix: 'بالانتظار',
    syncConnectBtn: 'حفظ والتحقق من الإعدادات',
    syncTestingBtn: 'جارٍ التحقق...',
    syncNowBtn: 'مزامنة الآن',
    syncDisconnectBtn: 'إيقاف (محلي فقط)',
    syncLastSyncedLabel: 'آخر مزامنة',
    syncRealtimeLive: 'بث فوري مؤمّن',
    syncRealtimePolling: 'مزامنة تلقائية',
    syncPendingQueueLabel: 'عمليات بانتظار الرفع',
    staffAuthTitle: 'تسجيل دخول الموظفين (البريد وكلمة المرور)',
    staffAuthDesc:
      'سجّل الدخول بحساب موظف معتمد من مدير المعمل. التسجيل العام معطّل ويجب إدراج معرّف UID في /allowed_staff.',
    staffEmailLabel: 'البريد الإلكتروني للموظف',
    staffPasswordLabel: 'كلمة المرور',
    staffSignInBtn: 'تسجيل الدخول للمزامنة',
    staffSigningInBtn: 'جارٍ تسجيل الدخول...',
    staffSignOutBtn: 'تسجيل الخروج',
    staffSignedInAs: 'مسجّل الدخول باسم',
    staffUidLabel: 'معرّف UID',
    staffCopyUidBtn: 'نسخ UID',
    staffCopiedUidBtn: 'تم النسخ!',
    staffAllowlistHint:
      'خطوة المدير: أضف /allowed_staff/<labId>/<UID>: true في Firebase Console -> Realtime Database.',
    dataMinimizationLabel: 'تقليل البيانات: مزامنة رقم المعمل والعمر/النوع فقط',
    dataMinimizationDesc:
      'يبقي أسماء المرضى وأرقام الإيصالات محلياً على جهاز الاستقبال والورقة فقط — دون رفع الأسماء إلى السحابة.',

    shiftSummaryTitle: 'ملخص الوردية اليومية',
    shiftSummarySubtitle: 'إجماليات السجل المحلي وتصدير CSV بضغطة واحدة لبرنامج Excel.',
    kpiTotalPatients: 'إجمالي المرضى',
    kpiTotalRevenue: 'إجمالي التحصيل',
    kpiPaidVsExempt: 'مدفوع / معفى',
    kpiTestsCompleted: 'الفحوصات المكتملة',
    statusBreakdownTitle: 'توزيع حالات الطلبات',
    sectionVolumeTitle: 'الفحوصات حسب القسم',
    exportCsvBtn: 'تصدير السجل اليومي (CSV)',
    exportCsvHint: 'ترميز UTF-8 BOM — يفتح الأسماء العربية بوضوح في Excel.',
    noOrdersToExport: 'لا توجد طلبات مسجلة اليوم بعد.',

    catalogTitle: 'إعدادات المعمل والقائمة',
    catalogSubtitle: 'الأسعار، ملخص الوردية، تصدير CSV وقفل الموظفين (بدون إنترنت).',
    addNewTest: 'إضافة فحص',
    resetDefaults: 'استعادة 39 فحصاً',
    resetDefaultsConfirm: 'هل تريد إعادة جميع الفحوصات والأسعار للقائمة الافتراضية (39 فحصاً)؟',
    editTestTitle: 'تعديل فحص',
    newTestTitle: 'فحص جديد',
    fieldId: 'المعرف (ID)',
    fieldNameEn: 'الاسم بالإنجليزية',
    fieldNameAr: 'الاسم بالعربية',
    fieldSection: 'القسم',
    fieldPriceSdg: 'السعر (ج.س)',
    fieldActive: 'متوفر في الاستقبال',
    fieldResultType: 'نوع النتيجة',
    fieldPanelMode: 'نمط الحزمة',
    fieldSubFields: 'الحقول الفرعية (مفصولة بفاصلة)',
    fieldSubFieldsHint: 'مثال: HBsAg, Anti-HCV, HIV 1/2',
    fieldOptions: 'خيارات الضغطة الواحدة (مفصولة بفاصلة)',
    fieldOptionsHint: 'مثال: Negative, Positive, Invalid',
    fieldRefMin: 'الحد الأدنى (عام / ذكور)',
    fieldRefMax: 'الحد الأعلى (عام / ذكور)',
    fieldRefMinF: 'الحد الأدنى (إناث)',
    fieldRefMaxF: 'الحد الأعلى (إناث)',
    fieldUnit: 'الوحدة',
    saveChanges: 'حفظ الفحص',
    cancel: 'إلغاء',
    activeLabel: 'متوفر',
    inactiveLabel: 'متوقف'
  }
};
