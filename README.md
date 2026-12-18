# Servis360 — Sanayi Oto Servis ERP

Bağımsız sanayi oto servisleri için tenant izolasyonlu, çevrim içi SaaS başlangıç ürünü. Servis paneli ve araç sahibi portalı aynı ASP.NET Core API'yi kullanır; portal yanıtları ayrı ve kısıtlı DTO'lardan oluşur.

## Başlatma

Docker Desktop veya Docker Engine ile proje kökünde:

```powershell
Copy-Item .env.example .env
docker compose up --build
```

- Web: `http://localhost:8081`
- API sağlık kontrolü: `http://localhost:8080/api/v1/health`
- Geliştirme modu doğrudan: `dotnet run --project src/SanayiOtoServis.Api`
- Web geliştirme sunucusu: `cd web; npm install; npm run dev` (API `localhost:8080` adresinde olmalı)
- Yerel yedek: `.\scripts\backup.ps1` (PostgreSQL dump'ı, özel belgeler ve veri koruma anahtarlarını birlikte alır).

Yeni işletme hesabı e-posta, işletme kısa adı ve en az 12 karakterli parolayla açılır. 30 günlük deneme başlangıcı işletme kaydıyla başlar.

`.env.example` yerel geliştirme içindir. Üretime geçerken `POSTGRES_PASSWORD` ve `PAYMENT_WEBHOOK_SECRET` için güçlü sırlar belirleyin, `ASPNETCORE_ENVIRONMENT=Production` ve gerçek `CLIENT_ORIGIN` kullanın, TLS'i reverse proxy'de zorunlu kılın; API portu yalnızca localhost'a bağlanır.

## V1 kapsamı

- İşletme kaydı, çalışan hesabı için üyelik/rol temeli, HTTP-only oturum çerezi ve her istekte sunucu tarafı tenant kapsamı.
- Müşteri/araç kartları; plaka geçmişi ve VIN zorunluluğu olmadan kalıcı araç kimliği.
- İş emri, işçilik/parça satırları, onay ve durum geçmişi. `Tamamlandı` ile `Teslim edildi` ayrı durumlardır.
- Parça kartı, depo hareketi ve iş emri `İşlemde` durumuna geçerken atomik, yinelenmeye karşı korumalı stok düşümü.
- Randevu, basit kasa kaydı, operasyon raporu ve düşük stok görünümü.
- Portal daveti, araç sahibi hesabı, güncel servis iş emri, paylaşılan servis geçmişi ve kapsamı/süresi geri alınabilen servis erişim izni.
- Abonelik deneme süresi, her ayın 5'i yenileme, ilk kısmi dönem orantısı, ayın 1'i ve deneme bitiş hatırlatmaları, fatura/ödeme denemesi kayıtları, imzalı webhook ve gecikme sonrası salt okunur erişim.
- E-posta hatırlatmaları transactional outbox'a alınır ve SMTP ortam değişkenleri sağlanırsa gönderilir.
- İş emri/araç fotoğrafları PDF/JPEG/PNG/WebP olarak, uygulama web kökü dışında 10 MB sınırıyla tutulur; TLS aktarım güvenliği ve özel disk yolu kullanılır.
- Ekip üyeleri tek kullanımlı davetle ayrı hesap açar. Owner/Manager ekip yönetir; finans kayıtları ve abonelik Owner/Manager/Accountant rolüyle sınırlandırılır.
- Docker ile API + React web + PostgreSQL yerel dağıtımı.

## Güvenlik ve gizlilik

- Tenant tabloları EF Core global sorgu filtresi ile etkin işletmeye göre daraltılır. Yazarken tenant uyuşmazlığı reddedilir.
- Portalda araç sahipliği doğrulanmış davetle başlar. Portal geçmişi yalnızca araç sahibinin araçları için yayımlanmış özetleri döndürür; servis içi notlar, maliyetler ve başka müşteri bilgileri DTO'lara dahil edilmez.
- Bir servis, başka işletmelerin geçmişini ancak etkin araç sahibi izni varsa görebilir. İzin belirli servise, araca ve bitiş tarihine bağlıdır; iptal anında erişimi kapanır.
- Hassas erişim çapraz tenant `IgnoreQueryFilters` sorgularında ayrıca açık tenant, sahiplik, ilişki ve izin kontrolleri yapılır.
- Üretimde çerezler Secure/HttpOnly/SameSite=Lax olur. TLS, reverse proxy önünde zorunludur. Gizli anahtarları `.env`'de tutup depoya göndermeyin.

## Yapılandırma

| Değişken | Açıklama |
| --- | --- |
| `POSTGRES_PASSWORD` | PostgreSQL parolası; örnek yerel parola yalnızca geliştirme içindir. |
| `BILLING_MONTHLY_PRICE_TRY` | Yeni aboneliklerde baz alınan aylık paket ücreti. Pilot fiyatı görüşmelerle belirlenmelidir. |
| `PAYMENT_WEBHOOK_SECRET` | HMAC-SHA256 webhook imzası için sağlayıcı sırrı. Sağlayıcıya özgü checkout adaptörü `IPaymentGateway` üzerinden eklenmelidir. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_ENABLE_SSL` | Hatırlatma/outbox e-postaları için SMTP. SMTP tanımlanmadıysa hatırlatmalar gönderilmeden kuyrukta kalır. |
| `DOCUMENT_STORAGE_PATH`, `DATA_PROTECTION_PATH` | Özel dosyalar ve oturum çerezi anahtar halkası için kalıcı, uygulama dışı disk dizinleri. Compose yerel `./data` dizinlerini bağlar; bu dizinleri veritabanı yedeğiyle birlikte yedekleyin. |
| `CLIENT_ORIGIN` | API'ye izin verilen tarayıcı origin'i; reverse proxy aynı origin kullanır. |

`BILLING_MONTHLY_PRICE_TRY=0` iken deneme sonrasında abonelik otomatik ücret üretmez; fiyatı belirleyip `.env`'e yazmadan gerçek ücretli pilot başlatmayın. Ödeme sağlayıcısı bağlı değilken fatura kaydı oluşur, checkout isteği açıkça 503 döner ve başarısız tahsilat webhook'u/üç günlük salt okunur kuralı çalışır.

Ödeme sağlayıcısı ve resmî e-Fatura/e-Arşiv kesim entegrasyonu sağlayıcı/muhasebeci doğrulamasına bırakılmıştır. Varsayılan ödeme adaptörü tahsilat başlatmaz; fatura ve ödeme denemesi kayıtlarını açar, webhook uç noktası hazırdır. Üretimde ücretli abonelik açmadan önce sağlayıcı adaptörü, fiyat ve resmî fatura akışı tamamlanmalıdır.

## Veritabanı, dosya ve işletim notları

İlk çalıştırmada API boş veritabanı için `EnsureCreated` kullanır. Bu, geliştirme/pilot başlangıç şemasını kurar; mevcut şemayı sürümleyip güncellemez. Gerçek müşteri verisiyle uzun ömürlü üretime geçmeden önce EF Core migration'ları ve kontrollü migration release adımı eklenmelidir. `docker compose down -v` veritabanı hacmini siler; yedek alınmadan çalıştırmayın.

Yedek dosyalarını erişimi kısıtlı yerde saklayın; üretime çıkmadan önce database dump'ını ayrı bir PostgreSQL'e, dosyaları ve anahtarları da beraberine alarak staging ortamına geri yükleyip oturum ve belge erişimini doğrulayın. Bu geri yükleme çalıştırması yapılmadı.

Dosya storage'ı bugün kalıcı yerel disk adaptörüdür; yatay ölçekli üretim için aynı `IDocumentStorage` arayüzüne özel object storage adaptörü takılmalıdır. Tam muhasebe, e-Fatura/e-Arşiv, çevrim dışı eşitleme, yerel mobil/masaüstü uygulamaları, yapay zekâ arıza analizi ve tedarikçi pazaryeri V1'e dahil değildir.

KVKK/sözleşme incelemesi tamamlanmadan gerçek araç sahibi verisiyle servisler arası geçmiş pilotu başlatmayın. Hedef pilot doğrulaması: 3–5 servis, 50 servis ziyareti, zorunlu alanlarda %90 tamlık ve en az 5 servisler arası izinli geçmiş kullanımı.
