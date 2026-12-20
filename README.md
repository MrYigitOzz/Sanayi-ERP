# Servis360 — Sanayi Oto Servis ERP

Bağımsız sanayi oto servisleri için tenant izolasyonlu, çevrim içi SaaS. Servis paneli ve araç sahibi portalı aynı ASP.NET Core API'yi kullanır; portal yanıtları ayrı ve kısıtlı DTO'lardan oluşur.

## Öne çıkanlar

- İşletme, ekip/rol, müşteri ve araç kayıtları; plaka geçmişi ve VIN zorunluluğu olmadan kalıcı araç kimliği.
- Bireysel ve firma/filo müşteri kartları: vergi no/dairesi, yetkili kişi, gerekçeli düzenleme (denetim kaydı) ve KVKK dışa aktarma/anonimleştirme kapsamı.
- İş emri, eklenebilir/düzenlenebilir/silinabilir işçilik ve parça satırları, sonradan düzeltilebilen kilometre/şikâyet/not/usta bilgileri, onay, kalite kontrolü, teslim ve otomatik gelir kaydı.
- Randevu müsaitliği, kapasite kontrollü portal randevusu ve dolu saatlerde alternatif öneriler; haftalık takvim görünümü ve randevudan tek adımda iş emri açma.
- Stok kartı (boyut/varyant ve kutu-paket içi adet dahil), depo hareketi, mal kabul ve iş emrinde parça kullanımında atomik stok düşümü; kalem düzenleme/silmede stok iadesi ve yeniden düşüm.
- Tedarikçi dizini, kritik stoklardan tedarikçiye göre gruplanmış satın alma önerisi ve barkodlu mal kabulü.
- Excel/CSV içe aktarma sihirbazı: müşteri, araç ve stok listelerini sütun eşleştirme ve satır doğrulamasıyla önizleyip seçerek aktarma; tek kayıt için hızlı form ve aktarım geçmişi.
- İş kalemi ve iş emri üst bilgisi (kilometre, şikâyet, hasar/kabul, servis içi not, usta) değişikliklerinde kim, ne zaman, eski/yeni değer ve stok etkisi denetim kaydı.
- Portal daveti, araç sahibi hesabı, güncel servis iş emri, paylaşılan servis geçmişi ve süreli/geri alınabilir erişim izni.
- Plaka ile hızlı kabul; araç sahibine 7 gün geçerli, tek kullanımlık sahiplenme bağlantısı. Genel bakıştaki “Yeni iş emri” ve iş emirleri ekranındaki ana kabul akışı hızlı kabul formunu açar; müşteri, fotoğraf ve ilk kalem için ayrıntılı form ayrıca kullanılabilir.
- İş emri detayı süreç aşamasına göre düzenlenir: süreç takibi, servis özeti, işlem öncesi belgeler, arıza tespiti, iş kalemleri, araç sahibi bağlantısı, değişiklik ve durum geçmişi. Kalite kontrol ve sonrasında isteğe bağlı işlem sonrası fotoğraf/belge bölümü açılır.
- Platform sahibi tarafından işletme/hesap açma; şifreli parola kasası, parola görüntüleme, sıfırlama ve denetim kayıtlı destek girişi.
- Abonelik denemesi, fatura/ödeme denemeleri, imzalı webhook ve gecikme sonrası salt okunur erişim.
- Ödeme yöntemli kasa hareketleri, iş emrinde kısmi tahsilat ve kalan tutarın teslimatta otomatik gelir kaydı; sayılan nakit ile karşılaştırmalı, yazdırılabilir gün sonu Z raporu.
- Teslimde garanti süresi/kilometre kaydı; hızlı kabul, iş emri ve araç listesinde aktif garanti uyarısı, portalda araç sahibine garanti görünürlüğü.
- PWA: telefona/tablete kurulabilir, çevrimdışı uygulama kabuğu; API yanıtları önbelleğe alınmaz.
- Ctrl+K komut paleti: müşteri, araç, iş emri, stok ve sayfalar arasında klavyeyle hızlı arama ve doğrudan açma.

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

### Uçtan uca testler (Playwright)

Playwright testleri giriş/MFA, toplu veri aktarımı, plaka ile iş emri açma, genel arama (Ctrl+K), iş emri sekmeleri ve kalem ekleme, firma müşteri kartı, bildirim ayarları ve gün sonu akışlarını gerçek API ve PostgreSQL üzerinde çalıştırır. Deterministik test kiracısı yalnızca `E2E_SEED=1` **ve** `ASPNETCORE_ENVIRONMENT=Development` olduğunda oluşturulur; üretim ortamında bayrak yanlışlıkla açılsa bile seed çalışmaz.

```bash
# Git Bash / WSL: test kiracısını açar, testleri çalıştırır, API'yi seed kapalı halde yeniden başlatır
./scripts/e2e.sh
```

- Test kiracısı: `e2e-servis` (`e2e.owner@servis360.test`, `e2e.tech@servis360.test`). Parolalar ve TOTP anahtarı yalnızca test içindir; gerçek işletmede kullanılmamalıdır.
- Testler aynı kiracıyı yeniden kullanır ve her çalıştırmada yeni test kayıtları bırakır; üretim veritabanına karşı çalıştırmayın.
- Doğrudan `npm run e2e` çalıştırmak için API `E2E_SEED=1` ile başlatılmış ve web `E2E_BASE_URL` adresinde erişilebilir olmalıdır. MFA tekrar koruması nedeniyle art arda çalıştırmalarda API'yi yeniden başlatın veya `scripts/e2e.sh` kullanın.
- Windows'ta varsayılan olarak kurulu Chrome kullanılır; `E2E_CHANNEL=msedge` ile Edge seçilebilir. CI, Playwright'ın kendi Chromium derlemesini kurar.
- Rapor: `cd web; npm run e2e:report`.

## Demo hesapları (yerel geliştirme)

`ASPNETCORE_ENVIRONMENT=Development` iken API açılışta üç demo işletmeyi ve bir demo platform yöneticisini otomatik oluşturur (`DEMO_SEED=0` ile kapatılır; Production ortamında yalnızca açıkça `DEMO_SEED=1` verilirse çalışır). Demo abonelikleri ilgili pakette **%100 indirimli (ücret 0)** ve aktiftir; bu yüzden fatura oluşmaz. Parolalar her API açılışında aşağıdaki değerlere döner. Yerelde HTTP üzerinden çalıştırırken `ASPNETCORE_ENVIRONMENT=Development` kullanın; Production modunda oturum çerezi `Secure`/`__Host-` olduğu için HTTPS gerekir.

| Paket | İşletme | Kısa ad | E-posta | Parola |
| --- | --- | --- | --- | --- |
| Başlangıç (`starter`) | Demo Başlangıç Oto Servis | `demo-starter` | `demo.starter@servis360.test` | `DemoStarter!2026` |
| Profesyonel (`professional`) | Demo Profesyonel Oto Servis | `demo-professional` | `demo.professional@servis360.test` | `DemoProfessional!2026` |
| Kurumsal (`enterprise`) | Demo Kurumsal Oto Servis | `demo-enterprise` | `demo.enterprise@servis360.test` | `DemoEnterprise!2026` |

- Ortak adres: **Cumhuriyet Mahallesi İstiklal Caddesi, Gebze / Kocaeli 41400**
- Telefonlar: `0262 111 11 11` · `0262 222 22 22` · `0262 333 33 33`

**Platform yöneticisi:** `platform.demo@servis360.test` / `DemoPlatform!2026`

- Platform girişi yalnızca localhost/özel ağ üzerinden görünür ve kabul edilir; ilk girişte authenticator (MFA) kurulumu istenir.
- Demo işletmelerinin kullanıcıları için MFA zorunlu değildir; isteyen Hesap ayarlarından etkinleştirebilir.

> Bu hesaplar yalnızca geliştirme ve demo amaçlıdır. Üretim ortamında `DEMO_SEED` açık bırakılmamalı ve bu parolalar kullanılmamalıdır.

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
# data-init servisi bind mount sahipliğini API'nin root olmayan
# "app" kullanıcısına (UID 1654) otomatik devreder.
docker compose up -d --build
docker compose ps
curl -fsS http://127.0.0.1:8081/api/v1/health
```

> Compose ağı `.env` içindeki `DOCKER_SUBNET` ile sabitlenir (varsayılan `172.28.0.0/24`) ve API `X-Forwarded-For` başlığına yalnızca bu ağdan güvenir. Alt ağı değiştirirseniz `FORWARDED_TRUSTED_NETWORKS` değerini de aynı CIDR yapın ve `docker compose down && docker compose up -d` ile tüm konteynerleri yeniden oluşturun; yalnızca ağı yeniden oluşturmak konteyner DNS kayıtlarını bozabilir.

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

Örnek dosyadaki `erp.example.com` ve sertifika yollarını kendi alan adınıza göre düzenleyin. Certbot sonrası HTTP otomatik HTTPS'e yönlenir. `deploy/nginx.conf` konteyner içi HTTP sunucusudur; TLS sonlandırmayı host Nginx yapar. Alternatif olarak Caddy/Traefik kullanabilirsiniz; `X-Forwarded-Proto` başlığını mutlaka iletin. Konteyner web sunucusu bu başlığı API'ye koruyarak aktarır; doğrudan HTTP erişiminde `$scheme` kullanılır.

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

Üretimde tek seferlik kurulum betiğiyle parola dosyası, cron ve logrotate hazırlanır:

```bash
cd /opt/servis360
sudo BACKUP_RCLONE_REMOTE=offsite:servis360 ./scripts/setup-production-ops.sh
```

Betik `/etc/servis360/backup-passphrase` (root-only, rastgele 48 byte), `/etc/servis360/backup.env`, günlük 03:15 yedeği ve 5 dakikalık ops-check cron'unu oluşturur. Ayrıntılı adımlar: [üretim operasyon rehberi](docs/operations/uretim-operasyon.md).

- `BACKUP_ENCRYPTION_PASSPHRASE_FILE` verilmezse arşiv **şifresiz** oluşur ve betik uyarır; üretimde zorunlu tutun. Parola dosyasını yedeklerden ayrı bir kasada saklayın; kaybı yedekleri açılamaz hale getirir.
- `BACKUP_RCLONE_REMOTE` verilmezse yedek yalnızca sunucuda kalır. `rclone config` ile S3/B2/uzak sunucu hedefi tanımlayıp offsite kopyayı açın; `/etc/servis360/ops.env` içinde `BACKUP_REQUIRE_OFFSITE=1` yapın.
- Varsayılan saklama 14 gündür (`BACKUP_RETENTION_DAYS`). Offsite tarafta ayrıca ömür/immutability politikası uygulayın.
- Başarılı yedekten sonra `BACKUP_DIR/.last-success` yazılır; ops-check yedek tazeliğini bu işaretin zamanına göre denetler. Offsite kopya başarısızsa işaret güncellenmez.
- `data/keys`: ASP.NET Data Protection anahtar halkası. **Bu dizin kaybolursa MFA sırları ve eski kasada saklanan parolalar okunamaz**; kullanıcılar MFA'yı yeniden kurar, parolalar sıfırlanır. Veritabanıyla birlikte yedekleyin ve gerçek geri yüklemede `RESTORE_KEYS_DIR` ile hedef diziye kopyalayın.
- Geri yükleme provası: `scripts/restore-test.sh /var/backups/servis360/servis360-....tar.gz.enc`. Betik arşivi çözer, SHA-256 doğrular, geçici bir veritabanına `pg_restore` yapar, belgeleri ve anahtar halkasını geçici dizinlere çıkarır, tablo sayılarını yazdırır ve geçici veritabanını siler. **Canlı veritabanına dokunmaz.**
- Gerçek geri yükleme: `RESTORE_DB=oto_servis_restore RESTORE_DOCUMENTS_DIR=/srv/restore/documents RESTORE_KEYS_DIR=/srv/restore/keys scripts/restore.sh <arşiv>`. Doğrulama sonrası bakım penceresinde canlı veritabanı, belge dizini ve `data/keys` birlikte değiştirilir; anahtar halkası olmadan MFA ve parola kasası açılamaz. Ayrıntılı sıra: [üretim operasyon rehberi](docs/operations/uretim-operasyon.md).
- `scripts/backup.ps1` yalnızca Windows geliştirme makinesi içindir; şifreleme ve offsite kopya içermez. Üretimde kullanmayın.

### 8. Mobil / PWA

- HTTPS zorunludur; telefonda tarayıcı menüsünden **Ana ekrana ekle** ile kurulabilir.
- Servis çalışanı kamera ile barkod tarama kullanabilir; Nginx `Permissions-Policy` ayarında `camera=(self)` açıktır.
- Servis çalışanı alanında kamera erişimi yalnızca kullanıcı izniyle ve HTTPS altında çalışır.
- Çevrimdışıyken yalnızca uygulama kabuğu açılır; iş emri/stok işlemleri için bağlantı gerekir. API yanıtları service worker tarafından önbelleğe alınmaz.

## Platform yönetimi

- İşletme oluşturma, kullanıcı ekleme, geçici parola görüntüleme/sıfırlama, MFA sıfırlama ve **gerekçeli** destek girişi.
- **İşletme yaşam döngüsü:** Aktif / Askıda / Kapalı. Askıdaki işletme yalnızca görüntüleme yapabilir (yazma `423`), kapalı işletmeye erişim yoktur (`403`) ve aboneliği iptal edilir. Durum değişiklikleri gerekçe ister ve denetim kaydına yazılır.
- **Abonelik düzenleme:** plan, fatura dönemi, dönem ücreti (özel indirim) ve deneme bitişi.
- **Faturalama:** işletme faturalarını listeleme, manuel “ödendi” işaretleme, iptal (void) ve iade. Hepsi gerekçeli ve denetim kayıtlıdır.
- **Denetim kaydı:** işletme, kayıt türü, kullanıcı ve tarih filtreleri, sayfalama ve CSV dışa aktarma.
- **Duyurular:** Tüm işletmelere veya tek bir işletmeye hedefli, Bilgi/Uyarı/Kritik düzeyinde uygulama içi duyuru; başlangıç/bitiş tarih-saat olarak girilir veya hazır süreler (5 sn – 30 dk) seçilir. Yayından kaldırma ve silme vardır. İşletme panelinde üstte gösterilir, geri sayımla kendiliğinden kapanır ve kullanıcı bazında kapatılabilir. Değişiklikler açık SSE bağlantısıyla **anında** iletilir; bağlantı koptuğunda 60 saniyelik yedek yoklama devreye girer.
- **Canlı olaylar:** Tek SSE bağlantısı (`/events/stream`) duyuru, destek talebi, iş emri durumu ve randevu değişikliklerini ilgili oturumlara anında iletir; oturum sayfası olay geldiğinde kendi verisini yeniler. Platform yöneticileri, işletme üyeleri ve araç sahipleri yalnızca kendilerini ilgilendiren olayları alır.
- **Plan kataloğu:** fiyat, açıklama, özellik ve kullanıcı limiti düzenleme.
- **Özellik bayrakları:** İşletme bazında plan kapsamını geçersiz kılma (zorla açık/kapalı/plana dön). Plan kapısı, menü ve iç uçlar aynı kararı anında uygular; değişiklik denetim kaydına yazılır.
- **Bakım modu:** Platform genelinde yazma işlemlerini geçici durdurma (okuma, çıkış, sağlık ve ödeme webhook'u açık; platform yöneticileri muaf). İşletme panosunda açıklama bandı gösterilir; durum `/me` yanıtıyla istemciye iletilir.

## Destek talepleri

- İşletme panelindeki **Destek** sayfasından platform ekibine talep gönderilir (konu + mesaj). Talepler işletmeye özeldir; yanıtlar aynı sayfada görünür.
- Kurumsal plandaki (`prioritySupport`) talepler **yüksek öncelikli** işaretlenir ve platform konsolunda önce listelenir.
- Platform sahibi “Destek talepleri” ekranından tüm talepleri durum filtresiyle görür, yanıt yazar ve durumu (Açık / İşlemde / Çözüldü) günceller; her güncelleme denetim kaydına yazılır.

## Çoklu şube

- Her işletme “Merkez” şubesiyle başlar; Kurumsal planda ek şube açılabilir (platform bayrağıyla başka planlarda da geçici olarak açılabilir).
- İş emirleri, randevular ve kasa hareketleri (gün sonu kapanışı dahil) şubeye bağlıdır. Üst çubuktaki şube seçici listeleri ve panelleri filtreler; “Tüm şubeler” görünümü sahip/yönetici/muhasebe içindir ve yazma işlemleri varsayılan şubeye gider.
- Ekip sayfasından şube oluşturma/düzenleme ve çalışanlara şube erişimi atama yapılır; atama yoksa çalışan tüm şubeleri görür. İşletme sahibi ve yöneticiler her zaman tüm şubelere erişir.
- Şube bazlı stok bakiyesi tutulur: mal kabul, düzeltme, satın alma teslimi, iş emri parça tüketimi ve içe aktarma seçili şubeye işlenir; parça toplamı tüm şubelerin toplamı olarak senkron kalır. Listeler, kritik stok ve satın alma önerileri seçili şubeye göre hesaplanır.
- Parça **satış fiyatı şube bazında** tanımlanabilir; tanımlanmayan şube genel satış fiyatını kullanır. Seçili şubede iş emri kalem formları şube fiyatını önerir.
- Şubeler arası **stok transferi**: gönderimde kaynak şubeden düşer, teslim alınınca hedef şubeye eklenir, iptal edilirse kaynağa döner; tüm hareketler stok geçmişine yazılır.
- Tedarikçi ve satın alma siparişi kayıtları şube ortaktır; şube bazlı satın alma sonraki adımdır.

## Hesap ve parola modeli

- Genel kayıt kapalıdır; hesaplar platform sahibi tarafından açılır.
- Parolalar ASP.NET `PasswordHasher` ile hash'lenir. Kurtarılabilir `AccountPasswordSecret` kasası varsayılan olarak **kapalıdır** (`ALLOW_PASSWORD_REVEAL=false`); açıkken ASP.NET Data Protection anahtarlarıyla şifrelenir. Kapalıyken yeni parolalar yalnızca hash'lenir ve parola değişiminde eski kasa kaydı silinir.
- Parola sıfırlama her kurulumda platform panelinden yapılır ve `AuditEvent` olarak kaydedilir. Parola görüntüleme yalnızca `ALLOW_PASSWORD_REVEAL=true` iken kullanılabilir.
- Sıfırlama `SessionStamp` değerini yeniler; kullanıcının açık oturumları sonraki istekte kapanır.
- Kullanıcılar Hesap ayarlarından kendi parolalarını değiştirebilir (`POST /auth/password`): mevcut parola doğrulanır, tüm oturumlar kapatılır ve yeniden giriş gerekir.
- Giriş e-postası değişikliği yeni adrese gönderilen onay koduyla tamamlanır (`/auth/email-change`): kod 2 saat geçerlidir, onay sonrası oturum kapatılır ve yeni adresle giriş yapılır.
- Platform sahibi başka bir platform sahibinin parolasını göremez/sıfırlayamaz.
- Parolalar hiçbir zaman log'a, tarayıcı `localStorage`'ına veya API yanıtı dışındaki bir yere yazılmaz. Geçici parolayı kopyaladıktan sonra güvenli kanaldan iletin.
- **İki adımlı doğrulama (TOTP):** platform sahibi hesaplarında zorunludur. İşletme hesapları (sahip, yönetici, çalışan) için isteğe bağlıdır: kullanıcı Hesap ayarlarından istediğinde etkinleştirir; etkinleştirdikten sonra her girişte kod istenir ve 10 adet kurtarma kodu üretilir. Kayıp cihazda platform panelinden **MFA sıfırla** kullanılır; işlem denetim kaydına yazılır ve açık oturumları kapatır.
- Girişte 5 başarısız denemeden sonra hesap 15 dakika kilitlenir; MFA kodu denemeleri de aynı sayaca dahildir. Kilit, platform panelinden MFA sıfırlama ile kaldırılabilir.

## Toplu veri aktarımı

- **Hızlı veri aktarımı** ekranı yalnızca işletme sahibi ve yönetici rollerine görünür; API tarafında da `Manager` politikası ve ayrı hız sınırı (20 istek/dakika/IP) uygulanır.
- Desteklenen dosyalar: `.xlsx`, `.xlsm`, `.csv`, `.tsv`, `.txt`. Dosya başına en fazla 4 MB ve 2.000 veri satırı işlenir; eski `.xls` biçimi açık hata mesajıyla reddedilir.
- Akış iki adımlıdır: **önizleme** yalnızca okur ve satır/sütun eşleştirmesini doğrular; **aktarma** seçilen satırları sunucuda yeniden doğrular. Aktarma anahtarı (`idempotencyKey`) aynı isteğin iki kez kayıt oluşturmasını engeller.
- Müşteriler telefon veya e-posta ile mevcut kayıtlarla eşleştirilir; aynı plaka küresel araç kaydına bağlanır. Araç aktarımı mevcut bir müşteri gerektirir. Stok aktarımı yalnızca stok özelliği açık planlarda kullanılabilir; mevcut stok kodu/barkod satırları atlanır.
- Yüklenen dosya sunucuda saklanmaz; yalnızca aktarım özeti (`DataImportBatches`) ve denetim kaydı tutulur. CSV şablonları ekrandan indirilebilir.
- Excel'de Türkçe karakterler için **CSV UTF-8** veya `.xlsx` biçimini kullanın; noktalı virgül, virgül, sekme ve `|` ayırıcıları otomatik algılanır.

## Bakım şablonları, hatırlatmalar ve teslim tutanağı

- **Bakım şablonları:** İş emirleri ekranındaki **Bakım şablonları** düğmesi, sık kullanılan işçilik/parça paketlerini (yağ bakımı, fren balatası vb.) tanımlar. Oluşturma ve silme yalnızca işletme sahibi ve yöneticiye açıktır. İş emri detayında şablon tek seçimle uygulanır; parça kalemleri elle eklenen kalemlerle aynı stok kurallarına tabidir (işlem sürüyorsa atomik düşüm, değilse iş başlarken düşüm). Şablon uygulaması iş emrindeki 100 kalem sınırını ve stok yeterliliğini toplu olarak denetler.
- **Bakım hatırlatmaları:** İş emrinde kaydedilen “Sonraki bakım” (tarih/kilometre) kayıtları Genel bakış ekranındaki **Bakım hatırlatmaları** panelinde listelenir. Arka plan işi, tarihe 7 gün kala veya hedef kilometreye 500 km kala müşteriye e-posta ve telefonu varsa SMS hatırlatması kuyruğa alır; kanal yapılandırılmadıysa iletiler outbox'ta bekler. Her takip için en fazla bir hatırlatma üretilir, aynı aracın yalnızca en yeni takip kaydı geçerlidir; e-posta adresi olmayan veya anonimleştirilmiş müşterilere e-posta üretilmez.
- **Bildirim şablonları ve SMS kanalı:** E-posta/SMS metinleri tek yerde tutulur. SMS iletileri `SmsOutbox` kuyruğuna yazılır; `SMS_WEBHOOK_URL` tanımlıysa sağlayıcı webhook'una JSON olarak gönderilir, başarısız gönderim e-posta kuyruğundaki gibi geri çekilmeyle yeniden denenir. Onaylı randevular için 24 saat önce bir kez e-posta/SMS hatırlatması kuyruğa alınır.
- **Randevudan iş emrine:** Randevu kartındaki **İş emri aç** düğmesi müşteri ve aracı yeniden girmeden iş emri oluşturur, randevuyu “Araç geldi” durumuna alır ve iş emrini açar. Aynı randevu için tekrar çağrılırsa mevcut iş emri döner.
- **Teslim tutanağı:** Tamamlanan veya teslim edilen iş emrinde **Teslim tutanağı yazdır** işletme bilgileri, müşteri/araç bilgileri, iş kalemleri, toplamlar ve imza alanlarıyla yazdırılabilir bir tutanak oluşturur. Bu belge malî belge yerine geçmez; e-Fatura/e-Arşiv kapsamı dışındadır.
- **Diğer yazdırılabilir belgeler:** İş emri detayındaki **Belgeler** sekmesinden araç kabul fişi, fiyat teklifi (onay kutularıyla) ve tahsilat makbuzu (tahsilat kayıtları ve kalan bakiye) A4 olarak yazdırılabilir. Hepsi işletme bilgileri ve imza alanları içerir; malî belge yerine geçmez.

## Kasa, tahsilat ve gün sonu

- Kasa hareketleri **ödeme yöntemi** (nakit, kart, havale/EFT, diğer) taşır; yöntem kasa tablosunda ve Z raporunda ayrıştırılır. Yöntem girilmemiş eski kayıtlar “Belirtilmedi” olarak gösterilir.
- İş emri detayında **toplam / tahsil edilen / kalan** tutar görünür. İşletme sahibi, yönetici ve muhasebe rolü **kısmi tahsilat** kaydedebilir; kalan tutardan fazlası reddedilir.
- Araç teslim edilirken kalan tutar otomatik gelir kaydı olarak işlenir ve daha önce tahsil edilen tutarlar düşülür; böylece aynı para iki kez sayılmaz. Teslimatta kullanılan ödeme yöntemi teslim onayında seçilir.
- **Gelir & gider** ekranındaki gün sonu paneli; günün yöntem bazlı netini, kasada beklenen nakdi, sayılan nakdi, farkı ve notu gösterir. Kapatılan gün tekrar kapatılamaz; yalnızca işletme sahibi kapanışı yeniden açabilir. Kapanış ve yeniden açma denetim kaydına yazılır.
- Z raporu A4 olarak yazdırılabilir (işletme bilgileri, yöntem tablosu, sayım ve imza alanları). Bu belge kasa mutabakatı içindir; malî belge yerine geçmez.

## Bildirim merkezi ve hatırlatma ayarları

- **Bildirimler** ekranı e-posta ve SMS kuyruklarını tek listede gösterir: kanal, alıcı, içerik, durum (Kuyrukta / Gönderildi / Başarısız), deneme sayısı ve son hata. Kanal ve durumla filtrelenir; başarısız iletiler **Tekrar dene** ile yeniden kuyruğa alınır.
- Hatırlatma ayarları işletme bazındadır: bakım için kaç gün ve kaç kilometre önce, randevu için kaç saat önce, e-posta ve SMS kanallarının açık olup olmadığı. Varsayılanlar 7 gün, 500 km ve 24 saattir; sınırlar gün 0–90, km 0–10.000, saat 1–72'dir.
- Ayarlar bir sonraki arka plan taramasında geçerli olur ve değişiklik denetim kaydına yazılır. Ekran ve uçlar işletme sahibi/yönetici yetkisi ister.

## Garanti takibi

- Araç teslim edilirken **garanti süresi (ay)** ve **kilometre limiti** girilebilir; bitiş tarihi teslim tarihinden hesaplanır. Teslim sonrasında işletme sahibi/yönetici garanti bilgisini düzeltebilir; değişiklik denetim kaydına yazılır.
- Kilometre limiti teslim kilometresine göredir. Aracın güncel kilometresi limiti aştığında veya bitiş tarihi geçtiğinde garanti kapanır.
- Aktif garanti; iş emri detayında, plaka ile hızlı kabulde ve araç listesinde uyarı olarak görünür. Portal servis geçmişinde garanti koşulları araç sahibine gösterilir.
- Garanti kaydı olmayan eski iş emirleri etkilenmez; garanti yalnızca teslim sırasında veya sonrasında bilinçli olarak girildiğinde başlar.

## Tedarikçi ve satın alma planlaması

- **Tedarikçiler** dizini stok yönetiminden açılır; ad, telefon, e-posta ve not tutulur. Parça kartına tercih edilen tedarikçi atanabilir; tedarikçi silinirse parçalar stokta kalır, yalnızca tedarikçi bağlantısı kaldırılır.
- **Satın alma önerileri** paneli kritik seviyeye inen parçaları tedarikçiye göre gruplar. Önerilen miktar, kritik seviyenin iki katına tamamlanacak şekilde hesaplanır (seviye tanımlı değilse en az bir adet) ve tahmini maliyetle birlikte gösterilir. Sipariş listesi tek düğmeyle panoya kopyalanır.
- **Mal kabulü** arayüzden açılır: barkod/kamera veya kod ile parçalar toplanır, tedarikçi ve irsaliye bilgisi girilir; stok yalnızca kaydedildiğinde artar ve hareket kaydı oluşur.
- **Satın alma siparişleri:** Öneri gruplarından tek tıkla veya elle oluşturulur; tedarikçi, beklenen teslim tarihi, kalem/miktar/birim maliyet ve not taşır. Yeni siparişler **onay bekler**; işletme sahibi/yöneticisi onayladıktan sonra teslim alınabilir. Durumlar: onay bekliyor, sipariş verildi, kısmi teslim, teslim alındı, iptal edildi. Teslim alma, siparişin bağlı olduğu şubenin stoğuna işlenir ve mal kabul kaydı oluşturur; kısmi teslimde kalan miktarlar açık kalır. Aynı teslim alma anahtarı tekrar gönderilirse stok ikinci kez artmaz.

## Raporlar (Kurumsal plan)

- Raporlar ekranı tarih aralığı seçimi ve hazır dönemlerle (bu ay, geçen ay, son 3 ay, bu yıl) çalışır.
- Özet göstergeler: dönem tahsilatı, gider, net hareket, iş emri sayısı/tutarı, işçilik-parça geliri ve ortalama iş emri tutarı.
- Aylık ciro/gider grafiği, müşteri geri dönüş oranı, teknisyen performansı ve parça kâr marjı tabloları yer alır.
- **Excel/CSV indir** aynı özeti UTF-8 (BOM) ve noktalı virgül ayırıcıyla indirir; Türkçe Excel dosyayı doğrudan açar.
- Ekran yalnızca **Kurumsal** planda görünür; API de aynı plan kontrolünü uygular. Veriler istekteki işletme kapsamıyla hesaplanır.

## KVKK veri sahibi talepleri

- Müşteri listesindeki **KVKK** düğmesi, veri sahibinin verilerini JSON olarak dışa aktarma ve müşteri kartını anonimleştirme işlemlerini açar.
- Dışa aktarma (`GET /api/v1/customers/{id}/privacy/export`) işletme sahibi ve yönetici tarafından kullanılabilir. Müşteri kartı, araçlar, iş emirleri, randevular, portal davetleri, belge listesi ve denetim kayıtları indirilir; belge içerikleri ve depolama anahtarları dosyaya eklenmez. İşlem `Customer / DataExport` olarak denetim kaydına yazılır.
- Anonimleştirme (`POST /api/v1/customers/{id}/privacy/anonymize`) yalnızca işletme sahibine açıktır; gerekçe, yasal saklama onayı ve `ANONİMLEŞTİR` yazılı onay ister. Ad, firma, telefon, e-posta, not ve portal davetleri silinir; serbest metinlerdeki kimlik bilgileri gizlenir; portal araç erişimi ve servis geçmişi izinleri kapatılır. Anonimleştirilmiş kart düzenlenemez ve karta yeni portal daveti oluşturulamaz; yeni servis için yeni müşteri kartı açılmalıdır.
- İş emirleri, kasa/finans kayıtları, servis belgeleri ve denetim kayıtları yasal saklama nedeniyle korunur. Belge içerikleri silinmez, yalnızca dosya adlarındaki kimlik bilgileri gizlenir. Plaka/VIN araç kaydı işletmeler arası ortak olduğu için silinmez. Yedek kopyalar en geç 90 gün içinde temizlenir; geri yükleme sonrası açık talepler yeniden uygulanmalıdır.
- Her iki işlem kiracı kapsamlıdır; başka işletmenin müşteri kimliğiyle çağrılırsa `404` döner. Ayrı hız sınırı 10 istek/dakika/IP'dir.
- Operasyon adımları ve saklama istisnaları: [KVKK veri sahibi talepleri](docs/operations/kvkk-veri-sahibi-talepleri.md).

## İzleme ve sağlık kontrolleri

- `GET /api/v1/health` yalnızca sürecin ayakta olduğunu bildirir; bağımlılık denetlemez (liveness).
- `GET /api/v1/health/ready` PostgreSQL bağlantısını ve belge dizininin yazılabilirliğini denetler (readiness). Ters proxy/uptime izleme bu adresi kullanmalıdır.
- API her isteği yöntem, yol, durum kodu, süre ve `X-Request-Id` ile loglar. Hata yanıtları `traceId` içerir; kullanıcıdan gelen kimlikle `docker compose logs api` üzerinde eşleştirin.
- `LOG_FORMAT=json` ile loglar JSON'a çevrilir; Loki/Fluent Bit/CloudWatch gibi merkezi toplayıcılara doğrudan verilebilir.
- `scripts/setup-production-ops.sh` her 5 dakikada readiness, web, yedek tazeliği, disk, son 5 dakikadaki 5xx ve TLS bitişini denetler; hata durumunda `ALERT_WEBHOOK_URL` üzerinden Slack/Teams/Mattermost alarmı gönderir. Kurulum: [üretim operasyon rehberi](docs/operations/uretim-operasyon.md).
- İsteğe bağlı `observability/` stack'i Loki + Promtail + Grafana ile container ve cron loglarını toplar; Grafana yalnızca loopback'e açılır.
- Compose logları `json-file` ile 20 MB × 5 dosya döndürülür; yedek/ops cron logları logrotate ile 14 gün tutulur.
- Minimum alarm seti: `/health/ready` 2 dakika boyunca başarısız, 5xx oranı %1 üzeri, yedek betiği başarısız, disk kullanımı %80 üzeri, TLS sertifika bitişine 14 günden az.
- `X-Request-Id` istemci tarafından gönderilirse yanıt başlığında aynı değer döner; log korelasyonu için kullanılabilir.
- CSP, `frame-ancestors 'none'`, `Permissions-Policy` ve genel API hız sınırı (varsayılan 300 istek/dakika/IP) etkindir; giriş/MFA uçlarında ayrıca 10 istek/dakika, içe aktarma uçlarında 20 istek/dakika sınırı vardır. `X-Forwarded-*` yalnızca `FORWARDED_TRUSTED_NETWORKS` ile tanımlı proxy ağından kabul edilir; istemci IP spoofing'i engellenir.
- Üretimde oturum çerezi `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/` ve `__Host-` önekiyle yazılır. Oturum ömrü role göre mutlaktır (platform sahibi 4 saat, işletme sahibi/muhasebe 8 saat, yönetici 12 saat, diğer roller 24 saat, araç sahibi portalı 7 gün); kayan yenileme kapalıdır. Parola/MFA sıfırlama `SessionStamp` ile açık oturumları ayrıca iptal eder.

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
- Araç sahibi portalda araçlarına takma ad verebilir, onaylı randevusunu iptal edebilir veya müsait bir saate erteleyebilir.
- Araç sahibi e-posta/SMS hatırlatma tercihlerini portal ayarlarından yönetebilir; tercih, hesabıyla eşleşen müşteri kayıtlarına uygulanır ve hatırlatıcı işleri bu tercihe saygı gösterir. Servis tarafındaki işletme kanal ayarları ayrıca uygulanır; aynı tercihler müşteri kartından servis tarafından da düzenlenebilir.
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
| `LOG_FORMAT` | `json` iken API logları JSON olarak yazılır; merkezi toplayıcılar için önerilir. Boşsa okunabilir metin. |
| `RATE_LIMIT_API_PER_MINUTE` | IP başına genel API istek sınırı (varsayılan 300/dk, 10–10.000). Giriş/MFA için ayrı 10/dk sınırı vardır; health uçları muaftır. |
| `DOCKER_SUBNET` | Compose ağının sabit alt ağı (varsayılan `172.28.0.0/24`). Değiştirirken `FORWARDED_TRUSTED_NETWORKS` de aynı CIDR olmalı; ağ yeniden oluşturulduğu için `docker compose down && docker compose up -d` gerekir. |
| `FORWARDED_TRUSTED_NETWORKS` | `X-Forwarded-For/Proto` başlıklarına güvenilecek proxy CIDR'leri (virgülle ayrılmış). Varsayılan yalnızca Compose ağıdır; istemci IP spoofing'ini engeller. |
| `VITE_SHOW_PLATFORM_LOGIN` | Web derlemesinde platform giriş bağlantısını zorla gösterir (`true`) veya gizler (`false`). Boş bırakılırsa yalnızca localhost/özel IP üzerinde görünür. |
| `WEB_BIND`, `WEB_PORT`, `API_PORT` | Yerel port yayınları. Üretimde web'i `127.0.0.1` üzerinde bırakıp TLS proxy kullanın. |
| `PAYMENT_WEBHOOK_SECRET` | HMAC-SHA256 webhook imzası için sağlayıcı sırrı. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_ENABLE_SSL` | Davet/hatırlatma e-postaları. Tanımlanmazsa iletiler outbox'ta bekler. |
| `SMS_WEBHOOK_URL`, `SMS_WEBHOOK_TOKEN`, `SMS_HEADER` | SMS sağlayıcı webhook'u. API `{"to","message","header"}` JSON'u gönderir; token Bearer başlığıyla iletilir. Tanımlanmazsa SMS iletileri outbox'ta bekler. |
| `BACKUP_HOST_DIR`, `BACKUP_STATUS_DIR`, `BACKUP_MAX_AGE_HOURS` | Platform sağlık panelindeki yedek tazeliği. Host'taki yedek dizini `/backups` altına salt okunur bağlanır ve `.last-success` işareti okunur; varsayılan tazelik sınırı 48 saattir. |
| `TLS_CHECK_HOST`, `DISK_HEALTH_PATH` | Sağlık panelinde TLS bitiş kontrolü (örn. `erp.example.com:443`) ve disk ölçüm yolu (varsayılan `/data`). Tanımlanmazsa TLS kartı “Yapılandırılmadı” gösterir. |
| `DOCUMENT_STORAGE_PATH`, `DATA_PROTECTION_PATH` | Özel belgeler ve anahtar halkası için kalıcı disk dizinleri. Compose `./data` altını bağlar. |

Abonelik ücreti işletme oluşturulurken seçilen planın liste fiyatı ve varsa özel indirimle belirlenir. Plan kataloğu (ad, fiyat, açıklama, özellikler, kullanıcı limiti) platform konsolundan düzenlenebilir; değişiklik anında süreç genelindeki katalog anlık görüntüsüne yansır, ancak mevcut aboneliklerin saklanan dönem fiyatı korunur. Her plan aylık ve yıllık olmak üzere iki dönemde sunulur; yıllık fiyat 10 aylık tutara denk gelir ve tek faturada 12 aylık kullanımı kapsar. Plan yükseltmeleri modül ve kullanıcı erişimini hemen günceller. Plan düşürmeleri ve fatura dönemi değişiklikleri, dönem için satın alınan plan ve fiyatın faturasını değiştirmemek için sunucu tarafında mevcut dönemin sonuna ertelenir; dönem sonuna kadar mevcut plan ve fiyat korunur, yeni plan sonraki dönemden itibaren uygulanır. Planlanan değişiklik abonelik ekranında gösterilir ve dönem sonundan önce iptal edilebilir. İşletmeye tanımlı mutlak aylık indirim korunur, yalnızca plan liste fiyatı değişir. Dönem ücreti 0 olan kayıtlarda deneme sonrasında otomatik ücret üretilmez. Ödeme sağlayıcısı bağlı değilken checkout ucu 503 döner; fatura ve ödeme denemesi kayıtları oluşur.

Plan kapsamı API ve arayüzde birlikte uygulanır: **Başlangıç** iş emri ve müşteri yönetimini, **Profesyonel** buna ek olarak stok, randevu, gelir/gider, ekip ve araç sahibi portalını, **Kurumsal** ise bunlara ek olarak çoklu şubeyi, gelişmiş raporları ve öncelikli desteği içerir. Başlangıç en fazla 1, Profesyonel en fazla 10 kullanıcıya izin verir; Kurumsal kullanıcı sınırı yoktur. Planda olmayan bir uç çağrıldığında API `403` döner; menü ve hızlı işlemler de plana göre gizlenir. Platform konsolundaki özellik bayrakları tek işletme için bu kapsamı geçici olarak geçersiz kılabilir.

## Veritabanı ve ölçekleme notları

- Şema, `EnsureCreated` sonrasında `Data/Migrations` altındaki idempotent SQL migration'larıyla güncellenir. Gerçek müşteri verisi öncesi staging'de migration ve geri yükleme provası yapın.
- Uygulama tek API örneği ve yerel disk storage için tasarlanmıştır. Yatay ölçeklemede `IDocumentStorage` için object storage adaptörü, paylaşılan Data Protection anahtar deposu ve oturum/rate-limit için dağıtık altyapı gerekir.
- `docker compose down -v` veritabanı hacmini siler; yedek almadan çalıştırmayın.
- Tam muhasebe, e-Fatura/e-Arşiv, çevrim dışı eşitleme, WhatsApp destek kanalı, yapay zekâ arıza analizi ve tedarikçi pazaryeri kapsam dışıdır.

## Güvenlik

- [Güvenlik politikası ve açık bildirimi](SECURITY.md)
- [Güvenlik yol haritası](docs/security/guvenlik-yol-haritasi.md)
- [Olay müdahale planı](docs/security/olay-mudahale-plani.md)
- [Üretim operasyon rehberi](docs/operations/uretim-operasyon.md)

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
- [x] `dotnet build/test` ve `npm ci/build` için GitHub Actions CI eklendi; NuGet güvenlik açığı taraması, `npm audit` ve konteyner imaj/build kontrolleri CI'a dahil.
- [x] Excel/CSV içe aktarma önizleme, doğrulama, mükerrer kayıt ve kiracı izolasyonu testleri geçti.
- [x] API ve web konteynerleri root olmayan kullanıcıyla, salt okunur kök dosya sistemiyle çalışıyor.
- [ ] Üretimde `data-init` servisi çalıştı; `data/documents` ve `data/keys` dizinleri `1654:1654` sahipliğinde ve konteyner yazma testi yapıldı.
- [x] CSP başlığı, genel API hız sınırı ve ters proxy güvenlik başlıkları etkin.
- [x] Merkezi log (Loki/Promtail/Grafana) ve 5 dakikalık ops-check alarm altyapısı hazır.
- [ ] Üretimde `scripts/setup-production-ops.sh` çalıştırıldı; rclone ve webhook test edildi.
- [ ] Yedekler şifreli/offsite; `scripts/restore-test.sh` ile geri yükleme testi başarıyla tamamlandı.
- [x] İki kiracılı negatif izolasyon testleri geçti.
- [x] Playwright E2E: owner MFA girişi, CSV aktarımı/mükerrer atlama, plaka ile iş emri ve teknisyen yetki reddi.
- [ ] Olay müdahale planı ve KVKK bildirim akışı tatbikatı yapıldı.
- [ ] `[GÜVENLİK E-POSTA]`, `security.txt` ve güvenlik açığı bildirim süreci yayımlandı.
- [ ] Gerçek veriyle pilot onayı tamamlandı.
