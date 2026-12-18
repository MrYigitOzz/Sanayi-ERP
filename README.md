# Servis360 — Sanayi Oto Servis ERP

Bağımsız sanayi oto servisleri için tenant izolasyonlu, çevrim içi SaaS. Servis paneli ve araç sahibi portalı aynı ASP.NET Core API'yi kullanır; portal yanıtları ayrı ve kısıtlı DTO'lardan oluşur.

## Öne çıkanlar

- İşletme, ekip/rol, müşteri ve araç kayıtları; plaka geçmişi ve VIN zorunluluğu olmadan kalıcı araç kimliği.
- İş emri, eklenebilir/düzenlenebilir/silinabilir işçilik ve parça satırları, sonradan düzeltilebilen kilometre/şikâyet/not/usta bilgileri, onay, kalite kontrolü, teslim ve otomatik gelir kaydı.
- Randevu müsaitliği, kapasite kontrollü portal randevusu ve dolu saatlerde alternatif öneriler.
- Stok kartı (boyut/varyant ve kutu-paket içi adet dahil), depo hareketi, mal kabul ve iş emrinde parça kullanımında atomik stok düşümü; kalem düzenleme/silmede stok iadesi ve yeniden düşüm.
- İş kalemi ve iş emri üst bilgisi (kilometre, şikâyet, hasar/kabul, servis içi not, usta) değişikliklerinde kim, ne zaman, eski/yeni değer ve stok etkisi denetim kaydı.
- Portal daveti, araç sahibi hesabı, güncel servis iş emri, paylaşılan servis geçmişi ve süreli/geri alınabilir erişim izni.
- Plaka ile hızlı kabul; araç sahibine 7 gün geçerli, tek kullanımlık sahiplenme bağlantısı. Genel bakıştaki “Yeni iş emri” ve iş emirleri ekranındaki ana kabul akışı hızlı kabul formunu açar; müşteri, fotoğraf ve ilk kalem için ayrıntılı form ayrıca kullanılabilir.
- İş emri detayı süreç aşamasına göre düzenlenir: süreç takibi, servis özeti, işlem öncesi belgeler, arıza tespiti, iş kalemleri, araç sahibi bağlantısı, değişiklik ve durum geçmişi. Kalite kontrol ve sonrasında isteğe bağlı işlem sonrası fotoğraf/belge bölümü açılır.
- Platform sahibi tarafından işletme/hesap açma; şifreli parola kasası, parola görüntüleme, sıfırlama ve denetim kayıtlı destek girişi.
- Abonelik denemesi, fatura/ödeme denemeleri, imzalı webhook ve gecikme sonrası salt okunur erişim.
- PWA: telefona/tablete kurulabilir, çevrimdışı uygulama kabuğu; API yanıtları önbelleğe alınmaz.

## Yerel geliştirme

Docker Desktop veya Docker Engine ile proje kökünde:

```powershell
Copy-Item .env.example .env
docker compose up --build
```

- Web: `http://localhost:8081`
- API sağlık kontrolü: `http://localhost:8080/api/v1/health`
- API doğrudan: `dotnet run --project src/SanayiOtoServis.Api`
- Web geliştirme sunucusu: `cd web; npm install; npm run dev` (API `localhost:8080` adresinde olmalı)
- Yerel yedek: `.\scripts\backup.ps1` (PostgreSQL dump'ı, özel belgeler ve veri koruma anahtarlarını birlikte alır).

Yerel `.env` dosyasında `ASPNETCORE_ENVIRONMENT=Development` bırakılabilir. Telefonla aynı ağdan test edecekseniz `WEB_BIND=0.0.0.0` ayarlayın; varsayılan olarak web portu yalnızca `127.0.0.1` üzerinde dinlenir.

> Genel `/register` ucu kapalıdır. Yeni işletme ve çalışan hesapları yalnızca platform sahibi tarafından açılır. Araç sahibi portalı ve ekip üyeliği yalnızca tek kullanımlık davet bağlantısıyla açılabilir.

## Üretim kurulumu (VPS / Docker)

### 1. Sunucu ve DNS

- Ubuntu 24.04 LTS benzeri bir VPS, en az 2 vCPU / 4 GB RAM / 40 GB SSD önerilir.
- Docker Engine ve Compose plugin kurun.
- Alan adını (örn. `erp.example.com`) sunucunun genel IP'sine yönlendirin; 80 ve 443 portlarını açın.
- PostgreSQL portunu internete açmayın. Compose yalnızca `127.0.0.1:5433` dinler.

### 2. Sırlar ve ortam

```bash
cp .env.example .env
nano .env
chmod 600 .env
```

Mutlaka değiştirin:

```dotenv
POSTGRES_PASSWORD=<uzun-rastgele-sır>
ASPNETCORE_ENVIRONMENT=Production
CLIENT_ORIGIN=https://erp.example.com
PLATFORM_OWNER_EMAIL=owner@example.com
PLATFORM_OWNER_PASSWORD=<en-az-12-karakter-benzersiz-parola>
PLATFORM_LOGIN_LOCAL_ONLY=true
WEB_BIND=127.0.0.1
WEB_PORT=8081
```

- `CLIENT_ORIGIN` tam HTTPS adresi olmalıdır; birden fazla origin virgülle ayrılır.
- Üretimde çerezler `Secure` olur. HTTPS olmadan giriş çalışmaz.
- `PLATFORM_OWNER_*` yalnızca ilk platform sahibini oluşturur. Hesap oluştuktan sonra `PLATFORM_OWNER_PASSWORD` satırını `.env`'den kaldırıp `docker compose up -d` ile yeniden başlatabilirsiniz; mevcut hesabın parolası değişmez.
- `PLATFORM_LOGIN_LOCAL_ONLY=true` platform yöneticisi girişini yalnızca loopback ve özel ağ adreslerine kısıtlar. Varsayılan olarak açık bırakın.
- `.env` dosyasını asla depoya eklemeyin.

### 3. Servisi başlatma

```bash
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8081/api/v1/health
```

API açılışta şemayı `EnsureCreated` + idempotent migration adımlarıyla hazırlar ve platform sahibini oluşturur. İlk açılış loglarını izleyin:

```bash
docker compose logs -f api
```

### 4. HTTPS

Host üzerinde Nginx + Certbot ile TLS sonlandırma önerilir:

```bash
sudo apt install nginx certbot python3-certbot-nginx
sudo cp deploy/host-nginx-https.conf.example /etc/nginx/sites-available/servis360
sudo ln -s /etc/nginx/sites-available/servis360 /etc/nginx/sites-enabled/servis360
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d erp.example.com
```

Örnek dosyadaki `erp.example.com` ve sertifika yollarını kendi alan adınıza göre düzenleyin. Certbot sonrası HTTP otomatik HTTPS'e yönlenir. `deploy/nginx.conf` konteyner içi HTTP sunucusudur; TLS sonlandırmayı host Nginx yapar. Alternatif olarak Caddy/Traefik kullanabilirsiniz; `X-Forwarded-Proto` başlığını mutlaka iletin.

### 5. İlk giriş ve işletme açma

1. Platform yöneticisi girişi yayınlanan alan adında görünmez; API de bu girişi yalnızca loopback/özel ağdan kabul eder. İlk kurulumu sunucunun kendisinden veya ofis ağından yapın.
2. Uzaktan ilk kurulum gerekiyorsa `.env` içinde geçici olarak `PLATFORM_LOGIN_LOCAL_ONLY=false` ve `VITE_SHOW_PLATFORM_LOGIN=true` ayarlayıp `docker compose up -d --build` çalıştırın. Kurulum bitince iki değeri de kaldırıp yeniden başlatın.
3. Giriş ekranında **Platform yöneticisi girişi** bağlantısını seçin.
4. `PLATFORM_OWNER_EMAIL` / `PLATFORM_OWNER_PASSWORD` ile girin.
5. **İşletme oluştur** ile servis hesabını ve sahip hesabını açın; planı seçip liste fiyatı üzerinden özel indirim uygulayın.
6. Üretilen geçici parolayı kopyalayıp işletme sahibine güvenli bir kanaldan iletin.
7. Gerekirse işletme satırından kullanıcı ekleyin, parolayı yeniden görüntüleyin veya sıfırlayın.
8. Destek için **Destek girişi** kullanılabilir; bu işlem denetim kaydına yazılır. Destek oturumundan çıkış yaptığınızda önceki platform veya ekip hesabınıza dönersiniz.

### 6. Güncelleme

```bash
# Önce yedek alın
docker compose exec -T db pg_dump -U oto_servis oto_servis | gzip > backup-$(date +%F-%H%M).sql.gz
tar -czf data-$(date +%F-%H%M).tar.gz data/documents data/keys

docker compose build --pull
docker compose up -d
docker compose logs -f api
curl -fsS https://erp.example.com/api/v1/health
```

Migration'lar idempotenttir; yine de her sürüm öncesi yedek ve staging geri yükleme testi yapın.

### 7. Yedekleme ve geri yükleme

Üretimde `scripts/backup.sh` kullanın. Yedek; PostgreSQL dump'ını, `data/documents` dizinini, `data/keys` anahtar halkasını ve SHA-256 kontrol listesini tek arşivde toplar.

```bash
# Sunucuda bir kez: yalnızca root'un okuyabileceği güçlü bir parola dosyası
sudo install -d -m 700 /etc/servis360
openssl rand -base64 48 | sudo tee /etc/servis360/backup-passphrase >/dev/null
sudo chmod 600 /etc/servis360/backup-passphrase

# Günlük yedek (şifreli + offsite)
BACKUP_ENCRYPTION_PASSPHRASE_FILE=/etc/servis360/backup-passphrase \
BACKUP_RCLONE_REMOTE=offsite:servis360 \
BACKUP_DIR=/var/backups/servis360 \
  ./scripts/backup.sh
```

- `BACKUP_ENCRYPTION_PASSPHRASE_FILE` verilmezse arşiv **şifresiz** oluşur ve betik uyarır; üretimde zorunlu tutun. Parola dosyasını yedeklerden ayrı bir kasada saklayın; kaybı yedekleri açılamaz hale getirir.
- `BACKUP_RCLONE_REMOTE` verilmezse yedek yalnızca sunucuda kalır. `rclone config` ile S3/B2/uzak sunucu hedefi tanımlayıp offsite kopyayı açın.
- Varsayılan saklama 14 gündür (`BACKUP_RETENTION_DAYS`). Offsite tarafta ayrıca ömür/immutability politikası uygulayın.
- `data/keys`: ASP.NET Data Protection anahtar halkası. **Bu dizin kaybolursa MFA sırları ve eski kasada saklanan parolalar okunamaz**; kullanıcılar MFA'yı yeniden kurar, parolalar sıfırlanır. Veritabanıyla birlikte yedekleyin.
- Zamanlama örneği (cron): `15 3 * * * cd /opt/servis360 && BACKUP_ENCRYPTION_PASSPHRASE_FILE=/etc/servis360/backup-passphrase BACKUP_RCLONE_REMOTE=offsite:servis360 ./scripts/backup.sh >> /var/log/servis360-backup.log 2>&1`
- Geri yükleme provası: `scripts/restore-test.sh backups/servis360-....tar.gz.enc`. Betik arşivi çözer, SHA-256 doğrular, geçici bir veritabanına `pg_restore` yapar, tablo sayılarını yazdırır ve geçici veritabanını siler. **Canlı veritabanına dokunmaz.**
- Gerçek geri yükleme: `RESTORE_DB=oto_servis_restore scripts/restore.sh <arşiv>`. Doğrulama sonrası bakım penceresinde canlı veritabanı ve belge dizini kontrollü şekilde değiştirilir.
- `scripts/backup.ps1` yalnızca Windows geliştirme makinesi içindir; şifreleme ve offsite kopya içermez. Üretimde kullanmayın.

### 8. Mobil / PWA

- HTTPS zorunludur; telefonda tarayıcı menüsünden **Ana ekrana ekle** ile kurulabilir.
- Servis çalışanı kamera ile barkod tarama kullanabilir; Nginx `Permissions-Policy` ayarında `camera=(self)` açıktır.
- Servis çalışanı alanında kamera erişimi yalnızca kullanıcı izniyle ve HTTPS altında çalışır.
- Çevrimdışıyken yalnızca uygulama kabuğu açılır; iş emri/stok işlemleri için bağlantı gerekir. API yanıtları service worker tarafından önbelleğe alınmaz.

## Hesap ve parola modeli

- Genel kayıt kapalıdır; hesaplar platform sahibi tarafından açılır.
- Parolalar ASP.NET `PasswordHasher` ile hash'lenir. Kurtarılabilir `AccountPasswordSecret` kasası varsayılan olarak **kapalıdır** (`ALLOW_PASSWORD_REVEAL=false`); açıkken ASP.NET Data Protection anahtarlarıyla şifrelenir. Kapalıyken yeni parolalar yalnızca hash'lenir ve parola değişiminde eski kasa kaydı silinir.
- Parola sıfırlama her kurulumda platform panelinden yapılır ve `AuditEvent` olarak kaydedilir. Parola görüntüleme yalnızca `ALLOW_PASSWORD_REVEAL=true` iken kullanılabilir.
- Sıfırlama `SessionStamp` değerini yeniler; kullanıcının açık oturumları sonraki istekte kapanır.
- Platform sahibi başka bir platform sahibinin parolasını göremez/sıfırlayamaz.
- Parolalar hiçbir zaman log'a, tarayıcı `localStorage`'ına veya API yanıtı dışındaki bir yere yazılmaz. Geçici parolayı kopyaladıktan sonra güvenli kanaldan iletin.
- **İki adımlı doğrulama (TOTP):** platform sahibi, işletme sahibi (Owner) ve yönetici (Manager) hesaplarında zorunludur; ilk girişte authenticator kurulumu istenir. 10 adet tek kullanımlık kurtarma kodu üretilir. Kayıp cihazda platform panelinden **MFA sıfırla** kullanılır; işlem denetim kaydına yazılır ve açık oturumları kapatır.
- Girişte 5 başarısız denemeden sonra hesap 15 dakika kilitlenir; MFA kodu denemeleri de aynı sayaca dahildir. Kilit, platform panelinden MFA sıfırlama ile kaldırılabilir.

## İzleme ve sağlık kontrolleri

- `GET /api/v1/health` yalnızca sürecin ayakta olduğunu bildirir; bağımlılık denetlemez (liveness).
- `GET /api/v1/health/ready` PostgreSQL bağlantısını ve belge dizininin yazılabilirliğini denetler (readiness). Ters proxy/uptime izleme bu adresi kullanmalıdır.
- API her isteği yöntem, yol, durum kodu, süre ve `X-Request-Id` ile loglar. Hata yanıtları `traceId` içerir; kullanıcıdan gelen kimlikle `docker compose logs api` üzerinde eşleştirin.
- Compose logları `json-file` ile 20 MB × 5 dosya döndürülür. Üretimde logları merkezi bir toplayıcıya (Loki/CloudWatch/Elastic) gönderin; disk dolmasını önleyin.
- Minimum alarm seti: `/health/ready` 2 dakika boyunca başarısız, 5xx oranı %1 üzeri, yedek betiği başarısız, disk kullanımı %80 üzeri, TLS sertifika bitişine 14 günden az.
- `X-Request-Id` istemci tarafından gönderilirse yanıt başlığında aynı değer döner; log korelasyonu için kullanılabilir.

## Denetim kayıtları

- Kritik işlemler PostgreSQL'deki `AuditEvents` tablosuna yazılır. Her kayıt zaman, işletme (`TenantId`), kullanıcı, varlık türü/kimliği, alan adı, önceki/yeni değer ve gerekçe alanlarını taşır.
- Platform düzeyindeki işlemler `TenantId = null` ile tutulur; işletme işlemleri ilgili işletmeye bağlanır.
- Kayıtlar sunucu tarafında; parola görüntüleme/sıfırlama, destek girişi, abonelik planı değişikliği, iş emri durumu, iş emri bilgi/kalem değişiklikleri ve müşteri/araç düzenlemeleri sırasında oluşturulur. Uygulama arayüzünden silinemez.
- Platform sahibi, **İşletme yönetimi → Denetim kaydı** ekranından son 200 kaydı görüntüleyebilir ve işletmeye göre filtreleyebilir. `GET /api/v1/platform/audit` ucu yalnızca `PlatformOwner` yetkisiyle açıktır.
- Saklama süresi ve yedekleme PostgreSQL yedek politikasına bağlıdır; üretimde `AuditEvents` tablosunu diğer işletme verileriyle birlikte yedekleyin.

## Araç sahibi veri kontrolü

- Servis, plaka/VIN ile anında iş emri açabilir; araç sahibi henüz hesap açmamış olabilir.
- İş emri detayından veya hızlı kabul sonucundan 7 gün geçerli, tek kullanımlık sahiplenme bağlantısı üretilir.
- Bağlantı e-posta ile sınırlandırılabilir. Araç sahibi yeni hesap açabilir veya mevcut hesabıyla giriş yapıp aracı hesabına bağlayabilir.
- Hesap açıldığında plaka ile hızlı kabulde "Araç Sahibi" olarak oluşturulan müşteri kaydı, hesabın ad soyad ve e-posta bilgileriyle güncellenir; gerçek ad ve firma kayıtları korunur. Daha önce sahiplenilmiş placeholder kayıtlar için veri göçü uygulanır.
- Sahiplenme sonrası araç, portalda görünür; servis geçmişi için 1/7/30/90 gün veya süresiz paylaşım izni verilebilir, belge paylaşımı ayrıca seçilir.
- Servis içi notlar, maliyetler ve diğer müşterilerin bilgileri portal DTO'larına dahil edilmez.

## Yapılandırma

| Değişken | Açıklama |
| --- | --- |
| `POSTGRES_PASSWORD` | PostgreSQL parolası; üretimde güçlü ve benzersiz olmalı. |
| `ASPNETCORE_ENVIRONMENT` | Üretimde `Production`; `Secure` çerez ve hata ayrıntısı davranışını etkiler. |
| `CLIENT_ORIGIN` | API'ye izinli tarayıcı origin'i; HTTPS adresi, virgülle çoklu değer. |
| `PLATFORM_OWNER_EMAIL`, `PLATFORM_OWNER_PASSWORD` | İlk platform sahibi hesabının açılışta oluşturulması. İkisi birlikte gerekir. |
| `PLATFORM_LOGIN_LOCAL_ONLY` | `true` iken platform yöneticisi girişi yalnızca loopback/özel ağdan kabul edilir. Varsayılan `true`; yalnızca ek bir erişim kapısı varsa kapatın. |
| `ALLOW_PASSWORD_REVEAL` | `true` iken platform sahibi kasada saklanan parolayı görüntüleyebilir. Üretimde varsayılan `false`; parola sıfırlama akışını kullanın. |
| `VITE_SHOW_PLATFORM_LOGIN` | Web derlemesinde platform giriş bağlantısını zorla gösterir (`true`) veya gizler (`false`). Boş bırakılırsa yalnızca localhost/özel IP üzerinde görünür. |
| `WEB_BIND`, `WEB_PORT`, `API_PORT` | Yerel port yayınları. Üretimde web'i `127.0.0.1` üzerinde bırakıp TLS proxy kullanın. |
| `PAYMENT_WEBHOOK_SECRET` | HMAC-SHA256 webhook imzası için sağlayıcı sırrı. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_ENABLE_SSL` | Davet/hatırlatma e-postaları. Tanımlanmazsa iletiler outbox'ta bekler. |
| `DOCUMENT_STORAGE_PATH`, `DATA_PROTECTION_PATH` | Özel belgeler ve anahtar halkası için kalıcı disk dizinleri. Compose `./data` altını bağlar. |

Abonelik ücreti işletme oluşturulurken seçilen planın liste fiyatı ve varsa özel indirimle belirlenir. Her plan aylık ve yıllık olmak üzere iki dönemde sunulur; yıllık fiyat 10 aylık tutara denk gelir ve tek faturada 12 aylık kullanımı kapsar. Plan yükseltmeleri modül ve kullanıcı erişimini hemen günceller. Plan düşürmeleri ve fatura dönemi değişiklikleri, dönem için satın alınan plan ve fiyatın faturasını değiştirmemek için sunucu tarafında mevcut dönemin sonuna ertelenir; dönem sonuna kadar mevcut plan ve fiyat korunur, yeni plan sonraki dönemden itibaren uygulanır. Planlanan değişiklik abonelik ekranında gösterilir ve dönem sonundan önce iptal edilebilir. İşletmeye tanımlı mutlak aylık indirim korunur, yalnızca plan liste fiyatı değişir. Dönem ücreti 0 olan kayıtlarda deneme sonrasında otomatik ücret üretilmez. Ödeme sağlayıcısı bağlı değilken checkout ucu 503 döner; fatura ve ödeme denemesi kayıtları oluşur.

Plan kapsamı API ve arayüzde birlikte uygulanır: **Başlangıç** iş emri ve müşteri yönetimini, **Profesyonel** buna ek olarak stok, randevu, gelir/gider, ekip ve araç sahibi portalını, **Kurumsal** ise gelişmiş raporları, çoklu şubeyi ve öncelikli desteği içerir. Başlangıç en fazla 1, Profesyonel en fazla 10 kullanıcıya izin verir; Kurumsal kullanıcı sınırı yoktur. Planda olmayan bir uç çağrıldığında API `403` döner; menü ve hızlı işlemler de plana göre gizlenir.

## Veritabanı ve ölçekleme notları

- Şema, `EnsureCreated` sonrasında `Data/Migrations` altındaki idempotent SQL migration'larıyla güncellenir. Gerçek müşteri verisi öncesi staging'de migration ve geri yükleme provası yapın.
- Uygulama tek API örneği ve yerel disk storage için tasarlanmıştır. Yatay ölçeklemede `IDocumentStorage` için object storage adaptörü, paylaşılan Data Protection anahtar deposu ve oturum/rate-limit için dağıtık altyapı gerekir.
- `docker compose down -v` veritabanı hacmini siler; yedek almadan çalıştırmayın.
- Tam muhasebe, e-Fatura/e-Arşiv, çevrim dışı eşitleme, WhatsApp destek kanalı, yapay zekâ arıza analizi ve tedarikçi pazaryeri kapsam dışıdır.

## Güvenlik

- [Güvenlik politikası ve açık bildirimi](SECURITY.md)
- [Güvenlik yol haritası](docs/security/guvenlik-yol-haritasi.md)
- [Olay müdahale planı](docs/security/olay-mudahale-plani.md)

Yol haritası; mevcut kontrolleri, tehdit modelini, tespit alarmlarını, 90 günlük öncelikleri ve MFA/CSP/yedek şifreleme gibi teknik uygulama adımlarını içerir. Güvenlik açığı bildirimi için `[GÜVENLİK E-POSTA]` adresi yayın öncesi doldurulmalıdır.

## Hukuki metinler

Yayın öncesi taslaklar `docs/legal/` altında:

- [KVKK Aydınlatma Metni](docs/legal/01-kvkk-aydinlatma-metni.md)
- [Gizlilik Politikası](docs/legal/02-gizlilik-politikasi.md)
- [Kullanım Şartları](docs/legal/03-kullanim-sartlari.md)
- [Veri İşleyen Sözleşmesi](docs/legal/04-veri-isleyen-sozlesmesi.md)
- [Pilot Sözleşmesi](docs/legal/05-pilot-sozlesmesi.md)
- [Hukuki metinler dizini ve yayın kontrol listesi](docs/legal/README.md)

Metinler taslaktır. Yayımlamadan önce şirket bilgileri, alt veri işleyenler, sunucu lokasyonları ve ticari koşullar doldurulmalı; KVKK, ticaret hukuku ve sözleşmeler konusunda uzman bir avukat tarafından incelenmelidir.

## Kabul öncesi kontrol listesi

- [ ] HTTPS ve `CLIENT_ORIGIN` doğru; HTTP otomatik HTTPS'e yönleniyor.
- [ ] Güçlü PostgreSQL parolası; DB portu internete kapalı.
- [ ] Platform sahibi girişi ve işletme açma test edildi.
- [ ] Parola görüntüleme/sıfırlama ve destek girişi denetim kaydında görünüyor.
- [ ] Plaka ile hızlı kabul → sahiplenme bağlantısı → portal hesabı → servis geçmişi akışı test edildi.
- [ ] `data/keys` ve `data/documents` yedeği alınıyor; geri yükleme provası yapıldı.
- [ ] Mobil kurulum ve kamera/barkod tarama HTTPS altında test edildi.
- [ ] KVKK/sözleşme metinleri hukukçu tarafından incelendi; şirket, sağlayıcı ve pilot bilgileri dolduruldu.
- [x] Platform yöneticisi, işletme sahibi ve yönetici hesaplarında MFA zorunlu (TOTP + kurtarma kodları).
- [x] CSRF çift gönderim token'ı, giriş/MFA hız sınırı ve 5 denemede hesap kilidi etkin.
- [x] Sağlık hazırlık ucu, istek logları ve `X-Request-Id` korelasyonu etkin.
- [x] `dotnet build/test` ve `npm ci/build` için GitHub Actions CI eklendi.
- [ ] CSP başlığı ve ters proxy düzeyinde ek hız sınırları etkin.
- [ ] Merkezi log, minimum alarm seti ve yedek takibi çalışıyor.
- [ ] Yedekler şifreli/offsite; `scripts/restore-test.sh` ile geri yükleme testi başarıyla tamamlandı.
- [ ] İki kiracılı negatif izolasyon testleri geçti.
- [ ] Olay müdahale planı ve KVKK bildirim akışı tatbikatı yapıldı.
- [ ] `[GÜVENLİK E-POSTA]`, `security.txt` ve güvenlik açığı bildirim süreci yayımlandı.
- [ ] Gerçek veriyle pilot onayı tamamlandı.
