# Servis360 Güvenlik Politikası

Servis360, bağımsız sanayi oto servisleri için müşteri, araç, iş emri, belge ve iletişim verisi işleyen bir SaaS'tır. Bu dosya; güvenlik açığı bildirimi, sorumlu açıklama ve temel güvenlik kurallarını tanımlar.

- Operasyonel güvenlik planı: [docs/security/guvenlik-yol-haritasi.md](docs/security/guvenlik-yol-haritasi.md)
- Olay müdahale planı: [docs/security/olay-mudahale-plani.md](docs/security/olay-mudahale-plani.md)
- KVKK ve sözleşme metinleri: [docs/legal/README.md](docs/legal/README.md)

> Bu dosya hukuki bir metin değildir. KVKK kapsamındaki başvurular için `[KVKK E-POSTA]` adresini kullanın. Güvenlik açığı bildirimi ile KVKK başvurusu aynı kanal değildir.

## Desteklenen sürümler

| Sürüm | Durum | Güvenlik düzeltmesi |
|---|---|---|
| Mevcut pilot sürümü (0.1.x) | Destekleniyor | Evet |
| 1.0 ve sonrası | Yayımlandığında desteklenecek | Evet |
| 0.1 öncesi deneme sürümleri | Desteklenmiyor | Hayır |

Güvenlik düzeltmeleri, tabloda “Destekleniyor” olarak işaretlenen sürümlere sağlanır. Üretimde eski bir sürüm çalıştırılıyorsa önce güncel sürüme geçin.

## Güvenlik açığı bildirimi

Bir güvenlik açığı bulduysanız lütfen kamuya açıklamadan önce bize ulaşın:

- **E-posta:** `[GÜVENLİK E-POSTA]`
- **Konu satırı:** `[SECURITY] Kısa başlık`
- **PGP:** `[PGP ANAHTAR PARMAK İZİ / BAĞLANTI]` (anahtar henüz yayımlanmadıysa bu satırı kaldırın)
- **İlk yanıt hedefi:** 2 iş günü
- **Triyaj hedefi:** 5 iş günü
- **Koordineli açıklama:** düzeltme yayımlandıktan sonra, azami 90 gün

Kritik bir açıkta daha hızlı iletişim kurmak için konu satırına `[ACİL]` ekleyin. Telefonla acil bildirim için `[ACİL İLETİŞİM / TELEFON]` numarasını kullanın; telefon yalnızca aktif bir sömürü veya veri sızıntısı şüphesi içindir.

### Bildirimde bulunurken şunları ekleyin

- Etkilenen URL, uç nokta veya bileşen.
- Açığın türü ve tahmini etkisi (ör. yetkisiz veri erişimi, hesap ele geçirme, hizmet kesintisi).
- Adım adım yeniden üretim talimatı; kullanılan hesaplar ve test verileri.
- İstek/yanıt örnekleri, ekran görüntüleri ve UTC zaman damgaları.
- Varsa ilgili log parçaları; **başka kiracıların veya gerçek müşterilerin kişisel verilerini maskeleyin**.
- Sizinle iletişim kurulabilecek güvenli bir kanal.

### Lütfen yapmayın

- Başka bir işletmenin (tenant) verisine erişmeyin, kopyalamayın veya değiştirmeyin.
- Veri silmeyin, dosya yüklemeyin, kalıcılık kurmayın, arka kapı bırakmayın.
- Hizmeti yavaşlatacak veya durduracak testler (DoS/DDoS, yoğun tarama) yapmayın.
- Sosyal mühendislik, oltalama, çalışan hesaplarını ele geçirme veya fiziksel erişim denemeleri yapmayın.
- Açığı kamuya açıklamadan, blog/sosyal medyada paylaşmadan veya üçüncü taraflarla paylaşmadan önce bize ulaşın.

İstemeden kişisel veriye eriştiyseniz hemen durun, eriştiğiniz veriyi kopyalamayın ve silin; bildiriminizde bunu açıkça belirtin.

### Kapsam

**Kapsam içi:**

> Aşağıdaki `erp.example.com` yalnızca örnektir; yayında gerçek üretim alan adıyla değiştirin.

- `erp.example.com` üzerindeki web uygulaması, PWA ve API.
- Kimlik doğrulama, oturum, yetkilendirme ve tenant izolasyonu.
- Portal davetleri, araç sahiplenme ve paylaşım akışları.
- Belge yükleme/indirme ve özel belge deposu.
- Abonelik, fatura ve ödeme webhook akışları.
- Platform yöneticisi paneli ve destek girişi.
- Repo içindeki dağıtım yapılandırmaları (`docker-compose.yml`, `deploy/`, `scripts/`).

**Kapsam dışı (bu politika kapsamındaki araştırma testleri için):**

- Üçüncü taraf sağlayıcıların (barındırma, DNS, e-posta, ödeme) kendi altyapıları.
- Fiziksel güvenlik, çalışan cihazları ve sosyal mühendislik.
- Spam, otomatik tarayıcı çıktısı veya kanıtsız “eksik başlık” bildirimleri.
- Sadece hizmet dışı bırakmayı amaçlayan testler.
- Eski ve desteklenmeyen sürümler.

### Güvenli liman

İyi niyetle, bu politikaya uygun ve makul ölçüde hareket eden araştırmacılara karşı yasal işlem başlatmayacağız. Bu taahhüt; üçüncü tarafların haklarını, kişisel verileri veya hizmeti koruma yükümlülüklerimizi ortadan kaldırmaz. Araştırma sırasında bir açığı istismar etmekten kaçının; yalnızca açığı kanıtlamak için gereken minimum testi yapın.

## Sırların ve müşteri verisinin korunması

- `.env`, `data/keys`, `data/documents` ve yedekler asla git'e eklenmez; `.gitignore` bu dosyaları kapsar.
- Üretim sırları yalnızca sunucuda, dosya izinleri kısıtlı (`chmod 600`) bir ortam dosyasında veya Docker secret/secret manager içinde tutulur.
- `PLATFORM_OWNER_PASSWORD` ilk kurulumdan sonra `.env` dosyasından kaldırılır.
- Parola, oturum çerezi, API anahtarı, webhook sırrı ve Data Protection anahtarları log'a yazılmaz.
- Bir sır sızdıysa yalnızca dosyadan silmek yetmez; ilgili sırrı derhal döndürün (rotate), açık oturumları kapatın ve olay müdahale planını başlatın.
- Müşteri verisiyle test yapılacaksa gerçek veri yerine sentetik veri kullanın; zorunluysa veriyi maskeleyin ve test sonrası silin.

## Güvenli geliştirme kuralları

- Her değişiklikte yetkilendirme, tenant izolasyonu ve girdi doğrulaması gözden geçirilir.
- Yeni uç noktalar varsayılan olarak kimlik doğrulama ve yetki gerektirir; `AllowAnonymous` yalnızca bilinçli istisnalarda kullanılır.
- Veritabanı sorgularında ham SQL'den kaçınılır; zorunluysa parametre kullanılır.
- Kullanıcı girdisiyle dosya yolu, URL veya HTML oluşturulmaz.
- Bağımlılıklar güncel tutulur; kritik CVE'ler için 7 gün, yüksek CVE'ler için 30 gün içinde düzeltme hedeflenir.
- Üretim verisiyle çalışan komutlar önce yedek alınarak ve mümkünse staging'de denenerek çalıştırılır.

## İletişim ve gizlilik

Güvenlik bildirimleri, aksi kararlaştırılmadıkça gizli tutulur. Bildiriminizdeki kişisel veriler yalnızca açığı değerlendirmek ve sizinle iletişim kurmak için işlenir; KVKK aydınlatma metni kapsamında işlenir. Bildirim kayıtları, olay kapanana kadar ve yasal saklama süresi boyunca tutulur.

---

**Belge sürümü:** 1.0 taslak  
**Son güncelleme:** 3 Aralık 2026  
**Gözden geçirme:** Yılda en az bir kez veya önemli bir mimari değişiklikte
