# Servis360 Güvenlik Yol Haritası

> **Durum:** 10 Aralık 2026 itibarıyla mevcut kod ve dağıtım yapılandırmasına göre güncellenmiştir.
> **Kapsam:** API, web/PWA, PostgreSQL, belge deposu, Docker dağıtımı, yedekleme, platform yönetimi ve destek erişimi.
> **İlgili belgeler:** [Güvenlik politikası](../../SECURITY.md), [Olay müdahale planı](./olay-mudahale-plani.md), [Hukuki metinler](../legal/README.md).

Bu belge bir uygulama taahhüdü değil, önceliklendirilmiş bir yol haritasıdır. Bir madde ancak kanıtıyla kapatılır: test sonucu, komut çıktısı, ekran görüntüsü, yedek geri yükleme tutanağı veya imzalı kontrol listesi. Belgede geçen süreler tek geliştiricili küçük bir ekip için tahminidir; ekip büyüklüğüne göre güncellenmelidir.

## 1. Yönetici özeti

Servis360'ın temeli iyi: çerez tabanlı oturum, `PasswordHasher`, 12 karakter parola alt sınırı, giriş hız sınırı, CORS allowlist, yazma isteklerinde origin kontrolü, denetim kayıtları, özel belge deposu, HMAC imzalı ödeme webhook'u ve varsayılan olarak yerel/özel ağla sınırlı platform yöneticisi girişi var. Bunlar küçük bir SaaS için anlamlı başlangıç kontrolleridir.

Ancak bugünkü haliyle üretimde çok kiracılı kişisel veri işlemek için yeterli değil. En büyük riskler:

| # | Risk | Neden kritik? | Bugünkü durum |
|---|---|---|---|
| 1 | **Platform yöneticisi hesabının ele geçirilmesi** | Tek hesapla tüm işletmelerin verisine ve parola kasasına erişilebilir. | TOTP MFA zorunlu; giriş yerel/özel ağla sınırlı. Kalan risk: kurtarma/sıfırlama süreci ve destek erişiminin süre/onay kontrolü. |
| 2 | **Kiracılar arası veri sızıntısı** | Bir servisin müşteri/araç/iş emri verisi başka servise görünürse KVKK ihlali ve ticari güven kaybı olur. | İzolasyon uygulama katmanındaki filtre ve manuel `TenantId` kontrollerine bağlı; `IgnoreQueryFilters` yaygın, RLS ve negatif test yok. |
| 3 | **Yedeklerin kaybı, çalınması veya fidye ile şifrelenmesi** | Veri kaybı geri dönüşsüz olabilir; yedeklerde parola kasası şifreli metni ve anahtarlar da var. | `scripts/backup.sh` şifreli arşiv, SHA-256 ve rclone ile offsite kopya üretiyor; `restore-test.sh` geçici DB'ye geri yükleme provası yapıyor. Zamanlama, saklama ve offsite yapılandırması kuruluma bağlı. |
| 4 | **Parola kasası ve Data Protection anahtarlarının birlikte çalınması** | Kasada geri döndürülebilir parolalar var; anahtar halkası diskte ve yedekte. | Kasa varsayılan olarak kapalı (`ALLOW_PASSWORD_REVEAL=false`); anahtarlar hâlâ dosyada, KMS/zarf şifreleme yok. |
| 5 | **Saldırının fark edilmemesi** | Log ve alarm yoksa ihlal haftalar sonra öğrenilir; KVKK'da 72 saatlik bildirim kaçırılır. | İstek logları, `X-Request-Id` korelasyonu ve `/api/v1/health/ready` var; merkezi toplama, metrik ve alarm yok. |
| 6 | **Destek erişiminin kötüye kullanılması** | Platform yöneticisi işletme kullanıcısı gibi oturum açabiliyor ve parola görebiliyor. | Denetim kaydı var; parola görüntüleme varsayılan kapalı; destek talebi, işletme onayı, süre sınırı ve çift onay yok. |

**İlk 10 günde kapatılması gerekenler:**

1. Sunucu, SSH, güvenlik duvarı ve yönetici erişimini sertleştirin; platform yöneticisi girişini VPN/IP allowlist arkasına alın.
2. Hosting, DNS, e-posta, git ve domain hesaplarında MFA'yı açın; uygulama MFA'sını ilk geliştirme işi yapın.
3. Yedekleri şifreleyip offsite/immutable kopya oluşturun ve bir kez gerçekten geri yükleyin.
4. Merkezi log + minimum alarm setini kurun; yedek için "ölü adam" alarmı ekleyin.
5. CSP, CSRF token, genel hız sınırı ve hesap kilitleme ekleyin.
6. İki kiracılı negatif izolasyon testlerini yazın; `IgnoreQueryFilters` çağrılarını tek tek gerekçelendirin.
7. Olay müdahale planındaki kişileri, telefonları ve KVKK bildirim akışını doldurun; bir masa başı tatbikat yapın.

**Sprint 1 durumu (09.12.2026):** Uygulama MFA'sı (TOTP + kurtarma kodları), hesap kilitleme, CSRF token'ı, parola görüntülemenin varsayılan kapatılması, şifreli yedek/geri yükleme betikleri, hazırlık sağlık ucu, istek logları ve CI tamamlandı.

**Sprint 2 durumu (10.12.2026):** CSP ve nginx güvenlik başlıkları, genel API hız sınırı (varsayılan 300 istek/dk/IP; sağlık uçları muaf), yalnızca Compose ağına güvenen forwarded-header yapılandırması, JSON log seçeneği, Loki/Promtail/Grafana log stack'i, 5 dakikalık ops-check + webhook alarmı, yedek zamanlama/logrotate kurulum betiği, yedek başarı işareti ve iki kiracılı negatif izolasyon testleri (5 test) tamamlandı. Kalan işler üretim ortamına özgüdür: `setup-production-ops.sh` çalıştırılacak, rclone/webhook kimlik bilgileri girilecek, canlı yedek + geri yükleme provası tutanakla kapatılacak.

**Başarı tanımı:** Platform yöneticisi ve işletme sahibi hesaplarının %100'ü MFA'lı; son 30 günün yedeklerinin %100'ü başarılı ve son geri yükleme testi geçmiş; kritik açık sayısı sıfır; iki kiracılı izolasyon testleri yeşil; bir olay tatbikatı tamamlanmış; ortalama alarm fark etme süresi 15 dakikanın altında.

## 2. Kapsam, varsayımlar ve yöntem

### 2.1 Kapsam

- ASP.NET Core API (`src/SanayiOtoServis.Api`), React/Vite PWA (`web/`), PostgreSQL, yerel belge deposu.
- Docker Compose dağıtımı, host nginx TLS sonlandırma, `deploy/` ve `scripts/` dosyaları.
- Platform yöneticisi paneli, destek girişi, parola kasası, portal davetleri, ödeme webhook'u ve yedekleme.
- KVKK kapsamında kişisel veri işleme, saklama ve ihlal bildirimi ile ilgili teknik kontroller.

### 2.2 Kapsam dışı

- Barındırma sağlayıcısının fiziksel güvenliği, ağ omurgası ve hipervizör güvenliği.
- Ödeme kuruluşunun, SMTP sağlayıcısının ve DNS sağlayıcısının iç kontrolleri; bunlar tedarikçi yönetimi kapsamında değerlendirilir.
- Müşteri işletmelerin kendi çalışan cihazları ve yerel ağları.
- Hukuki görüş; bu belge teknik ve operasyonel kontrolleri tanımlar, hukuki metinlerin yerine geçmez.

### 2.3 Varsayımlar

- Tek API örneği, tek PostgreSQL, yerel disk belge deposu ve Docker Compose kullanılıyor.
- Küçük ekip; 7/24 SOC veya ayrı bir güvenlik ekibi yok.
- Servis işletmesi müşteri/araç/iş emri verisinde veri sorumlusu, Servis360 veri işleyen; platform kendi hesapları, faturalama, güvenlik/denetim ve destek kayıtlarında veri sorumlusu.
- Ödeme sağlayıcısı henüz yapılandırılmamış olabilir; webhook sırrı boşsa uç 503 döner.
- Hukuki metinlerdeki saklama süreleri (ticari/finansal 10 yıl, erişim logları 1 yıl, denetim 2 yıl, yedek 30 gün/12 ay, silme 30 gün/90 gün) esas alınır.

### 2.4 Durum göstergeleri

| Gösterge | Anlam |
|---|---|
| ✅ | Var ve yeterli |
| 🟡 | Kısmi; iyileştirme gerekir |
| ❌ | Yok |
| 🎯 | Planlanan hedef |

### 2.5 Yöntem

- Kod ve yapılandırma incelemesi: `Program.cs`, `AuthEndpoints.cs`, `AccountSecurity.cs`, `PlatformEndpoints.cs`, `DocumentStorage.cs`, `BillingWorker.cs`, `AppDbContext.cs`, `docker-compose.yml`, `deploy/`, `scripts/`.
- Tehdit modelleme: varlıklar, aktörler, saldırı senaryoları, mevcut kırılma noktaları.
- Kontrol eşlemesi: OWASP Top 10, OWASP ASVS 4.0/5.0, CIS Benchmarks, NIST CSF 2.0 ve KVKK gereksinimleri.
- Önceliklendirme: risk azaltma etkisi / uygulama eforu; P0 (48 saat), P1 (1-4 hafta), P2 (1-3 ay).

## 3. Varlıklar ve tehdit modeli

### 3.1 Varlıklar

| Varlık | Nerede | Gizlilik | Bütünlük | Erişilebilirlik |
|---|---|---|---|---|
| Müşteri, araç, iş emri, randevu, stok ve finans verisi | PostgreSQL | Yüksek | Yüksek | Orta |
| Servis belgeleri ve araç fotoğrafları | `data/documents` | Yüksek | Yüksek | Orta |
| Portal hesapları ve araç sahipliği | `Users`, `VehicleOwnerships` | Yüksek | Yüksek | Orta |
| Parola kasası | `AccountPasswordSecrets` + `data/keys` | Kritik | Yüksek | Orta |
| Platform yöneticisi oturumu | `Users` + çerez | Kritik | Kritik | Yüksek |
| Faturalama ve ödeme kayıtları | PostgreSQL + webhook | Yüksek | Yüksek | Orta |
| Denetim kayıtları | `AuditEvents` | Yüksek | Kritik | Orta |
| Yedekler | `backups/`, offsite | Kritik | Kritik | Yüksek |
| Kaynak kodu ve sırlar | Git, `.env`, Data Protection | Yüksek | Yüksek | Orta |
| Hizmet sürekliliği | VPS, nginx, API, DB | Orta | Orta | Yüksek |

### 3.2 Aktörler

- **Fırsatçı botlar ve tarayıcılar:** Sürekli port, zafiyet ve giriş taraması yapar.
- **Kimlik bilgisi doldurma (credential stuffing) çeteleri:** Sızdırılmış e-posta/parola listelerini dener.
- **Kötü niyetli kiracı:** Kendi hesabıyla başka kiracının verisine erişmeye çalışır.
- **İçeriden tehdit:** Platform desteği, eski çalışan veya yüksek yetkili kullanıcı.
- **Fidye yazılımı aktörü:** Sunucuya sızar, yedekleri ve diskleri şifreler.
- **Tedarik zinciri saldırganı:** Bağımlılık, container imajı veya CI üzerinden kod çalıştırır.
- **Bulut/barındırma hesabı ele geçiren:** VPS paneline, DNS'e veya yedeğe erişir.
- **Fiziksel/cihaz kaybı:** Yönetici dizüstü bilgisayarı veya telefonu çalınır.

### 3.3 Öncelikli saldırı senaryoları

| Senaryo | Etki | Olasılık | Mevcut kırılma noktası | Öncelik |
|---|---|---|---|---|
| Platform yöneticisi parolasının ele geçirilmesi | Tüm kiracılar, parola kasası, faturalama | Orta | TOTP MFA zorunlu; yerel/özel ağ koruması ağ katmanına bağlı; kurtarma süreci iki kişi onaylı değil | Yüksek |
| İşletme sahibi/çalışan hesabının ele geçirilmesi | Tek kiracıda veri ve işlem yetkisi | Yüksek | Sahip/yönetici MFA'lı ve hesap kilidi var; teknisyen/portal MFA'sı isteğe bağlı | Yüksek |
| Kiracılar arası IDOR | Tüm kiracıların verisi | Orta | Uygulama filtreleri + 70'ten fazla `IgnoreQueryFilters`; RLS yok | Kritik |
| Yedeklerin çalınması/silinmesi | Tüm veri, fidye | Orta | Şifreli arşiv + offsite opsiyonu var; depo immutable değil, zamanlama/alarm kuruluma bağlı | Yüksek |
| Parola kasası + anahtar halkasının çalınması | Hesapların açık parolaları | Orta | Anahtarlar diskte; KMS/zarf şifreleme yok | Kritik |
| Zararlı belge yükleme | Çalışan cihazına kötü amaçlı yazılım | Orta | İmza kontrolü var; AV, görsel yeniden kodlama, karantina yok | Orta |
| Ödeme webhook sahteciliği/tekrarı | Ücretsiz abonelik, fatura manipülasyonu | Düşük/Orta | HMAC var; timestamp, tutar/para birimi ve IP kontrolü yok | Orta |
| Fidye yazılımı | Hizmet kesintisi, veri kaybı | Orta | Merkezi izleme, FIM/EDR, offsite yedek yok | Yüksek |
| Tedarik zinciri | RCE, veri sızıntısı | Düşük/Orta | CI, bağımlılık taraması, imaj pinleme yok | Orta |
| DDoS | Hizmet kesintisi | Orta | WAF/CDN ve edge hız sınırı yok | Orta |
| Destek erişiminin kötüye kullanımı | Gizlilik ihlali, güven kaybı | Orta | Denetim var; talep/onay/süre bağlantısı yok | Yüksek |
| Yönetici dizüstü/telefon kaybı | Oturum çalma, veri erişimi | Orta | 14 günlük kayan oturum; cihaz sertleştirme politikası yok | Yüksek |

> Risk kabulü yazılı olmalıdır. Kabul edilen her risk için risk sahibi, gerekçe, son geçerlilik tarihi ve telafi edici kontrol tanımlanır.

## 4. Mevcut durum değerlendirmesi

### 4.1 Kontrol envanteri

| Alan | Durum | Mevcut | Boşluk |
|---|---|---|---|
| TLS / HSTS | 🟡 | `deploy/host-nginx-https.conf.example` içinde TLS 1.2/1.3, HSTS ve temel başlıklar var. | Otomatik kurulum, sertifika yenileme izleme ve zorunlu yönlendirme doğrulanmıyor. |
| Oturum çerezleri | ✅ | `HttpOnly`, üretimde `Secure`, `SameSite=Lax`; API yanıtları `no-store`. | 14 gün kayan oturum; mutlak süre, cihaz/oturum listesi ve `__Host-` öneki yok. |
| Parola saklama | ✅ | ASP.NET `PasswordHasher`; en az 12 karakter; sıfırlamada `SessionStamp` yenileniyor; 5 hatalı denemede 15 dakika hesap kilidi. | Sızdırılmış parola kontrolü ve parola geçmişi yok. |
| Parola kasası | 🟡 | Data Protection ile şifreli, geri döndürülebilir kasa; varsayılan olarak kapalı (`ALLOW_PASSWORD_REVEAL=false`); erişim denetim kaydında. | Yüksek riskli tasarım; anahtarlar diskte, KMS/çift onay yok. |
| MFA | ✅ | TOTP (RFC 6238), 10 kurtarma kodu, replay koruması, platform yöneticisi/işletme sahibi/yönetici için zorunlu; platform panelinden denetimli sıfırlama. | SMS/WebAuthn yok; kurtarma süreci hâlâ iki kişi onayına bağlı değil. |
| Giriş hız sınırı | ✅ | Auth uçlarında IP başına 10 istek/dakika; tüm API'de varsayılan 300 istek/dk/IP (`RATE_LIMIT_API_PER_MINUTE`), sağlık uçları muaf. | Edge/WAF ve kullanıcı bazlı kota yok; dağıtık IP'li saldırılar için CDN/WAF gerekir. |
| Hesap kilitleme | ✅ | 5 başarısız parola/MFA denemesinde 15 dakika kilit; platform panelinden MFA sıfırlama kilidi kaldırır. | Dağıtık denemeler için IP/cihaz bazlı ek sinyal yok. |
| CSRF | ✅ | `oto-servis-csrf` çerezi + `X-CSRF-Token` başlığıyla çift gönderim doğrulaması; giriş/MFA/webhook istisnaları. | `__Host-` öneki ve token yenileme UX'i yok. |
| CORS | ✅ | `CLIENT_ORIGIN` allowlist, credentials destekli. | Üretimde tam HTTPS origin ve yedek origin doğrulanmalı. |
| Güvenlik başlıkları | ✅ | API ve nginx'te CSP (`script-src 'self'`, `frame-ancestors 'none'`), `nosniff`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`; hassas location'larda başlıklar yeniden dahil edildi. | `style-src 'unsafe-inline'` React inline stilleri için gerekli; nonce/hash tabanlı sıkılaştırma ileride yapılabilir. |
| Tenant izolasyonu | 🟡 | `ITenantEntity` için global sorgu filtresi; yazmada tenant uyuşmazlığı engeli; iki kiracılı okuma/yazma negatif testleri (`TenantIsolationTests`) CI'da. | Filtre `IgnoreQueryFilters` ile bypass ediliyor; global tablolar (araç, kullanıcı, işletme) manuel kontrole bağlı; PostgreSQL RLS yok. |
| Denetim kayıtları | 🟡 | `AuditEvents`; parola görüntüleme/sıfırlama, destek girişi, plan değişikliği ve iş emri olayları. | Silme/UPDATE engeli, dış arşiv, bütünlük zinciri ve alarm yok. |
| Belge yükleme | ✅ | Rastgele anahtar, özel dizin, yol geçişi kontrolü, 10 MB sınırı, dosya imzası kontrolü. | Antivirüs, görsel yeniden kodlama, metadata temizliği ve karantina yok. |
| Ödeme webhook'u | ✅ | HMAC-SHA256, sabit zamanlı karşılaştırma, 64 KB gövde sınırı, `EventId` tekrar kontrolü. | Zaman damgası, tutar/para birimi doğrulaması, IP allowlist ve sır rotasyonu yok. |
| Platform girişi | ✅ | Varsayılan olarak yalnızca loopback/özel ağ; `PLATFORM_LOGIN_LOCAL_ONLY`; platform sahibi için TOTP zorunlu; `X-Forwarded-*` yalnızca tanımlı Compose ağından (`FORWARDED_TRUSTED_NETWORKS`) kabul ediliyor. | VPN/IP allowlist ve iki kişi onaylı kurtarma süreci yok. |
| Sır yönetimi | 🟡 | `.env` git dışında; Docker ortam değişkenleri; Data Protection dizini; MFA sırları ayrı protector ile şifreli. | Docker secret/secret manager yok; `.env` izinleri ve anahtar şifreleme doğrulanmıyor. |
| Yedekleme | 🟡 | `scripts/setup-production-ops.sh` root-only parola/env dosyaları, günlük 03:15 cron ve logrotate kuruyor; `backup.sh` şifreli arşiv + SHA-256 + rclone offsite + `.last-success` işareti üretiyor; `restore-test.sh` geçici DB provası yapıyor; `ops-check.sh` tazelik/offsite denetliyor. | Üretimde henüz çalıştırılmadı; rclone hedefi, immutability ve canlı geri yükleme provası operasyon adımı olarak açık. |
| Merkezi loglama | 🟡 | İstek logları, `X-Request-Id`, `LOG_FORMAT=json`, Docker rotasyonu; `observability/` altında Loki + Promtail + Grafana stack'i ve 30 gün saklama; cron logları logrotate ile. | Stack üretimde kurulmadı; Grafana erişimi ve yedeklemesi operasyon adımı. |
| Metrik/uptime | 🟡 | `/api/v1/health` ve `/health/ready`; 5 dakikalık `ops-check.sh` readiness, web, yedek tazeliği, disk, 5xx ve TLS bitişini denetleyip webhook alarmı gönderiyor. | Harici uptime servisi, metrik toplama ve dashboard yok. |
| Bekleme halinde şifreleme | ❌/🟡 | Parola kasası uygulama düzeyinde şifreli; disk şifrelemesi bilinmiyor. | Veritabanı, belgeler ve yedekler için doğrulanmış at-rest şifreleme yok. |
| Saklama/silme | ❌ | Hukuki metinlerde süreler var. | Otomatik saklama, anonimleştirme, silme ve yedekten silme işi yok. |
| Bağımlılık güvenliği | 🟡 | GitHub Actions CI (`dotnet build/test`, `npm ci/build`). | `dotnet list package --vulnerable`, `npm audit`, Trivy, Dependabot/Renovate yok. |
| Olay müdahale | 🟡 | Taslak plan var: `docs/security/olay-mudahale-plani.md`. | Onay, 7/24 kişi listesi, tatbikat ve adli bilişim prosedürü yok. |
| WAF/IDS | ❌ | Yok. | Edge WAF, CrowdSec/Fail2ban, HIDS/FIM yok. |
| Host sertleştirme | ❌ | README'de kısmi adımlar var. | SSH, firewall, patch, auditd, NTP, disk şifreleme standart değil. |
| Docker sertleştirme | 🟡 | `no-new-privileges`, localhost portları, log rotasyonu. | Non-root kullanıcı, `cap_drop`, read-only, kaynak limitleri ve imaj pinleme yok. |
| Destek erişimi | 🟡 | Denetim kaydı ve 12 saatlik geri dönüş çerezi. | Talep numarası, işletme onayı, süre sınırı ve çift onay yok. |
| Tedarikçi yönetimi | 🟡 | Hukuki metinlerde DPA ve alt işleyen alanları var. | Güvenlik değerlendirmesi, alt işleyen listesi ve bildirim taahhütleri operasyonel değil. |
| CI / güvenli SDLC | 🟡 | `.github/workflows/ci.yml` derleme ve testleri çalıştırıyor. | SAST, secret scanning, imaj taraması ve imzalı artefakt yok. |
| Güvenlik iletişimi | 🟡 | `SECURITY.md` eklendi. | `[GÜVENLİK E-POSTA]` ve `security.txt` yayımlanmadı. |

### 4.2 Kritik bulgular

1. **Tenant izolasyonu tamamen uygulama katmanına bağlı.** `AppDbContext` global filtresi, tenant yoksa satır döndürmeyecek şekilde fail-closed çalışıyor; iki kiracılı okuma, ID ile erişim, tenant'sız sorgu ve çapraz tenant yazma negatif testleri eklendi. Ancak kodda 70'ten fazla `IgnoreQueryFilters` çağrısı var. Her çağrı manuel `TenantId`/sahiplik kontrolü gerektiriyor. `Vehicle`, `VehicleOwnership`, `UserAccount`, `Business` gibi tablolar tenant filtresi taşımıyor. PostgreSQL RLS yok; bu, en yüksek öncelikli mimari risk olmaya devam ediyor.
2. **Platform yöneticisi MFA'sı eklendi; kalan risk kurtarma ve destek süreci.** Platform sahibi, işletme sahibi ve yönetici için TOTP zorunlu; 10 kurtarma kodu, replay koruması ve denetimli sıfırlama var. Kurtarma sıfırlaması hâlâ iki kişi onayı ve destek talebi kaydına bağlı değil; bu operasyonel prosedürle kapatılmalı.
3. **Yedekleme altyapısı hazır; üretimde çalıştırılması gerekiyor.** `scripts/setup-production-ops.sh` root-only parola/env dosyalarını, günlük cron'u ve logrotate'i kuruyor. `backup.sh` şifreli arşiv, SHA-256, rclone offsite ve başarı işareti üretiyor; `restore-test.sh` geçici veritabanına geri yükleme provası yapıyor; `ops-check.sh` yedek tazeliğini ve offsite durumunu denetleyip alarm gönderiyor. Eksik olan: üretim sunucusunda kurulum, gerçek rclone hedefi, immutability politikası ve canlı geri yükleme tutanağı.
4. **Data Protection anahtarları ve parola kasası birlikte risk oluşturuyor.** Anahtar halkası varsayılan olarak dosyada ve uygulama düzeyinde ek şifreleme yok. Sunucu diski veya yedek ele geçerse kasa açılabilir. Kasa tasarımı ayrıca veri minimizasyonu ilkesine aykırı; uzun vadede kaldırılmalı.
5. **Saldırı tespiti altyapısı hazır, üretimde devreye alınmalı.** İstek logları, `X-Request-Id`, `/health/ready`, JSON log seçeneği, Loki/Promtail/Grafana stack'i ve 5 dakikalık ops-check + webhook alarmı eklendi. Ancak stack üretimde çalışmıyor ve alarm hedefi gerçek bir kanala bağlı değil; bu kurulmadan ihlal fark etme süresi hedeflenen 15 dakikanın altına inmez.
6. **CSRF ve CSP eklendi; çerez sıkılaştırması sürüyor.** Çift gönderim token'ı tüm oturumlu yazma isteklerinde doğrulanıyor (giriş/MFA/webhook istisnaları); API ve nginx CSP'si `script-src 'self'` ve `frame-ancestors 'none'` ile XSS etkisini azaltıyor. `__Host-` çerez öneki ve token yenileme UX'i hâlâ eklenmeli.
7. **Destek erişimi ve parola görüntüleme teknik olarak talebe/onaya bağlı değil.** Denetim kaydı var, ancak kötüye kullanımı tespit etmek veya engellemek için destek talebi numarası, işletme onayı, süre sınırı ve çift onay gerekir.
8. **Saklama/silme otomatik değil.** Hukuki metinlerde süreler vaat ediliyor; uygulamada zamanlanmış silme/anonimleştirme yok. Bu, KVKK ve DPA taahhütleriyle uyumsuzluk riski yaratır.
9. **Ödeme webhook'u tutar/para birimi doğrulamıyor.** Sır sızarsa saldırgan herhangi bir ödemeyi "başarılı" işaretleyebilir. Zaman damgası ve tutar kontrolü eklenmeli.
10. **Container'lar root ve imajlar sabit değil.** `Dockerfile` ve `docker-compose.yml` root kullanıcıyla çalışıyor; imajlar digest ile pinlenmiyor, kaynak limitleri yok. Bu, konteyner kaçışı ve tedarik zinciri riskini büyütür.

### 4.3 İyi olan kontroller

- Genel kayıt kapalı; hesaplar platform sahibi veya davetle açılıyor.
- Parolalar `PasswordHasher` ile hash'leniyor; düz metin parola yalnızca kasada ve API yanıtında.
- Oturum çerezleri `HttpOnly`, üretimde `Secure`, `SameSite=Lax`; API yanıtları `no-store`.
- Auth uçlarında 10 istek/dk, tüm API'de 300 istek/dk/IP hız sınırı, CORS allowlist ve yazma isteklerinde origin kontrolü var; sağlık uçları limitten muaf.
- TOTP MFA, kurtarma kodları ve hesap kilidi platform yöneticisi ile kritik işletme rolleri için zorunlu.
- Çift gönderim CSRF token'ı oturumlu yazma isteklerinde doğrulanıyor.
- Şifreli yedek, SHA-256 doğrulama, offsite kopya, başarı işareti, otomatik geri yükleme provası ve tazelik alarmı için betikler hazır.
- CSP, güvenlik başlıkları ve yalnızca tanımlı proxy ağından forwarded header kabulü etkin.
- Loki/Promtail/Grafana log stack'i ve 5 dakikalık ops-check webhook alarmı yapılandırma olarak hazır.
- İki kiracılı negatif izolasyon testleri CI'da çalışıyor.
- API hata yanıtları stack trace sızdırmıyor; `traceId` ile destek sağlanıyor.
- Belge deposu web kökü dışında, rastgele anahtar ve dosya imzası kontrolüyle çalışıyor.
- Ödeme webhook'u HMAC ve sabit zamanlı karşılaştırma kullanıyor; gövde boyutu sınırlı.
- Platform yöneticisi girişi varsayılan olarak yerel/özel ağla sınırlı.
- Denetim kayıtları kritik işlemlerde oluşturuluyor ve uygulama arayüzünden silinemiyor.
- Docker'da `no-new-privileges`, localhost port bağlama ve log rotasyonu var.

## 5. Hedef mimari ve katmanlı kontroller

### 5.1 Hedef mimari

```text
İnternet
  │
  ├─ CDN / WAF (önerilir; Cloudflare, CrowdSec veya eşdeğeri)
  │
Host nginx (443, TLS 1.2/1.3, HSTS, CSP, limit_req, gerçek IP)
  ├─ /        → web (statik, özel Docker ağı)
  └─ /api/    → API (özel Docker ağı, dışarıya kapalı)
                  ├─ PostgreSQL (özel ağ, RLS, ayrı uygulama rolü)
                  ├─ data/documents (özel hacim, LUKS, AV taraması)
                  └─ SMTP / ödeme sağlayıcı (yalnızca gerekli egress)

Güvenlik logları: API + nginx → Promtail → Loki → Grafana / Alertmanager → e-posta / Telegram
Metrikler: node_exporter + postgres_exporter + cAdvisor → Prometheus → Grafana
Yedek: pg_dump + documents + keys → restic → offsite (immutable) + aylık offline kopya
```

Temel ilkeler:

- **Varsayılan reddet:** Yalnızca gerekli port, kullanıcı, yetki ve dış bağlantı açık.
- **Savunma derinliği:** Aynı risk için en az iki bağımsız kontrol (ör. MFA + IP kısıtı; RLS + uygulama filtresi).
- **En az yetki:** Platform, işletme, muhasebe, teknisyen ve portal rolleri ayrı; veritabanı rolleri de ayrı.
- **Fail-closed:** Hata veya eksik bağlamda erişim reddedilir; boş tenant tüm veriyi döndürmez.
- **Görünürlük:** Kritik olaylar merkezi, değiştirilemez ve alarmlı loglarda tutulur.
- **Kurtarılabilirlik:** Yedekler şifreli, offsite ve test edilmiş; RPO/RTO tanımlı.
- **Kanıt:** Her kontrolün testi, sahibi ve gözden geçirme tarihi vardır.

### 5.2 Kimlik ve erişim

**Rol matrisi (hedef):**

| Rol | Kapsam | MFA | Oturum | Not |
|---|---|---|---|---|
| `PlatformOwner` | Tüm kiracılar, platform paneli | Zorunlu | 30 dk idle / 8 saat mutlak | VPN/IP allowlist + ayrı yönetici hesabı |
| `Owner` | Kendi işletmesi | Zorunlu | 8 saat idle / 7 gün mutlak | Faturalama, ekip, plan |
| `Manager` | Kendi işletmesi | Zorunlu | 8 saat idle / 7 gün mutlak | Operasyon, ekip, müşteri |
| `Accountant` | Kendi işletmesi, finans | Önerilir | 8 saat idle / 7 gün mutlak | Finans dışına erişim yok |
| `Technician` | Atanmış iş emirleri | Aşamalı | 8 saat idle / 7 gün mutlak | İlk fazda opsiyonel |
| `Portal` | Kendi araçları | Opsiyonel | 7 gün idle / 30 gün mutlak | Davet ve sahiplik doğrulaması |

**Kurallar:**

- Her insan için ayrı hesap; paylaşılan hesap yok. Platform yöneticisi günlük iş için ayrı hesap kullanır.
- İşe alım/çıkışta erişim aynı gün güncellenir; çıkışta oturumlar ve MFA cihazları iptal edilir.
- Üç ayda bir erişim gözden geçirmesi; kullanılmayan hesaplar 30 gün içinde kapatılır.
- MFA için TOTP; platform yöneticisi ve işletme sahibi için zorunlu, diğer roller için yapılandırılabilir.
- Kurtarma kodları yazdırılır, çevrim dışı kasada saklanır; koddan sonra ekranda bir daha gösterilmez.
- "Break-glass" yalnızca iki kişinin onayıyla, fiziksel/ofis erişimiyle ve tam denetim kaydıyla kullanılır.
- Parola yöneticisi zorunlu; parolalar tarayıcıya kaydedilmez, e-posta/WhatsApp ile paylaşılmaz.
- Oturumlar kullanıcı tarafından listelenip iptal edilebilir; parola/MFA/rol değişiminde tüm oturumlar kapatılır.

### 5.3 Ağ ve edge

- İnternete yalnızca 80/443 açık; SSH yalnızca yönetici IP'si veya VPN üzerinden.
- PostgreSQL (5433), API (8080) ve web (8081) yalnızca `127.0.0.1`/özel Docker ağında; dışarıya publish edilmez.
- Host güvenlik duvarı varsayılan reddet; Docker'ın UFW'yi bypass edebileceği unutulmamalı, `DOCKER-USER` zinciri veya yalnızca localhost bind kullanılmalı.
- SSH: anahtar tabanlı, root girişi kapalı, parola girişi kapalı, `AllowUsers`, `fail2ban`/CrowdSec.
- Yönetim erişimi: WireGuard/Tailscale VPN veya IP allowlist; mümkünse Cloudflare Tunnel ile origin'i tamamen kapat.
- WAF/edge: Cloudflare WAF + rate limiting veya CrowdSec + nginx bouncer; OWASP CRS/ModSecurity daha ağır bir seçenek.
- TLS: 1.2/1.3, güçlü cipher, OCSP stapling, HSTS (alt alan adları hazır olduğunda preload), otomatik yenileme ve sertifika süresi alarmı.
- DNS: registrar kilidi, MFA, DNSSEC (uygunsa), CAA kaydı; DNS hesabı e-posta hesabından ayrı.
- NTP: sunucu ve container'larda saat senkronizasyonu; TOTP ve log korelasyonu için kritik.
- Egress: yalnızca SMTP, ödeme sağlayıcı, paket güncelleme ve yedek deposuna izin; bilinmeyen dış bağlantı alarmı.
- DDoS: sağlayıcı seviyesinde koruma; uygulama ve nginx seviyesinde bağlantı/istek sınırı.

### 5.4 Uygulama

- Her istekte kimlik, tenant ve yetki bağlamı zorunlu; eksik bağlamda fail-closed.
- Platform uçları ile tenant uçları ayrı route group ve policy'lerde; platform uçları yalnızca `PlatformOwner`.
- Tüm yazma işlemlerinde antiforgery token; webhook gibi istisnalar HMAC ile korunur.
- Girdi doğrulama: e-posta, telefon, plaka, VIN, para, tarih, dosya türü/boyutu; sunucu tarafı zorunlu.
- Çıktı: DTO kullan; entity veya iç alan sızdırma; hata mesajlarında stack trace/PII yok.
- Hız sınırı: auth, MFA, portal davet, belge yükleme, dışa aktarma ve webhook için ayrı politikalar.
- Dosya: imza + AV + yeniden kodlama/metadata temizliği + karantina; indirmede `Content-Disposition: attachment`.
- Webhook: HMAC + zaman damgası + tutar/para birimi + `EventId` tekrar kontrolü + IP allowlist (sağlayıcı destekliyorsa).
- Portal: davet token'ı hash'li, tek kullanımlık, süreli; sahiplik kontrolü her istekte.
- Destek: talep numarası + işletme onayı + süre sınırı + denetim; parola gösterme yerine sıfırlama tercih edilir.
- Güvenlik başlıkları: CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`/`frame-ancestors`, `Permissions-Policy`, COOP/CORP.
- Bağımlılıklar: kilit dosyaları, haftalık güncelleme, kritik CVE için 7 gün SLA.

### 5.5 Veri

**Sınıflandırma:**

| Sınıf | Örnek | Minimum kontrol |
|---|---|---|
| Genel | Tanıtım metni, sürüm | Bütünlük |
| İç | Log, metrik, yapılandırma | Erişim kontrolü |
| Kişisel | Müşteri adı, telefon, e-posta, plaka | Şifreleme, erişim, saklama |
| Hassas | Parola kasası, oturum, ödeme, belge | Güçlü şifreleme, çift onay, denetim |

**Kurallar:**

- Aktarımda TLS; veritabanı bağlantısında mümkünse `sslmode=verify-full` veya özel ağ + Unix socket.
- Bekleme halinde: host disk LUKS/ sağlayıcı disk şifrelemesi; yedekler restic/age ile şifreli; belge hacmi şifreli.
- Uygulama düzeyinde hassas alan şifrelemesi: parola kasası, TOTP sırrı, API anahtarları; anahtarlar veritabanından ayrı.
- Anahtar yönetimi: Data Protection anahtar halkası sertifika/KMS ile korunur, yedeklenir, yıllık döndürülür; eski anahtarlar okunabilir tutulur.
- Veri minimizasyonu: gereksiz alan toplanmaz; parola kasası kaldırılır veya zorunlu destek akışına bağlanır.
- Saklama: ticari/finansal 10 yıl, erişim logları 1 yıl, denetim 2 yıl, yedek 30 gün/12 ay; süre sonunda silme/anonimleştirme.
- Silme: müşteri talebi 30 gün içinde; yedeklerden 90 gün içinde; yasal saklama/legal hold istisnası kayıtlı.
- Dışa aktarma: yalnızca yetkili rol, oran sınırı, şifreli dosya, denetim kaydı ve kısa süreli indirme bağlantısı.
- Veritabanı rolleri: uygulama, migration ve yedek rolleri ayrı; uygulama rolü `AuditEvents` üzerinde UPDATE/DELETE yapamaz.
- Belgeler: dosya sistemi izinleri `700`, web'den doğrudan erişim yok, AV taraması, bütünlük hash'i, yedekleme.

### 5.6 Yedekleme ve süreklilik

- **3-2-1 kuralı:** 3 kopya, 2 farklı ortam, 1 çevrim dışı/immutable kopya.
- **RPO/RTO:** Pilot için RPO 24 saat, RTO 4 saat; olgunlaştıkça RPO 1 saat/RTO 1 saat hedefi.
- Günlük otomatik yedek; haftalık bütünlük kontrolü; aylık/3 aylık geri yükleme testi.
- Yedek şifreleme anahtarının çevrim dışı kopyası sunucuda değil, parola yöneticisinde ve mühürlü zarfta; iki kişi erişebilir. Otomasyon için sunucuda root-only (`600`) bir kopya bulunur; bu nedenle depo erişimi ayrı kimlik bilgileri, versioning/append-only ve object-lock/offline kopya ile korunur.
- Offsite depo: S3/B2 + versioning veya borg append-only SSH repo; ayrıca aylık object-lock/offline kopya. Sunucu ele geçse bile yedeklerin silinmesi/geri döndürülmesi zorlaşmalı.
- Yedek script'i başarı/başarısızlık, süre ve boyut bilgisini Healthchecks.io'ya bildirir; 26 saat sessizlik alarmı.
- Geri yükleme testi: ayrı staging ortamında DB + belgeler + anahtarlar; giriş, belge indirme, portal sahiplenme ve parola görüntüleme doğrulanır.
- Felaket kurtarma runbook'u: yeni sunucu kurulumu, DNS/TLS, yedekten dönüş, doğrulama, müşteri iletişimi.

### 5.7 İzleme ve tespit

- Merkezi log: API, nginx, PostgreSQL, Docker, host, yedek ve uptime.
- Metrik: CPU, RAM, disk, ağ, DB bağlantıları, yavaş sorgular, 4xx/5xx, gecikme.
- Alarm: kimlik, yetki, veri, altyapı, yedek ve TLS için eşikler; kritik alarmlar telefon/Telegram.
- Log bütünlüğü: off-host, append-only/WORM, erişim kontrolü, NTP, hash zinciri (opsiyonel).
- Saklama: sıcak 30 gün, soğuk 1 yıl; denetim 2 yıl; yasal saklama.
- İnceleme: günlük 10 dakika, haftalık özet, aylık erişim/patch, üç aylık tatbikat.

### 5.8 İnsan, süreç ve uyum

- Yazılı politikalar: erişim, yedekleme, olay müdahale, tedarikçi, değişiklik, saklama, kabul edilebilir kullanım.
- Çalışan farkındalığı: oltalama, parola yöneticisi, MFA, cihaz kilidi, veri paylaşımı.
- Tedarikçi: DPA, güvenlik anketi, alt işleyen listesi, ihlal bildirim taahhüdü, yıllık gözden geçirme.
- Değişiklik yönetimi: PR incelemesi, test, migration, geri alma planı, üretim öncesi yedek.
- KVKK: veri envanteri, VERBİS, aydınlatma, DPA, ihlal bildirimi, DSAR, sınır ötesi aktarım.
- Risk kaydı: sahip, olasılık/etki, azaltıcı kontrol, kabul tarihi; üç ayda bir gözden geçirme.
- Siber sigorta ve hukuki danışmanlık değerlendirmesi.

## 6. Saldırı tespiti

### 6.1 Log kaynakları

| Kaynak | Ne kaydeder? | Nereye | Saklama |
|---|---|---|---|
| Host nginx erişim/hatası | IP, metot, yol, durum, süre, user-agent | Loki / S3 | 1 yıl |
| API yapılandırılmış log | Güvenlik olayları, hata, `traceId`, süre | Loki | 1 yıl (güvenlik), 30 gün (debug) |
| `AuditEvents` | İşlem, kullanıcı, tenant, önceki/yeni değer | PostgreSQL + dış arşiv | 2 yıl |
| PostgreSQL | Yavaş sorgu, bağlantı hatası, DDL, `pgaudit` | Dosya / Loki | 1 yıl |
| Docker events | Container başlangıç/duruş/restart, imaj | Loki | 90 gün |
| Host `auditd`/`journald` | SSH, sudo, cron, dosya değişikliği | Wazuh / Loki | 1 yıl |
| Yedek job | Başarı, süre, boyut, hata | Healthchecks + Loki | 1 yıl |
| Uptime/TLS | Erişilebilirlik, sertifika süresi | Uptime Kuma | 1 yıl |
| Ödeme/e-posta sağlayıcı | Webhook, teslimat, hata | Sağlayıcı paneli | 1 yıl |
| Bulut/barındırma | Panel girişi, API, güvenlik grubu değişikliği | Sağlayıcı denetim logu | 1 yıl |

### 6.2 Tespit kataloğu ve alarm eşikleri

| ID | Sinyal | Eşik | Önem | İlk aksiyon |
|---|---|---|---|---|
| AUTH-01 | Aynı IP'den başarısız giriş | 5 dakikada 10+ | Yüksek | IP'yi 1 saat engelle; hedef hesapları kontrol et |
| AUTH-02 | Aynı hesapta başarısız giriş | 10 dakikada 5+ | Yüksek | Hesabı 15 dk kilitle; kullanıcıyı bilgilendir |
| AUTH-03 | Özel ağ dışından platform girişi **başarılı** | 1 olay | Kritik | Oturumu iptal et; proxy/forwarded header'ı incele |
| AUTH-04 | Özel ağ dışından platform girişi **reddedildi** | 10 dakikada 3+ | Yüksek | IP'yi engelle; hedef hesabı kontrol et |
| AUTH-05 | MFA doğrulama hatası | 10 dakikada 5+ | Yüksek | Challenge'ı iptal et; hesabı kilitle; kullanıcıyı bilgilendir |
| AUTH-06 | `429` yanıtları | 5 dakikada 100+ | Orta | Bot/tarama kontrolü; sınırı gözden geçir |
| AUTH-07 | Yeni platform sahibi/rol değişikliği | 1 olay | Yüksek | Talebi doğrula; yetkiyi gözden geçir |
| AUTH-08 | Destek girişi, parola görüntüleme/sıfırlama | 1 olay | Yüksek | Talep/onay kaydını doğrula |
| APP-01 | `5xx` oranı | 5 dakikada %1+ | Yüksek | API/DB sağlığını kontrol et; logları incele |
| APP-02 | SQLi/XSS/yol geçişi desenleri | 1 olay | Yüksek | IP'yi engelle; isteği ve yanıtı kaydet |
| APP-03 | Reddedilen dosya yüklemesi | 10 dakikada 10+ | Orta | Kaynağı ve dosya türünü incele |
| APP-04 | Webhook imza hatası | Dakikada 5+ | Yüksek | Sırrı ve sağlayıcıyı kontrol et; IP'yi engelle |
| APP-05 | `/api` üzerinde `404` patlaması | 5 dakikada 50+ | Orta | Enumeration/tarama kontrolü |
| DATA-01 | Toplu dışa aktarma/indirme | Kullanıcı başına saatte 100+ | Yüksek | Talebi doğrula; oturumu durdur |
| DATA-02 | DB boyutu/satır sayısı artışı | 1 saatte %30+ | Orta | İçe aktarma/kötüye kullanım kontrolü |
| DATA-03 | `AuditEvents` UPDATE/DELETE denemesi | 1 olay | Kritik | DB rolünü kontrol et; olayı incele |
| DATA-04 | Geri yükleme testi başarısızlığı | 1 olay | Kritik | Yedek bütünlüğünü ve anahtarları kontrol et |
| INFRA-01 | CPU kullanımı | 10 dakika %85+ | Orta | Crypto-mining/kaçak süreç kontrolü |
| INFRA-02 | Disk kullanımı | %80+ | Yüksek | Temizlik/genişletme; log ve yedek boyutu |
| INFRA-03 | Bilinmeyen dış bağlantı | 1 olay | Yüksek | Sunucuyu izole et; süreçleri incele |
| INFRA-04 | Container restart | 10 dakikada 3+ | Orta | Logları ve sağlık kontrolünü incele |
| INFRA-05 | Yeni dinlenen port | 1 olay | Yüksek | Kapat; hangi süreç olduğunu belirle |
| INFRA-06 | Kritik dosya değişikliği (`/etc`, `/usr/local/bin`, app) | 1 olay | Yüksek | Değişikliği doğrula; FIM alarmı |
| INFRA-07 | Yeni IP/ülkeden SSH girişi | 1 olay | Orta/Yüksek | Oturumu doğrula; anahtarları kontrol et |
| BACKUP-01 | Başarılı yedek yok | 26 saat | Yüksek | Job'u ve disk/DB erişimini kontrol et |
| BACKUP-02 | Yedek boyutu düşüşü | Önceki güne göre %50+ | Yüksek | Veri kaybı/boş dump kontrolü |
| BACKUP-03 | Offsite kopya gecikmesi | 2 saat+ | Orta | Ağ/depo erişimini kontrol et |
| TLS-01 | Sertifika süresi | 14 günden az | Yüksek | Yenile; otomasyonu kontrol et |
| BILL-01 | Webhook tutar/para birimi uyuşmazlığı | 1 olay | Kritik | Ödemeyi askıya al; sağlayıcıyla doğrula |
| BILL-02 | Aynı webhook tekrarı | Dakikada 10+ | Orta | Sağlayıcı/retry kontrolü |
| BILL-03 | Checkout `503` | 10 dakikada 10+ | Orta | Ödeme sağlayıcı yapılandırmasını kontrol et |

> Eşikler başlangıç değerleridir. İlk 2 hafta yanlış pozitifleri ölçüp ayarlayın; çok gürültülü alarm, alarmın kapatılmasına yol açar.

### 6.3 Minimum alarm seti (yayın için zorunlu)

- [ ] Özel ağ dışından platform yöneticisi girişi denemesi.
- [ ] Aynı IP'den 5 dakikada 10+ başarısız giriş.
- [ ] Aynı hesapta 10 dakikada 5+ başarısız giriş.
- [ ] Destek girişi, parola görüntüleme ve parola sıfırlama olayları.
- [ ] `5xx` oranının 5 dakika boyunca %1'i aşması.
- [ ] Disk %80, TLS sertifikası 14 günden az.
- [ ] 26 saat boyunca başarılı yedek olmaması.
- [ ] Yeni dinlenen port veya bilinmeyen dış bağlantı.
- [ ] `AuditEvents` üzerinde UPDATE/DELETE denemesi.
- [ ] Webhook imza hatası veya tutar uyuşmazlığı.

### 6.4 Araç seçenekleri

| Seviye | Bileşenler | Ne kazandırır? | Efor |
|---|---|---|---|
| Minimum | Uptime Kuma, Healthchecks.io, Docker logları, e-posta/Telegram | Uptime, yedek takibi, temel görünürlük | 1-2 gün |
| Önerilen | Prometheus + node_exporter + postgres_exporter + nginx-prometheus-exporter + cAdvisor + Grafana + Loki + Promtail + Alertmanager | Metrik, log, dashboard, alarm, korelasyon | 1-2 hafta |
| İleri | Wazuh (HIDS/FIM/IDS), CrowdSec, Cloudflare WAF, Sentry, OpenTelemetry | Host tabanlı tespit, IPS, hata izleme, dağıtık iz | 2-6 hafta |
| Yönetilen | Grafana Cloud, Better Stack, Sentry, Cloudflare | Daha az operasyon, ölçekli saklama | Ücret/veri lokasyonu |

Küçük ekip için pragmatik sıra: **Uptime Kuma + Healthchecks.io + Loki/Grafana + CrowdSec**. Wazuh'u ancak host erişimi ve bakım kapasitesi varsa ekleyin.

### 6.5 Log saklama ve bütünlük

- Sıcak depo 30 gün (hızlı arama), soğuk depo 1 yıl (S3/Object Lock), denetim kayıtları 2 yıl.
- Loglar saldırganın silemeyeceği ayrı bir hesapta/depoda; üretim sunucusunda yalnızca tampon.
- Erişim yalnızca güvenlik/destek rolünde; log erişimi de denetlenir.
- UTC zaman damgası, NTP, tutarlı `traceId`; log ve olay korelasyonu.
- Parola, çerez, token, API anahtarı, webhook sırrı ve gereksiz kişisel veri loglanmaz; e-posta gerekiyorsa hash'lenir.
- `AuditEvents` için hash zinciri (`PrevHash`/`Hash`) opsiyonel; asıl koruma ayrı DB rolü + dış arşiv + WORM.
- Saklama süresi dolan loglar otomatik silinir; legal hold istisnası kayıtlıdır.

### 6.6 İnceleme rutini

| Sıklık | Ne yapılır? | Süre |
|---|---|---|
| Günlük | Başarısız girişler, `5xx`, yedek, disk, sertifika, kritik alarmlar | 10 dk |
| Haftalık | En çok istek atan IP'ler, `404/429`, yeni kullanıcı/rol, bağımlılık uyarıları | 30 dk |
| Aylık | Erişim gözden geçirmesi, patch durumu, yedek boyut trendi, alarm yanlış pozitifleri | 1 saat |
| Üç aylık | Geri yükleme testi, masa başı tatbikat, tedarikçi ve risk gözden geçirmesi | Yarım gün |
| Yıllık | Sızma testi, politika gözden geçirmesi, tam DR tatbikatı | 1-3 gün |

### 6.7 Teknik olmayan erken belirtiler

- Kullanıcılardan "parolam değişti", "giriş yapamıyorum", "benim adıma işlem var" bildirimleri.
- Siteye erişimde yavaşlama, beklenmeyen yönlendirme, bozuk sayfa veya tarayıcı uyarısı.
- Platformda tanımadığınız yeni yönetici/çalışan veya rol değişikliği.
- Müşterilerden kendilerine ait olmayan e-posta/SMS gelmesi.
- Barındırma/e-posta sağlayıcısından kötüye kullanım veya karaliste uyarısı.
- Fatura/ödeme sağlayıcısından beklenmeyen işlem veya webhook hatası.
- Sunucuda bilinmeyen dosya, cron job, container veya yüksek CPU.
- Dosyaların açılmaması, uzantı değişmesi veya fidye notu.
- Yedek job'ının art arda başarısız olması.

## 7. Önleme ve sertleştirme

### 7.1 P0 — ilk 48 saat

- [ ] Sunucu işletim sistemini ve container imajlarını güncelle; kritik CVE'leri kapat.
- [ ] Güvenlik duvarını varsayılan reddet yap; yalnızca 80/443 ve yönetici IP'sinden SSH aç.
- [ ] SSH'de root ve parola girişini kapat; anahtar kullan; `fail2ban`/CrowdSec ekle.
- [ ] `ss -tulpn` ile yalnızca beklenen portların dinlendiğini doğrula.
- [ ] PostgreSQL, API ve web portlarının internete açık olmadığını doğrula.
- [ ] `.env` izinlerini `600`, `data` dizinini `700` yap; `.env`'yi yedekten/repodan uzak tut.
- [ ] Veritabanı, platform sahibi, webhook ve SMTP sırlarını güçlü/rastgele değerlerle değiştir.
- [ ] İlk kurulumdan sonra `PLATFORM_OWNER_PASSWORD` satırını `.env`'den kaldır.
- [ ] Hemen yedek al; şifreli bir offsite kopya oluştur; geri yüklemeyi bir kez gerçekten test et.
- [ ] Hosting, DNS, e-posta, git ve domain hesaplarında MFA'yı aç.
- [ ] Uptime Kuma ve Healthchecks.io ile dış izleme başlat.
- [ ] TLS sertifikasını yenile; HTTP→HTTPS yönlendirmesini ve HSTS'i doğrula.
- [ ] `PLATFORM_LOGIN_LOCAL_ONLY=true` bırak; uzaktan yönetim için VPN kullan.
- [ ] Kullanılmayan container, port, kullanıcı ve cron job'ları kaldır.
- [ ] `CLIENT_ORIGIN` ve `AllowedHosts` değerlerini gerçek alan adıyla sınırla.
- [ ] Ödeme kullanılacaksa `PAYMENT_WEBHOOK_SECRET` boş olmasın; boşsa ödeme akışını devre dışı bırak.
- [ ] NTP'yi etkinleştir; sunucu saat dilimini UTC'de tut.
- [ ] Docker log rotasyonunu ve disk kullanımını doğrula.

**Örnek komutlar (Ubuntu):**

```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow from <YONETICI_IP> to any port 22 proto tcp
sudo ufw enable

sudo install -m 600 /dev/null /etc/ssh/sshd_config.d/99-servis360.conf
sudo tee /etc/ssh/sshd_config.d/99-servis360.conf >/dev/null <<'EOF'
PermitRootLogin no
PasswordAuthentication no
KbdInteractiveAuthentication no
AllowUsers deploy
EOF
sudo sshd -t && sudo systemctl reload ssh

sudo apt update && sudo apt upgrade -y
sudo apt install -y unattended-upgrades fail2ban
sudo dpkg-reconfigure -plow unattended-upgrades

ss -tulpn
docker compose ps
curl -I https://erp.example.com
```

> `ufw` tek başına Docker portlarını engellemeyebilir. Compose'da portları `127.0.0.1`'e bağlamak veya `DOCKER-USER` zinciri kullanmak gerekir.

### 7.2 P1 — 1-4 hafta

- [ ] Uygulama MFA'sı: platform sahibi, işletme sahibi ve yönetici için TOTP; kurtarma kodları.
- [ ] CSRF antiforgery token; tüm cookie tabanlı yazma isteklerinde doğrulama.
- [ ] CSP önce `Report-Only`, sonra zorunlu; rapor toplama ucu.
- [ ] Genel API, auth, MFA, yükleme ve webhook hız sınırları.
- [ ] Hesap bazlı kilitleme/gecikmeli geri dönüş; bilinmeyen kullanıcıda da hash doğrulama.
- [ ] Oturum sürelerini role göre kısalt; `__Host-` çerez öneki; oturum iptal ekranı.
- [ ] Merkezi log + minimum alarm seti; kritik alarmlar Telegram/e-posta.
- [ ] WAF/CrowdSec/Fail2ban; edge hız sınırı.
- [ ] Yedekleri şifrele, offsite/immutable yap, günlük zamanla, Healthchecks'e bağla.
- [ ] Yüklenen dosyalara ClamAV/benzeri AV taraması; görselleri yeniden kodla, metadata temizle.
- [ ] Bağımlılık taraması ve CI: `dotnet list package --vulnerable`, `npm audit`, Trivy, secret scanning.
- [ ] Docker sertleştirme: non-root, `cap_drop`, `read_only`, `pids_limit`, kaynak limitleri, imaj digest.
- [ ] Destek girişi/parola görüntülemeyi talep numarası + işletme onayı + süre sınırına bağla.
- [ ] Saklama/silme job'ı tasarla; önce dry-run ve raporlama.
- [ ] İki kiracılı negatif izolasyon testleri; `IgnoreQueryFilters` allowlist'i.
- [ ] `security.txt` ve güvenlik iletişim adresini yayımla.
- [ ] Olay müdahale planını onayla; kişi listesi ve masa başı tatbikat.
- [ ] Üç aylık erişim gözden geçirmesi ve offboarding prosedürü.
- [ ] Tedarikçi listesi, DPA ve alt işleyen envanteri.
- [ ] Patch SLA: kritik 7 gün, yüksek 30 gün, orta 90 gün.

### 7.3 P2 — 1-3 ay

- [ ] PostgreSQL RLS veya eşdeğer veritabanı düzeyinde izolasyon; ayrı uygulama/migration rolleri.
- [ ] Host disk ve yedeklerde doğrulanmış at-rest şifreleme; Data Protection anahtarları için KMS/sertifika.
- [ ] SIEM/HIDS/FIM (Wazuh veya eşdeğeri), dosya bütünlüğü ve rootkit kontrolü.
- [ ] Bağımsız sızma testi ve OWASP ASVS kontrolü; bulguların kapatılması.
- [ ] Felaket kurtarma tatbikatı; yeni sunucudan tam geri dönüş.
- [ ] Parola kasasını kaldır veya çift kontrollü, süreli, onaylı hale getir.
- [ ] Destek erişimi için işletme onayı ve talep bağlantısı; oturum süresi 30-60 dakika.
- [ ] Veri dışa aktarma ve silme (DSAR) akışı; denetimli, süreli indirme.
- [ ] ISO 27001 veya NIST CSF gap analizi; siber sorumluluk sigortası.
- [ ] Yıllık tatbikat ve sızma testi takvimi.

### 7.4 Kalıcı operasyon

| Konu | Kural |
|---|---|
| Kritik yama | 7 gün içinde |
| Yüksek yama | 30 gün içinde |
| Orta yama | 90 gün içinde |
| Bağımlılık güncellemesi | Aylık; kritikte derhal |
| Erişim gözden geçirmesi | Üç ayda bir |
| Yedek geri yükleme testi | Üç ayda bir |
| Olay tatbikatı | Yılda iki kez |
| Sızma testi | Yılda bir |
| Politika gözden geçirmesi | Yılda bir |
| TLS/sertifika | Otomatik yenileme + 14 gün alarmı |
| Anahtar rotasyonu | Yılda bir veya sızıntı şüphesinde |

## 8. Yayın öncesi güvenlik kontrol listesi

### 8.1 Yönetişim

- [ ] Güvenlik sahibi ve yedeği atandı; sorumluluklar yazılı.
- [ ] İlk 10 risk için risk kaydı ve kabul/azaltma kararı var.
- [ ] Veri envanteri ve veri akış şeması hazır.
- [ ] Tedarikçi listesi, DPA ve alt işleyen envanteri tamam.
- [ ] Siber sigorta ve hukuki danışmanlık değerlendirildi.

### 8.2 Kimlik ve erişim

- [ ] `PlatformOwner` MFA zorunlu.
- [ ] `Owner` ve `Manager` MFA zorunlu veya yapılandırılabilir.
- [ ] Kurtarma kodları yazdırıldı, çevrim dışı saklandı.
- [ ] Erişim matrisi ve üç aylık gözden geçirme takvimi var.
- [ ] Offboarding prosedürü aynı gün erişim kaldırıyor.
- [ ] Break-glass prosedürü ve iki kişi onayı tanımlı.
- [ ] Parola yöneticisi ve MFA cihaz politikası var.

### 8.3 Ağ ve sunucu

- [ ] Güvenlik duvarı varsayılan reddet; yalnızca 80/443 ve yönetici SSH açık.
- [ ] SSH anahtar tabanlı; root/parola girişi kapalı.
- [ ] PostgreSQL, API ve web internete kapalı.
- [ ] Yönetim erişimi VPN/IP allowlist arkasında.
- [ ] TLS 1.2/1.3, HSTS, otomatik yenileme ve sertifika alarmı var.
- [ ] WAF/CrowdSec/Fail2ban aktif.
- [ ] Host patch ve `unattended-upgrades` aktif.
- [ ] NTP aktif; saat UTC.
- [ ] Docker non-root, kaynak limitli, imajlar pinli.
- [ ] Disk şifrelemesi (LUKS/sağlayıcı) doğrulandı.

### 8.4 Uygulama

- [ ] CSRF token tüm cookie tabanlı yazma isteklerinde zorunlu.
- [ ] CSP zorunlu; raporlar izleniyor.
- [ ] Genel/auth/MFA/yükleme/webhook hız sınırları var.
- [ ] Hesap kilitleme ve gecikmeli geri dönüş var.
- [ ] İki kiracılı negatif izolasyon testleri yeşil.
- [ ] `IgnoreQueryFilters` çağrıları gerekçeli allowlist'te.
- [ ] Dosya yüklemede AV, imza, boyut ve metadata kontrolü var.
- [ ] Güvenlik başlıkları tüm HTML/API yanıtlarında.
- [ ] Bağımlılık taraması, secret scanning ve SAST CI'da.
- [ ] Hata yanıtlarında stack trace/PII yok.
- [ ] Webhook timestamp, tutar/para birimi ve tekrar kontrolü var.
- [ ] Destek girişi talep/onay/süreye bağlı.
- [ ] `security.txt` yayımlandı.

### 8.5 Veri

- [ ] At-rest şifreleme (disk + yedek + belge hacmi) doğrulandı.
- [ ] Data Protection anahtarları şifreli ve yedekli.
- [ ] Saklama/silme job'ı çalışıyor; dry-run raporu var.
- [ ] DSAR/dışa aktarma ve silme prosedürü tanımlı.
- [ ] Loglarda PII/parola/token yok; redaction test edildi.
- [ ] Veritabanı rolleri ayrı; `AuditEvents` append-only.
- [ ] Belge deposu izinleri `700`; web'den doğrudan erişim yok.

### 8.6 Yedek ve süreklilik

- [ ] Günlük otomatik, şifreli yedek çalışıyor.
- [ ] Offsite/immutable kopya var; aylık offline kopya alınıyor.
- [ ] Yedek anahtarının çevrim dışı kopyası iki kişide; sunucudaki otomasyon kopyası root-only (`600`).
- [ ] Geri yükleme testi başarıyla tamamlandı; tutanak arşivde.
- [ ] Healthchecks/ölü adam alarmı 26 saat eşiğinde.
- [ ] RPO/RTO yazılı; DR runbook hazır.
- [ ] `data/keys` yedeği DB ile birlikte ve erişimi kısıtlı.

### 8.7 İzleme ve olay müdahale

- [ ] Merkezi log ve metrik toplama aktif.
- [ ] Minimum alarm seti çalışıyor; test alarmı alındı.
- [ ] Uptime, TLS ve yedek izlemesi aktif.
- [ ] Dashboard ve haftalık inceleme rutini var.
- [ ] Olay müdahale planı onaylı; kişiler/telefonlar güncel.
- [ ] KVKK ihlal bildirim akışı ve şablonları hazır.
- [ ] Masa başı tatbikat yapıldı; eksikler kapatıldı.
- [ ] Adli bilişim/kanıt koruma prosedürü var.

### 8.8 Hukuk ve kanıt

- [ ] KVKK aydınlatma, gizlilik, kullanım şartları ve DPA yayımlandı.
- [ ] VERBİS ve yurt dışı aktarım değerlendirmesi tamam.
- [ ] Saklama süreleri operasyonel olarak uygulanıyor.
- [ ] İhlal bildirimi (24 saat müşteri / 72 saat Kurul) prosedürü test edildi.
- [ ] Tüm test ve tatbikat kanıtları arşivlendi.
- [ ] Yayın onayı risk sahibi ve şirket yönetimi tarafından imzalandı.

## 9. Olay müdahale özeti

Tam prosedür ayrı dosyadadır: [Olay Müdahale Planı](./olay-mudahale-plani.md).

**Önem dereceleri:**

| Seviye | Örnek | İlk müdahale |
|---|---|---|
| SEV-1 | Veri ihlali, fidye yazılımı, platform yöneticisi ele geçirilmesi, tüm kiracıları etkileyen sızıntı | Derhal; 15 dakika içinde olay lideri |
| SEV-2 | Tek kiracıda hesap ele geçirme, sınırlı veri sızıntısı, uzun süreli kesinti | 1 saat içinde |
| SEV-3 | Başarısız saldırı denemesi, tek kullanıcı etkisi, düşük etkili olay | 1 iş günü |
| SEV-4 | Bilgi/iyileştirme: zayıf başlık, yanlış pozitif alarm, doküman eksiği | Planlı |

**İlk 30 dakika:**

1. Olayı doğrula ve SEV seviyesini belirle; olay liderini ata.
2. Kanıtı koru: log, ekran görüntüsü, disk snapshot; panikle silme/formatlama yapma.
3. Yayılmayı durdur: etkilenen hesabı kapat, oturumları iptal et, IP engelle, gerekirse sistemi ağdan izole et.
4. Sırları döndür: parola, oturum anahtarı, webhook sırrı, API anahtarı.
5. Etkilenen tenant ve veri kapsamını belirle; hukuk/KVKK ve yönetimi bilgilendir.
6. Temiz yedekten dönüş planını ve müşteri iletişimini hazırla.

**KVKK notu:** Servis360 veri işleyen sıfatıyla hareket ediyorsa ihlali gecikmeksizin (DPA hedefi 24 saat) ilgili servis işletmesine bildirir; Kurul'a bildirim yükümlülüğü veri sorumlusundadır. Servis360 kendi verilerinde veri sorumlusu ise 72 saatlik Kurul bildirimi ve etkilenen kişilere bildirim değerlendirmesi yapılır. Kesin süre ve kapsam hukukçu tarafından teyit edilmelidir.

## 10. Teknik uygulama planı

### 10.1 Nginx CSP ve edge sertleştirme

**Mevcut durum:** CSP yok; host nginx örneğinde HSTS ve temel başlıklar var. `deploy/nginx.conf` içinde `/assets/`, `/sw.js`, `/index.html` gibi location'larda `add_header Cache-Control` kullanılıyor; nginx'te bir location'da `add_header` tanımlanınca üst seviyedeki `add_header`'lar miras alınmaz. Bu nedenle güvenlik başlıkları bazı statik yanıtlarda kaybolabilir. Edge hız sınırı yok.

**Hedef:**

- Tüm HTML yanıtlarında zorunlu CSP; API yanıtlarında CSP gerekmez ama diğer başlıklar korunur.
- `/api/v1/auth/` ve `/api/v1/payments/webhook` için nginx `limit_req`.
- `server_tokens off`, TLS oturum ayarları, OCSP stapling, gerçek IP restorasyonu.
- `add_header` miras sorununu `include` veya `expires` ile çöz.

**Örnek güvenlik başlığı snippet'i (`deploy/security-headers.conf`):**

```nginx
add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
add_header X-Content-Type-Options "nosniff" always;
add_header X-Frame-Options "DENY" always;
add_header Referrer-Policy "strict-origin-when-cross-origin" always;
add_header Permissions-Policy "camera=(self), microphone=(), geolocation=()" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
add_header Cross-Origin-Resource-Policy "same-origin" always;
add_header X-Permitted-Cross-Domain-Policies "none" always;
add_header Content-Security-Policy "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; media-src 'self' blob:; upgrade-insecure-requests" always;
```

> `Cross-Origin-Resource-Policy: same-origin` yalnızca web ve API aynı origin'deyse uygundur. API ayrı bir alt alan adında çalışıyorsa `same-site` veya CORS ile uyumlu `cross-origin` kullanın; aksi halde tarayıcı API yanıtlarını engelleyebilir. `includeSubDomains` HSTS yalnızca tüm alt alan adları HTTPS ise kullanılmalıdır.

**Aşamalı geçiş:**

1. Önce `Content-Security-Policy-Report-Only` ile aynı politikayı yayımla; `report-uri /api/v1/csp-report` veya harici toplayıcı kullan.
2. 1-2 hafta raporları incele; Vite/React, kamera, PWA, blob indirme ve portal akışlarını test et.
3. İhlal kalmadıysa zorunlu CSP'ye geç; raporlamayı bir süre daha açık tut.
4. `style-src 'unsafe-inline'` gerekiyorsa koru; ileride nonce/hash'e geçmeyi değerlendir. `script-src 'unsafe-inline'` kullanma.

**Nginx rate limit örneği (`limit_req_zone` `http` bloğunda tanımlanır):**

```nginx
limit_req_zone $binary_remote_addr zone=auth:10m rate=10r/m;
limit_req_zone $binary_remote_addr zone=webhook:10m rate=60r/m;

location /api/v1/auth/ {
    limit_req zone=auth burst=5 nodelay;
    proxy_pass http://127.0.0.1:8081;
    include /etc/nginx/snippets/servis360-proxy.conf;
}

location = /api/v1/payments/webhook {
    limit_req zone=webhook burst=20 nodelay;
    proxy_pass http://127.0.0.1:8081;
    include /etc/nginx/snippets/servis360-proxy.conf;
}
```

**Güvenilir proxy ve gerçek istemci IP'si:** `Program.cs` içinde `ForwardedHeaders` etkinleştirilmiş, ancak `KnownProxies` ve `KnownIPNetworks` temizlenmiş durumda. Bu, API'ye doğrudan ulaşabilen herkesin `X-Forwarded-For` başlığını uydurarak hız sınırını ve `PLATFORM_LOGIN_LOCAL_ONLY` kontrolünü atlatabilmesi anlamına gelir. Yapılacaklar:

- `KnownProxies`/`KnownIPNetworks` temizlemeyi bırakın; nginx host'ta çalışıyorsa `127.0.0.1`, ayrı konteynerdeyse yalnızca o konteynerin IP'si veya Docker ağı güvenilir proxy olarak tanımlansın.
- API portunu yalnızca `127.0.0.1`/özel arayüze bağlayın; doğrudan internet erişimi olmadığını `ss -tulpn` ile doğrulayın.
- Nginx'te tek proxy için `proxy_set_header X-Forwarded-For $remote_addr;` ve `X-Forwarded-Proto $scheme;` kullanın; CDN varsa sağlayıcının güvenilir real-IP modülünü yapılandırın.
- Test: API'ye `X-Forwarded-For: 8.8.8.8` ile istek atın; platform girişi reddedilmeli ve hız sınırı istemci başına çalışmalı. Proxy yapılandırması değiştiğinde testi tekrarlayın.

**Kabul kriterleri:**

- `curl -I https://erp.example.com` tüm güvenlik başlıklarını gösterir.
- Tarayıcı konsolunda CSP ihlali yok; PWA kurulumu, kamera, giriş, belge yükleme/indirme ve portal akışı çalışır.
- `securityheaders.com` en az A; HSTS ve CSP doğru.
- Auth ve webhook limitleri testte 429 döndürür; meşru kullanıcı etkilenmez.
- Statik dosya yanıtlarında da `nosniff`/CSP kaybolmaz.
- Sahte `X-Forwarded-For` platform girişini veya hız sınırını atlatamaz.

**Efor:** 0,5-1 gün + 1-2 hafta rapor izleme.

### 10.2 MFA (TOTP)

**Mevcut durum (09.12.2026):** TOTP MFA uygulandı. `PlatformOwner`, `Owner` ve `Manager` için zorunlu; `Technician`/`Portal` için isteğe bağlı. 10 kurtarma kodu, replay koruması, hesap kilidi ve platform panelinden denetimli sıfırlama var. Aşağıdaki bölüm hedef tasarımın referansıdır; uygulama ayrıntıları "Uygulama notu"nda.

**Hedef:**

- `PlatformOwner` için zorunlu TOTP; `Owner`/`Manager` için varsayılan zorunlu, `Technician`/`Portal` için opsiyonel.
- 10 adet tek kullanımlık kurtarma kodu; hash'li, bir kez gösterilir.
- MFA kurulum, doğrulama, kapatma, kurtarma ve yönetici sıfırlama akışları.
- Tüm MFA olayları denetim ve güvenlik logunda.

**Veri modeli (örnek):**

```sql
ALTER TABLE "Users" ADD COLUMN "TotpSecretProtected" text NULL;
ALTER TABLE "Users" ADD COLUMN "TotpEnabledAt" timestamptz NULL;
ALTER TABLE "Users" ADD COLUMN "TotpLastStep" bigint NULL;

CREATE TABLE "UserMfaRecoveryCodes" (
    "Id" uuid PRIMARY KEY,
    "UserId" uuid NOT NULL REFERENCES "Users"("Id") ON DELETE CASCADE,
    "CodeHash" text NOT NULL,
    "UsedAt" timestamptz NULL,
    "CreatedAt" timestamptz NOT NULL
);
CREATE INDEX "IX_UserMfaRecoveryCodes_UserId" ON "UserMfaRecoveryCodes" ("UserId");
```

**Uygulama notu:** Gerçek şema `Users` üzerinde `MfaEnabled`, `TotpSecretProtected`, `MfaEnabledAt`, `LastTotpStep`, `FailedLoginCount` ve `LockoutEnd` alanlarını; kurtarma kodları `MfaRecoveryCodes` tablosunda `CodeHash`/`UsedAt` ile tutar. Challenge ve setup token'ları 5 dakikalık, Data Protection korumalı opak token'lardır ve yanıt gövdesinde döner. TOTP sırları `SanayiOtoServis.Totp.v1` purpose'u ile şifrelenir; kurtarma kodu `/auth/mfa/verify` içinde `code` alanıyla gönderilir.

**Uçlar:**

| Metot | Yol | Yetki | Açıklama |
|---|---|---|---|
| `GET` | `/api/v1/auth/mfa/status` | Oturum | Kullanıcının MFA durumu |
| `POST` | `/api/v1/auth/mfa/setup` | Oturum | Yeni sır + `otpauth://` URI üretir; sır bir kez döner |
| `POST` | `/api/v1/auth/mfa/enable` | Oturum | Kod doğrular, MFA'yı açar, kurtarma kodlarını döner |
| `POST` | `/api/v1/auth/mfa/disable` | Oturum + parola + kod | MFA'yı kapatır; oturumları yeniler |
| `POST` | `/api/v1/auth/mfa/recovery-codes` | Oturum + parola + kod | Yeni kurtarma kodları üretir |
| `POST` | `/api/v1/auth/mfa/verify` | Challenge token | TOTP veya kurtarma kodu ile girişin ikinci adımı |
| `POST` | `/api/v1/platform/users/{id}/mfa/reset` | `PlatformOwner` | Talep + gerekçe ile MFA sıfırlar; denetim |

**Giriş akışı:**

1. E-posta/parola doğrulanır.
2. MFA açıksa 5 dakikalık, `HttpOnly`, `Secure`, `SameSite=Lax` challenge çerezi oluşturulur; yanıt `{ mfaRequired: true }` döner. Oturum açılmaz.
3. `mfa/verify` çağrısında TOTP ±1 adım (30 sn) toleransla doğrulanır; `TotpLastStep` ile aynı kodun tekrarı engellenir.
4. Başarıda challenge silinir, normal oturum açılır, `MfaSucceeded` loglanır.
5. 5 başarısız denemede challenge iptal edilir; kullanıcı parolayı yeniden girmek zorunda kalır; olay loglanır.
6. Kurtarma kodu tek kullanımlıktır; kullanıldığında `UsedAt` yazılır ve kullanıcıya kalan kod sayısı gösterilir.

**Kriptografi:**

- 20 bayt rastgele sır; Base32; SHA-1/6 hane/30 sn (TOTP standardı) veya SHA-256 destekli kütüphane.
- Sır, Data Protection ile ayrı bir purpose (`SanayiOtoServis.Totp.v1`) kullanılarak şifrelenir; parola kasasıyla aynı protector kullanılmaz.
- Kurtarma kodları `PasswordHasher` veya HMAC-SHA256 + sunucu pepper ile hash'lenir; düz metin saklanmaz.
- Data Protection anahtar halkası yedeklenir; anahtar kaybı MFA sırrı kaybı demektir, yönetici sıfırlaması gerekir.

**Zorunluluk ve geçiş:**

- `MFA_REQUIRED_ROLES=PlatformOwner,Owner,Manager` yapılandırması.
- İlk 7 gün uyarı bandı + kurulum hatırlatması; sonra zorunlu.
- Platform sahibi için kurulum tamamlanana kadar platform paneli kısıtlı; kurtarma kodları alınmadan panel açılmaz.
- Kurtarma: çevrim dışı kodlar; kaybolursa iki kişi onaylı yönetici sıfırlaması (sunucu konsolu + DB kaydı + denetim).
- Destek girişi yapan platform kullanıcısı MFA'lı olmalı; destek oturumu 30-60 dakika.

**UI:**

- Profil → Güvenlik: durum, kurulum, QR/kod, kurtarma kodları, kapatma, yenileme.
- Giriş ikinci adımı: 6 haneli kod, "kurtarma kodu kullan", "yardım".
- Kurtarma kodları yazdırma/indirme; bir daha gösterilmez uyarısı.
- QR için `qrcode.react` gibi küçük bir bağımlılık veya manuel anahtar girişi.

**Testler:**

- Kurulum, yanlış kod, doğru kod, tekrar kullanılan kod, süre aşımı, saat kayması.
- Kurtarma kodu tek kullanım, tükenme, yenileme.
- 5 hatalı denemede challenge iptali ve kilitleme.
- MFA kapatma için parola + kod zorunluluğu.
- Yönetici sıfırlama denetimi; platform sahibinin başka platform sahibini sıfırlayamaması.
- Oturum iptali: MFA değişiminde eski oturumlar 401.

**Kabul kriterleri:** Platform sahibi MFA'sız giriş yapamaz; kurtarma kodları çalışır; tüm olaylar log/denetimde; lockout ve replay testleri geçer.

**Efor:** 3-5 gün. **Risk:** kullanıcı kilitlemesi, destek yükü, anahtar kaybı; kurtarma prosedürü olmadan yayına almayın.

### 10.3 Denetim ve güvenlik alarmları

**Mevcut durum:** `AuditEvents` var; merkezi log, alarm ve dış arşiv yok. Docker logları 20 MB × 5 dosyada dönüyor.

**Hedef:**

- Yapılandırılmış güvenlik olayları `stdout`'a JSON olarak yazılır; Promtail → Loki'ye taşınır.
- Grafana/Alertmanager kuralları kritik olaylarda Telegram/e-posta gönderir.
- `AuditEvents` dış arşive alınır; uygulama rolü UPDATE/DELETE yapamaz.

**Olay şeması:**

| Alan | Örnek | Not |
|---|---|---|
| `TimestampUtc` | `2026-12-03T10:15:30Z` | UTC, NTP |
| `EventType` | `LoginFailed`, `MfaVerifyFailed`, `SupportLogin` | Sabit sözlük |
| `Outcome` | `Success`, `Denied`, `Error` | |
| `Severity` | `Info`, `Warning`, `Critical` | Alarm eşlemesi |
| `UserId` | GUID veya null | E-posta yazma |
| `TenantId` | GUID veya null | |
| `Ip` | `203.0.113.10` | Proxy sonrası gerçek IP |
| `UserAgent` | kısa | PII riski düşük |
| `Path`, `Method` | `/api/v1/auth/login`, `POST` | |
| `CorrelationId` | `traceId` | Log korelasyonu |
| `Reason` | kısa açıklama | Parola/token yazma |

**Eklenecek olaylar:**

`LoginSucceeded`, `LoginFailed`, `PlatformLoginDenied`, `MfaChallengeIssued`, `MfaVerifyFailed`, `MfaEnabled`, `MfaDisabled`, `MfaRecoveryUsed`, `SupportLogin`, `PasswordRevealed`, `PasswordReset`, `UserProvisioned`, `RoleChanged`, `DocumentRejected`, `WebhookRejected`, `RateLimitRejected`, `ExportRequested`, `RetentionRun`.

**Uygulama adımları:**

1. `SecurityLog` için `LoggerMessage` tabanlı bir yardımcı ekle; `ILogger` kategori adı `Servis360.Security`.
2. `AuthEndpoints`, `PlatformEndpoints`, `DocumentStorage`, `BillingWorker` ve rate limiter `OnRejected` olaylarına log ekle.
3. Nginx access log formatına `request_time`, `upstream_response_time`, `request_id` ekle; gerçek IP'yi `X-Forwarded-For`/Cloudflare `CF-Connecting-IP` ile al.
4. `docker-compose.observability.yml` (veya ayrı compose profili) ile Loki, Promtail, Grafana, Alertmanager çalıştır; logları offsite S3'e de kopyala.
5. Alarm kurallarını kod olarak sakla (`deploy/observability/alerts.yml`); test alarmı gönder.
6. `AuditEvents` için ayrı DB rolü ve trigger; günlük dışa aktarma.

**Örnek LogQL alarmları:**

```logql
sum by (ip) (count_over_time({container="api"} | json | EventType="LoginFailed" [5m])) > 10
```

```logql
count_over_time({container="api"} | json | EventType="SupportLogin" [1m]) > 0
```

**Örnek PromQL alarmları:**

```promql
rate(nginx_http_requests_total{status=~"5.."}[5m])
  / rate(nginx_http_requests_total[5m]) > 0.01
```

```promql
node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"} < 0.20
```

**Audit bütünlüğü:**

- Uygulama rolü: `GRANT SELECT, INSERT ON "AuditEvents"`; `REVOKE UPDATE, DELETE`.
- `BEFORE UPDATE OR DELETE` trigger'ı hata fırlatır; tablo sahibi migration rolü ayrıdır.
- Günlük `COPY`/export → S3 Object Lock veya WORM depo; hash zinciri opsiyonel.
- Denetim kayıtları 2 yıl; erişim yalnızca `PlatformOwner` ve güvenlik rolü.

**Kabul kriterleri:** Test başarısız giriş 5 dakika içinde alarm üretir; loglarda parola/token yok; `AuditEvents` UPDATE/DELETE DB seviyesinde reddedilir; loglar 30 gün aranabilir, 1 yıl arşivde.

**Efor:** 2-4 gün.

### 10.4 Yedek şifreleme, offsite ve geri yükleme

**Mevcut durum (09.12.2026):** `scripts/backup.sh` PostgreSQL dump'ını, `data/documents` ve `data/keys` dizinlerini tek arşivde toplar; SHA-256 kontrol listesi üretir; `BACKUP_ENCRYPTION_PASSPHRASE_FILE` verilirse OpenSSL AES-256 ile şifreler; `BACKUP_RCLONE_REMOTE` verilirse offsite kopyalar. `scripts/restore.sh` arşivi geçici bir veritabanına geri yükler; `scripts/restore-test.sh` bunu otomatik çalıştırıp geçici DB'yi siler. Zamanlama, offsite kimlik bilgileri, saklama politikası ve yedek alarmı kuruluma bağlıdır. Aşağıdaki restic/systemd örneği daha güçlü bir alternatiftir.

**Hedef:**

- Günlük otomatik yedek; restic ile şifreli offsite depo; 30 günlük/12 aylık saklama.
- Haftalık `restic check`; üç aylık geri yükleme testi.
- Healthchecks.io ile ölü adam alarmı.
- Anahtar custody: restic parolası ve depo anahtarının çevrim dışı kopyası iki kişide; sunucudaki otomasyon kopyası root-only (`600`).

**Alternatif restic tabanlı script örneği (gelecek sürüm):**

```bash
#!/usr/bin/env bash
set -euo pipefail
umask 077

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

: "${RESTIC_REPOSITORY:?RESTIC_REPOSITORY tanimli degil}"
: "${RESTIC_PASSWORD_FILE:?RESTIC_PASSWORD_FILE tanimli degil}"
: "${HEALTHCHECK_URL:?HEALTHCHECK_URL tanimli degil}"

curl -fsS -m 10 "$HEALTHCHECK_URL/start" >/dev/null || true

cd "$PROJECT_ROOT"
docker compose exec -T db pg_dump -U oto_servis -d oto_servis -Fc > "$WORK/database.dump"
tar -C "$PROJECT_ROOT/data" -czf "$WORK/documents.tar.gz" documents
tar -C "$PROJECT_ROOT/data" -czf "$WORK/keys.tar.gz" keys

restic backup "$WORK" --tag servis360 --host "$(hostname)"
restic forget --keep-daily 30 --keep-monthly 12 --prune
restic check --read-data-subset=5%

curl -fsS -m 10 "$HEALTHCHECK_URL" >/dev/null
```

**Systemd timer (örnek):**

```ini
# /etc/systemd/system/servis360-backup.service
[Unit]
Description=Servis360 encrypted offsite backup
After=docker.service

[Service]
Type=oneshot
User=root
EnvironmentFile=/etc/servis360/restic.env
ExecStart=/opt/servis360/scripts/backup.sh
```

```ini
# /etc/systemd/system/servis360-backup.timer
[Unit]
Description=Daily Servis360 backup

[Timer]
OnCalendar=*-*-* 03:00:00 UTC
Persistent=true
RandomizedDelaySec=15m

[Install]
WantedBy=timers.target
```

**Windows/yerel yedek için şifreleme:**

- `age` veya GPG ile arşiv şifrele; özel anahtarı sunucuda bırakma.
- `7-Zip` AES-256 da kullanılabilir; parolayı komut satırına yazma, ortam dosyasından oku.
- Şifreli arşivi ayrı bir offsite konuma kopyala; anahtar yoksa geri dönüş yok.

**Geri yükleme testi:**

Bu sprintte eklenen otomatik prova:

```bash
BACKUP_ENCRYPTION_PASSPHRASE_FILE=/etc/servis360/backup-passphrase \
  ./scripts/restore-test.sh backups/servis360-20261209T030000Z.tar.gz.enc
```

Betik arşivi çözer, SHA-256 doğrular, `oto_servis_restore_test_*` adlı geçici veritabanına `pg_restore` yapar, satır sayılarını yazdırır ve geçici veritabanını siler. Canlı veritabanına dokunmaz. Tam geri yükleme için `RESTORE_DB=oto_servis_restore ./scripts/restore.sh <arşiv>` kullanılır; doğrulama sonrası bakım penceresinde canlı DB ve belge dizini kontrollü değiştirilir.

Manuel/staging provası:

1. Ayrı bir staging sunucusu/DB oluştur; üretim DB'sine dokunma.
2. `restic restore latest --target /srv/restore` (restic kullanılıyorsa).
3. `createdb oto_servis_restore`; `pg_restore -U oto_servis -d oto_servis_restore --clean --if-exists database.dump`.
4. Belgeleri ve `keys` dizinini geçici yola çıkar; API'yi test yapılandırmasıyla başlat.
5. Giriş, iş emri listesi, belge indirme, portal sahiplenme, MFA doğrulama ve denetim kaydı kontrolü yap.
6. Satır sayıları, son iş emri ve belge sayısını karşılaştır; tutanağı arşivle.
7. Test ortamını ve geçici anahtarları sil.

**Kabul kriterleri:** Son 30 günün tüm yedekleri başarılı; offsite kopya doğrulandı; restore testi geçti; Healthchecks 26 saat sessizlikte alarm veriyor; yedek şifreleme anahtarının çevrim dışı kopyası iki kişide, sunucudaki otomasyon kopyası root-only (`600`) ve depo erişimi ayrı.

**Efor:** 1-2 gün + test.

### 10.5 CSRF ve oturum sertleştirme

**Mevcut durum (09.12.2026):** Çift gönderim CSRF koruması uygulandı. API, oturum açılışında `oto-servis-csrf` çerezini üretir; frontend tüm yazma isteklerinde `X-CSRF-Token` başlığını gönderir. Giriş, portal/team kayıt, MFA challenge ve ödeme webhook'u istisnadır. `SessionStamp` iptali oturum öncesi uçlar dışında zorunludur. 14 günlük kayan oturum sürüyor; `__Host-` öneki, role göre süreler ve CSP açık.

**Uygulama notu:** Çerez `HttpOnly=false`, `SameSite=Lax`, üretimde `Secure`; token karşılaştırması sabit zamanlıdır. Frontend `api()` sarmalayıcısı başlığı otomatik ekler; doğrudan `fetch` kullanan belge yüklemeleri de güncellendi. Eski oturumlar için middleware eksik çerezi bir sonraki istekte tamamlar. Logout çerezi siler.

**Kalan uygulama adımları:**

1. Üretimde `__Host-oto-servis-session` ve `__Host-oto-servis-csrf` adlarına geç; `Path=/`, `Domain` yok.
2. Role göre idle/absolute oturum süreleri: `PlatformOwner` 30 dk/8 saat, Shop 8 saat/7 gün, Portal 7 gün/30 gün.
3. CSP başlığını nginx ve API yanıtlarına ekle; inline script/style envanterini çıkar.
4. Token yenileme UX'i: 403'te bir kez `/auth/csrf` benzeri uçtan token al ve isteği tekrarla.
5. Oturum listesi ve "tüm cihazları kapat" ekranı.

**Kabul kriterleri:** Token'sız cross-site POST 400/403; token'lı istek başarılı; webhook çalışır; oturum süresi testleri geçer; `__Host-` çerez tarayıcıda kabul edilir.

**Efor:** 2-3 gün.

### 10.6 Tenant izolasyonu ve RLS

**Mevcut durum:** `ITenantEntity` için global filtre var ve tenant yoksa fail-closed. Ancak 70'ten fazla `IgnoreQueryFilters` çağrısı ve global tablolar var; RLS yok; negatif test yok.

**Aşama 1 — Test ve allowlist (P1):**

- İki kiracı (A/B) ve her rol için test verisi oluştur.
- Tüm tenant uçlarında A'nın kimliğiyle B'nin kaynaklarına erişimi dene; `404/403` bekle.
- Liste uçlarında A'nın verisinin B'ye sızmadığını doğrula.
- `IgnoreQueryFilters` kullanan her çağrı için gerekçe + manuel `TenantId` kontrolü yaz; allowlist testi ekle.
- Global tablolar (`Vehicle`, `VehicleOwnership`, `Business`, `UserAccount`) için sahiplik/ilişki kontrolü testleri.
- Yetkisiz tüm `/api/v1` uçlarının `401` döndürdüğünü doğrula; `AllowAnonymous` allowlist'i.

**Aşama 2 — RLS (P2):**

- PostgreSQL'de tenant tablolarına `ENABLE ROW LEVEL SECURITY`.
- Her istek/transaction başında `SET LOCAL app.tenant_id = '<guid>'`; tenant yoksa boş string.
- Policy: `USING ("TenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)` ve `WITH CHECK`; tenant yoksa `NULL` döner ve satır görünmez.
- Platform uçları için ayrı `BYPASSRLS` rolü veya `app.is_platform` bayrağı; bayrağı yalnızca güvenilir platform bağlantısı set eder.
- Uygulama, migration ve yedek rolleri ayrı; uygulama rolü DDL yapamaz.
- RLS'in EF global filtresiyle birlikte çalıştığını test et; `IgnoreQueryFilters` RLS'i bypass etmez.

**Kabul kriterleri:** A→B erişimi her uçta reddedilir; RLS testleri yeşil; platform uçları işlevsel; migration/rollback dokümante.

**Efor:** Aşama 1: 2-3 gün; Aşama 2: 1-2 hafta.

### 10.7 Dosya yükleme ve kötü amaçlı içerik

**Mevcut durum:** 10 MB sınırı, dosya imzası, rastgele anahtar ve yol geçişi kontrolü var. AV, yeniden kodlama ve karantina yok.

**Hedef:**

- PDF/JPG/PNG/WebP için imza + AV taraması; görselleri yeniden kodla, EXIF/metadata temizle.
- Şüpheli dosyayı karantinaya al; kullanıcıya genel hata döndür; olayı logla.
- İndirmede `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff`; HTML/SVG yüklemeyi reddet.
- Dosya boyutu/türü sunucu tarafında; MIME ve uzantıya güvenme.

**Uygulama:**

- ClamAV'ı ayrı bir container/servis olarak çalıştır (`clamav/clamav`), `INSTREAM` ile tara; 25 MB üstü için sınır.
- Görselleri `ImageSharp`/`SkiaSharp` ile yeniden kodla; metadata'yı sil.
- PDF'ler için imza + AV; gerekirse `qpdf` ile yapısal temizlik.
- Karantina dizini ayrı; otomatik silme 30 gün; yönetici incelemesi.

**Kabul kriterleri:** EICAR test dosyası reddedilir; bozuk imza reddedilir; büyük dosya 413; temiz dosya yüklenir/indirilir; metadata temizlenir.

**Efor:** 1-2 gün.

### 10.8 Destek erişimi ve parola kasası

**Mevcut durum:** Platform sahibi destek girişi yapabiliyor, parola görüntüleyebiliyor/sıfırlayabiliyor; denetim kaydı var. Talep/onay/süre bağlantısı yok; kasa geri döndürülebilir.

**Hedef:**

- Destek girişi yalnızca açık bir destek talebi + işletme sahibi onayı + süre sınırı ile.
- Varsayılan salt okunur; yazma gerekiyorsa ayrı onay.
- Parola gösterme yerine sıfırlama; zorunluysa çift onay + kısa süreli görüntüleme + alarm.
- Kasa uzun vadede kaldırılır; onboarding tek kullanımlık davet/parola sıfırlama ile.

**Uygulama:**

- `SupportTicket` entity: tenant, açan, konu, durum, onaylayan, onay zamanı, son kullanma, platform aktörü, gerekçe.
- İşletme sahibi onayı: portal ekranı veya imzalı e-posta bağlantısı; token hash'li, tek kullanımlık, 24 saat.
- Destek oturumu 30-60 dakika; UI'da kalıcı "destek oturumu" bandı; çıkışta platform hesabına dönüş.
- Parola görüntüleme: talep + onay + gerekçe + 60 saniyelik görüntüleme; her görüntüleme alarmı.
- Kasa kaldırılana kadar: anahtar halkasını KMS/sertifika ile koru; iki kişi onayı; erişim raporu.

**Kabul kriterleri:** Onaysız destek girişi/parola görüntüleme reddedilir; süre dolunca oturum kapanır; tüm adımlar denetimde; işletme sahibi onayı olmadan erişim yok.

**Efor:** 3-5 gün (kasa kaldırma ayrı).

### 10.9 Bağımlılık ve tedarik zinciri

**Mevcut durum:** CI yok; `npm ci --no-audit`; imajlar digest ile pinlenmiyor; SBOM yok.

**Hedef:**

- CI'da build + test + güvenlik taraması; her PR'da bağımlılık ve secret kontrolü.
- Docker imajları digest ile pinli; üretim imajı imzalı/izlenebilir.
- Aylık bağımlılık güncellemesi; kritik CVE için 7 gün SLA.

**Örnek CI adımları (GitHub Actions):**

```yaml
- run: dotnet restore
- run: dotnet build --no-restore -c Release
- run: dotnet test --no-build -c Release
- run: dotnet list package --vulnerable --include-transitive
- run: npm ci
- run: npm audit --omit=dev
- run: npx gitleaks detect --source . --no-git
- run: trivy fs --exit-code 1 --severity HIGH,CRITICAL .
- run: trivy image --exit-code 1 --severity HIGH,CRITICAL servis360-api:test
```

**Ekler:**

- Dependabot/Renovate; haftalık PR.
- `packages.lock.json` / `package-lock.json` commit'li.
- SBOM: `syft`/`dotnet sbom`; artefaktla sakla.
- İmaj imzalama: `cosign` (opsiyonel, olgunluk arttıkça).

**Kabul kriterleri:** CI kırmızıysa merge yok; kritik CVE'de build fail; secret scanning temiz; SBOM arşivde.

**Efor:** 1-2 gün.

### 10.10 Docker ve host sertleştirme

**Mevcut durum:** `no-new-privileges`, localhost portları ve log rotasyonu var; container'lar root, kaynak limitleri ve read-only yok.

**Hedef:**

- API ve web non-root; `cap_drop: [ALL]`, `read_only: true`, `tmpfs`, `pids_limit`, `mem_limit`, `cpus`.
- İmajlar digest ile pinli; `latest` yok.
- Host: auditd, AIDE/Wazuh FIM, unattended-upgrades, NTP, LUKS, rootkit kontrolü.
- Docker daemon: kullanıcı ad alanları/rootless mümkünse; `/var/run/docker.sock` erişimi kısıtlı.

**Örnek Compose sertleştirme:**

```yaml
services:
  api:
    user: "app"                # imajdaki non-root kullanıcı adı; imaja göre doğrulayın
    read_only: true
    tmpfs:
      - /tmp
    cap_drop: [ALL]
    security_opt:
      - no-new-privileges:true
    pids_limit: 200
    mem_limit: 1g
    cpus: 1.5
```

> `read_only` ve non-root, uygulamanın yazdığı dizinleri (`/data/documents`, `/data/keys`, `/tmp`) volume/tmpfs olarak eklemeyi gerektirir. Önce staging'de test edin.

**Kabul kriterleri:** Container'lar non-root; `docker inspect` ile cap'ler kapalı; yazma dizinleri çalışıyor; host CIS kontrolleri geçiyor; imajlar digest pinli.

**Efor:** 1-2 gün.

## 11. 90 günlük öncelik planı

| Hafta | İş | Çıktı/Kanıt | Sorumlu |
|---|---|---|---|
| 1 | P0 sunucu/SSH/firewall, sır rotasyonu, yedek+restore, MFA (hosting/DNS/e-posta) | Komut çıktıları, restore tutanağı | Altyapı |
| 2 | Uygulama MFA iskeleti, CSRF, hesap kilitleme, oturum süreleri | Testler, demo | Backend |
| 3 | CSP Report-Only, nginx rate limit, WAF/CrowdSec, güvenlik başlıkları | Başlık testi, rapor | Backend/Altyapı |
| 4 | Merkezi log + minimum alarmlar, yedek offsite/şifreleme, Healthchecks | Alarm testi, yedek raporu | Altyapı |
| 5 | İki kiracılı izolasyon testleri, `IgnoreQueryFilters` allowlist | Test raporu | Backend |
| 6 | AV/dosya yükleme, webhook sertleştirme, destek talebi tasarımı | Testler, tasarım | Backend |
| 7 | CI + bağımlılık taraması + Docker sertleştirme | Yeşil pipeline, SBOM | DevOps |
| 8 | Saklama/silme job tasarımı, erişim gözden geçirmesi, olay tatbikatı | Dry-run raporu, tatbikat notu | Tüm ekip |
| 9-10 | RLS tasarımı/PoC, at-rest şifreleme, KMS/sertifika | PoC raporu, test | Backend/Altyapı |
| 11 | Sızma testi hazırlığı, bulguların triyajı | Kapsam ve plan | Tüm ekip |
| 12 | Sızma testi, düzeltmeler, DR tatbikatı, yayın onayı | Rapor, kapanış kanıtı | Tüm ekip |

> Bu takvim tek geliştirici için iyimserdir. Kaynak kısıtlıysa önce P0 + MFA + yedek + log/alarm + izolasyon testlerini tamamlayın; RLS ve at-rest şifrelemeyi erteleyin ama riski yazılı kabul edin.

## 12. Ölçüm ve kanıt

| Gösterge | Hedef | Ölçüm |
|---|---|---|
| MFA kapsamı | PlatformOwner/Owner/Manager %100 | Kullanıcı listesi + MFA durumu |
| Yedek başarısı | Son 30 gün %100 | Healthchecks/restic raporu |
| Geri yükleme testi | Üç ayda bir başarılı | Tutanak |
| Kritik açık | 0 | `dotnet list package`, `npm audit`, Trivy |
| Yama SLA | Kritik 7 gün, yüksek 30 gün | Issue/PR etiketleri |
| İzolasyon testleri | Tüm tenant uçları %100 | CI test raporu |
| Alarm fark etme | < 15 dakika | Alertmanager/Telegram zaman damgası |
| Olay müdahale | SEV-1 < 4 saat | Tatbikat/gerçek olay kaydı |
| Erişim gözden geçirmesi | Üç ayda bir %100 | İmzalı liste |
| Log kapsamı | Auth/admin/yedek %100 | Log şeması kontrolü |
| RPO/RTO | 24 saat / 4 saat (pilot) | Restore testi |

**Kanıt arşivi:** Her kontrol için tarih, sorumlu, komut/test çıktısı ve ekran görüntüsü tek bir klasörde (ör. `docs/security/kanit/`) tutulur. Bu klasör kişisel veri içermemeli; log parçaları maskelenmelidir.

## 13. Ekler

### 13.1 Eklenecek yapılandırma değişkenleri

| Değişken | Örnek | Açıklama |
|---|---|---|
| `ALLOWED_HOSTS` | `erp.example.com` | ASP.NET host filtering |
| `TRUSTED_PROXIES` | `127.0.0.1,::1` | Forwarded header güveni |
| `MFA_ISSUER` | `Servis360` | `otpauth://` etiketi |
| `MFA_REQUIRED_ROLES` | `PlatformOwner,Owner,Manager` | Zorunlu roller |
| `MFA_CHALLENGE_MINUTES` | `5` | Giriş ikinci adım süresi |
| `CSP_REPORT_URI` | `/api/v1/csp-report` | CSP rapor toplayıcı |
| `BACKUP_REPOSITORY` | `s3:...` | restic deposu |
| `BACKUP_PASSWORD_FILE` | `/etc/servis360/restic-password` | restic parolası |
| `ALERT_WEBHOOK_URL` | `https://...` | Telegram/Slack/e-posta webhook |
| `SECURITY_CONTACT` | `[GÜVENLİK E-POSTA]` | `security.txt` ve politika |

### 13.2 Doğrulama komutları

```bash
# Açık portlar
ss -tulpn

# Docker portları
docker compose ps

# TLS ve başlıklar
curl -I https://erp.example.com
curl -I https://erp.example.com/api/v1/health

# Sertifika
openssl s_client -connect erp.example.com:443 -servername erp.example.com </dev/null 2>/dev/null | openssl x509 -noout -dates

# Bağımlılıklar
dotnet list src/SanayiOtoServis.Api/SanayiOtoServis.Api.csproj package --vulnerable --include-transitive
cd web && npm audit --omit=dev

# Docker imaj taraması
trivy image <imaj>

# Yedek listesi/doğrulama
restic snapshots
restic check --read-data-subset=5%
```

### 13.3 Referanslar

- OWASP Top 10 (2021) ve OWASP ASVS 4.0/5.0.
- OWASP Cheat Sheet Series: Authentication, Session Management, CSRF, CSP, File Upload, Logging.
- NIST Cybersecurity Framework 2.0.
- CIS Benchmarks: Ubuntu Linux, Docker, PostgreSQL.
- 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK), Veri İhlali Bildirimi Hakkında Tebliğ, VERBİS.
- ISO/IEC 27001:2022 (olgunluk hedefi).
- ASP.NET Core Data Protection, Antiforgery ve Rate Limiting dokümantasyonu.
- PostgreSQL Row Security Policies dokümantasyonu.
- restic ve systemd timer dokümantasyonu.

### 13.4 Değişiklik kaydı

| Tarih | Sürüm | Değişiklik |
|---|---|---|
| 3 Aralık 2026 | 1.0 | İlk yol haritası; mevcut durum, tehdit modeli, tespit kataloğu, 90 günlük plan ve teknik uygulama planı. |
