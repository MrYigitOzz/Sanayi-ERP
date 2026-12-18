# KVKK veri sahibi talepleri

Bu rehber, servis işletmesinin kendi müşterilerinden gelen **veri erişimi/dışa
aktarma** ve **silme/anonimleştirme** taleplerinin Servis360 üzerinde nasıl
yürütüleceğini anlatır. Servis işletmesi, müşteri ve iş emri verileri bakımından
veri sorumlusudur; Servis360 veri işleyen olarak bu akışı sağlar.

> Bu doküman operasyonel bir yöntem sunar; hukuki danışmanlık yerine geçmez.
> Silme talebinin kapsamı, yasal saklama istisnaları ve müşteriye verilecek yanıt
> işletmenin kendi KVKK sorumlusu/avukatı tarafından değerlendirilmelidir.

## 1. Yetki ve ekran

Müşteri listesinde ilgili satırdaki **KVKK** düğmesi veri işlemleri penceresini
açar.

| İşlem | API | Yetki |
|-------|-----|-------|
| Veri özetini indir | `GET /api/v1/customers/{id}/privacy/export` | İşletme sahibi veya yönetici (`Manager`) |
| Anonimleştir | `POST /api/v1/customers/{id}/privacy/anonymize` | Yalnızca işletme sahibi (`Owner`) |

Her iki işlem de kiracı (tenant) kapsamındadır; başka işletmenin müşterisi
kimliğiyle çağrılırsa `404` döner. Yazma isteği çift gönderimli CSRF başlığı
(`X-CSRF-Token`) gerektirir. Hassas işlemler için ayrı hız sınırı uygulanır
(10 istek/dakika/IP).

## 2. Veri özeti (dışa aktarma)

**Veri özetini indir (JSON)** düğmesi, müşteri kartına bağlı aşağıdaki verileri
tek bir JSON dosyasında toplar:

- Müşteri kimlik ve iletişim bilgileri, notlar, oluşturulma ve anonimleştirme zamanı.
- Müşteriye bağlı araçlar (plaka, VIN, marka, model, model yılı).
- İş emirleri; müşteri şikâyeti, hasar/kabul notu, servis içi not, kalemler,
  teşhisler, servis günlüğü, kalite kontrol, durum geçmişi ve belge **listesi**.
- Randevular, portal davetleri (e-posta ve tarihler; token özeti hariç),
  paylaşılan servis geçmişi kayıtları.
- Müşteri ve iş emirleriyle ilgili denetim kayıtları.
- Yasal saklama açıklaması.

Dosyaya **belge içerikleri eklenmez**; yalnızca belge adı, türü, boyutu ve
indirme yolu yer alır. Belge dosyaları yetkili kullanıcı tarafından iş emri
ekranından indirilir. Depolama anahtarları ve portal davet token özetleri dışa
aktarılmaz.

Dışa aktarma işlemi `Customer / DataExport` alanıyla denetim kaydına yazılır.
İndirilen dosya kişisel veri içerdiği için işletme dışına gönderilmeden önce
şifreli kanal kullanılmalı; e-posta eki yerine güvenli paylaşım tercih
edilmelidir.

## 3. Anonimleştirme

İşletme sahibi, talebin gerekçesini yazar; yasal saklama bilgisini onaylar ve
**ANONİMLEŞTİR** yazarak işlemi başlatır. İşlem geri alınamaz.

| Veri | İşlem |
|------|-------|
| Müşteri adı/soyadı | `Anonim Müşteri` olarak değiştirilir |
| Firma, telefon, e-posta, müşteri notu | Silinir (`NULL`) |
| Portal davetleri | Silinir; davet bağlantıları geçersiz olur |
| Portal araç sahipliği | Müşterinin e-postasıyla eşleşen kullanıcıların bağlı araç erişimi sonlandırılır |
| Servis geçmişi izinleri | İlgili araçlar için verilmiş izinler iptal edilir |
| İş emri serbest metinleri | Müşteri adı, telefonu, e-postası ve firma adı `[gizlendi]` ile değiştirilir |
| Teşhis, servis günlüğü, kalite kontrol, durum notları | Aynı şekilde kimlik bilgileri gizlenir |
| Belge dosya adları | Kimlik bilgileri gizlenir; **belge içeriği korunur** |
| Kasa/finans açıklamaları | Kimlik bilgileri gizlenir; tutar ve muhasebe kaydı korunur |
| Randevular | Gerekçe gizlenir; gelecekteki randevular iptal edilir |
| E-posta kuyruğu | Alıcı ve içerik anonimleştirilir, durum `Cancelled` olur |
| Denetim kayıtları | Kayıt ve alan/zaman bilgisi korunur; eski/yeni değerlerdeki kimlik bilgileri gizlenir |

### Korunan kayıtlar

Aşağıdaki kayıtlar yasal saklama yükümlülüğü nedeniyle **silinmez**:

- İş emirleri ve servis geçmişi (son işlemden itibaren 10 yıl).
- Kasa, gelir-gider, fatura ve muhasebe kayıtları (10 yıl).
- Servis belgeleri ve fotoğraflar (10 yıl veya yasal engel yoksa silme).
- Denetim kayıtları (genel 2 yıl; ticari/finansal 10 yıl).
- Araç kaydı: plaka/VIN işletmeler arası ortak küresel kayıttır, bu nedenle
  silinmez. Müşteriyle bağlantı anonim müşteri kartı üzerinden korunur.

Anonimleştirme, **canlı veritabanındaki** kayıtları değiştirir. Yedek kopyalar
yedek döngüsüne göre en geç **90 gün** içinde temizlenir; bu süre boyunca eski
bir yedekten geri dönüş yapılırsa anonimleştirme kaybolabilir. Felaket
kurtarma sonrasında, açık KVKK silme talepleri operasyon kaydından kontrol
edilip yeniden uygulanmalıdır. Bu nedenle talepleri yalnızca uygulama içi
denetim kaydına değil, işletmenin destek/talep sistemine de kaydedin.

## 4. Denetim ve kanıt

Anonimleştirme işlemi `Customer / Anonymization` alanıyla; dışa aktarma
`Customer / DataExport` alanıyla `AuditEvents` tablosuna yazılır. Kayıtta
işletme, kullanıcı, zaman, işlem özeti ve talep gerekçesi bulunur. Yeni denetim
kaydı müşterinin adını, telefonunu veya e-postasını içermez.

Silme talebine verilecek yanıt için şunlar saklanmalıdır:

1. Talebin geldiği kanal, tarih ve talep sahibinin kimliği (ayrı talep dosyasında).
2. Uygulama öncesi indirilen veri özeti (gerekiyorsa).
3. Anonimleştirme denetim kaydının ekran görüntüsü veya dışa aktarımı.
4. Yasal saklama nedeniyle korunan kayıtların gerekçesi.

## 5. Sık hatalar

- **Müşteri adına göre arama sonuç vermiyor:** Anonimleştirmeden sonra kart
  `Anonim Müşteri` olarak görünür. İş emri numarası veya plaka ile arayın.
- **Portal hâlâ açık:** Araç sahipliği sonlandırılmış olsa da portal hesabı
  platform hesabıdır ve işletme tarafından silinmez. Portal kullanıcısı kendi
  hesabının silinmesini Servis360 üzerinden talep etmelidir. Araç erişimi
  anonimleştirme sonrası reddedilir.
- **Belge hâlâ indirilebiliyor:** Belgeler yasal saklama kapsamında korunur.
  Erişim yalnızca yetkili işletme kullanıcılarıyla sınırlıdır; portal erişimi
  kapatılır.
- **Aynı talep ikinci kez gönderildi:** API `409` döner ve mevcut anonimleştirme
  zamanını bildirir; ikinci bir kayıt oluşturulmaz.
- **Anonim kartı düzenlemek veya portal daveti göndermek:** Anonimleştirilmiş
  müşteri kartı değiştirilemez ve bu karta yeni portal daveti oluşturulamaz
  (`409`). Aynı kişi yeniden servis alacaksa yeni bir müşteri kartı açın; eski
  kart yasal saklama kapsamındaki geçmişi anonim olarak taşımaya devam eder.
