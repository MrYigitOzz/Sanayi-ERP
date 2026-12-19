/** Turkish labels and workflow constants shared by the UI components. */

export const statusLabels: Record<string, string> = { Received: 'Kabul edildi', Diagnosis: 'Arıza tespiti', AwaitingApproval: 'Onay bekliyor', Approved: 'Onaylandı', InProgress: 'İşlemde', QualityCheck: 'Kalite kontrolü', Completed: 'Tamamlandı', Delivered: 'Teslim edildi', Cancelled: 'İptal edildi' }
export const changeFieldLabels: Record<string, string> = { LineAdded: 'Kalem eklendi', LineUpdated: 'Kalem güncellendi', LineDeleted: 'Kalem silindi', Mileage: 'Kilometre güncellendi', CustomerComplaint: 'Müşteri şikâyeti güncellendi', DamageNotes: 'Hasar / kabul notu güncellendi', InternalNotes: 'Servis içi not güncellendi', AssignedUser: 'Usta ataması güncellendi' }
export const documentCategoryLabels: Record<string, string> = {
  VehiclePhoto: 'Araç fotoğrafı',
  Estimate: 'Teklif',
  Report: 'Servis raporu',
  Other: 'Diğer',
  AfterServicePhoto: 'İşlem sonrası fotoğraf',
  AfterServiceReport: 'İşlem sonrası rapor',
  AfterServiceOther: 'İşlem sonrası belge',
}
export const diagnosisOutcomeLabels: Record<string, string> = { Found: 'Arıza bulundu', NotFound: 'Arıza bulunamadı ama nedeni var', NoFault: 'Arıza yok' }
export const activityTypeLabels: Record<string, string> = { WorkPerformed: 'Yapılan işlem', PartReplaced: 'Değişen parça', Finding: 'Tespit', Note: 'Not', FollowUp: 'Sonraki bakım' }
export const workOrderFlow = ['Received', 'Diagnosis', 'AwaitingApproval', 'Approved', 'InProgress', 'QualityCheck', 'Completed', 'Delivered']
export const workOrderNext: Record<string, string[]> = {
  Received: ['Diagnosis', 'Cancelled'],
  Diagnosis: ['AwaitingApproval', 'Cancelled'],
  AwaitingApproval: ['Cancelled'],
  Approved: ['InProgress', 'Cancelled'],
  InProgress: ['QualityCheck'],
  QualityCheck: ['InProgress', 'Completed'],
  Completed: ['Delivered'],
}
export const workOrderStepHints: Record<string, string> = {
  Received: 'Araç kabulü tamamlandı. Arıza tespitine geçerek kontrollere başlayın.',
  Diagnosis: 'Arıza tespitini kaydedin. Ardından fiyatlı iş listesini müşteri onayına gönderin.',
  AwaitingApproval: 'Müşteri onayı alınmadan işleme başlanamaz. Portal onayı veya yetkili kişinin kayıtlı onayı gerekir.',
  Approved: 'Müşteri onayı alındı. Stok parçaları hazırsa işleme başlayın.',
  InProgress: 'İşlem sürüyor. Yapılan işleri, değişen parçaları ve notları servis günlüğüne ekleyin.',
  QualityCheck: 'Teslim öncesi kalite kontrol listesindeki beş maddeyi tamamlayın.',
  Completed: 'İş tamamlandı. Araç teslim edildiğinde iş tutarı gelir kayıtlarına otomatik işlenir.',
  Delivered: 'Araç teslim edildi ve iş emri kapatıldı.',
  Cancelled: 'Bu iş emri iptal edildi. Gerekirse yeni bir iş emri oluşturun.',
}
export const appointmentWeekdays = [{ value: 1, label: 'Pazartesi' }, { value: 2, label: 'Salı' }, { value: 3, label: 'Çarşamba' }, { value: 4, label: 'Perşembe' }, { value: 5, label: 'Cuma' }, { value: 6, label: 'Cumartesi' }, { value: 7, label: 'Pazar' }]
export const planFeatureLabels: Record<string, string> = {
  workOrders: 'İş emirleri', customers: 'Müşteri ve araçlar', inventory: 'Stok yönetimi', appointments: 'Randevular',
  finance: 'Gelir ve gider', team: 'Ekip yönetimi', portal: 'Araç sahibi portalı', reports: 'Gelişmiş raporlar',
  multiBranch: 'Çoklu şube (yakında)', prioritySupport: 'Öncelikli destek (yakında)',
}
export const roleLabels: Record<string, string> = { Owner: 'İşletme sahibi', Manager: 'Yönetici', Advisor: 'Servis danışmanı', Technician: 'Teknisyen', Accountant: 'Muhasebe' }
export const jobTitleLabels: Record<string, string> = { Intern: 'Stajyer', Apprentice: 'Çırak', Journeyman: 'Kalfa', Mechanic: 'Oto mekanik ustası', AutoElectrician: 'Oto elektrik ustası', BodyTechnician: 'Kaporta ustası', Painter: 'Boya ustası', TireTechnician: 'Lastik / ön düzen ustası', DiagnosticTechnician: 'Diagnostik ustası', PartsWarehouse: 'Depo / yedek parça sorumlusu', ServiceAdvisor: 'Servis danışmanı', ServiceManager: 'Servis yöneticisi', Accountant: 'Muhasebe personeli' }
