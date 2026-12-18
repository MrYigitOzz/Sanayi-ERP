# Servis360 Olay Müdahale Planı

> **Sürüm:** 1.0 taslak  
> **Son güncelleme:** 3 Aralık 2026  
> **Kapsam:** Servis360 API, web/PWA, PostgreSQL, belge deposu, Docker dağıtımı, platform yönetimi, destek erişimi ve yedekleme.  
> **İlgili belgeler:** [Güvenlik politikası](../../SECURITY.md), [Güvenlik yol haritası](./guvenlik-yol-haritasi.md), [Hukuki metinler](../legal/README.md).

Bu plan, bir güvenlik olayını fark ettiğiniz anda ne yapacağınızı, kimin karar vereceğini ve hangi kayıtların tutulacağını tanımlar. Amaç suçlu bulmak değil; **zararı sınırlamak, kanıtı korumak, hizmeti güvenli şekilde geri getirmek ve yasal bildirimleri zamanında yapmaktır.**

> Bu plan hukuki danışmanlık yerine geçmez. KVKK bildirim yükümlülüğü, süreler ve kapsam konusunda mutlaka hukukçuya danışın. Şablonlardaki köşeli parantezleri olay anında doldurun; önceden hazırlayın.

> **Mevcut sürüm notu:** Bu plan hedef durumu tarif eder. MFA, RLS, merkezi log, otomatik saklama ve şifreli offsite yedek gibi kontroller henüz uygulanmadıysa ilgili adımları “hedef” olarak işaretleyin; mevcut sürümde parola/oturum iptali, denetim kayıtları, yedekten dönüş ve manuel bildirim ile ilerleyin. Uygulanmayan bir kontrolü varmış gibi varsaymayın.

## 1. Amaç, kapsam ve ilkeler

### 1.1 Amaç

- Olayı erken tespit etmek, doğru sınıflandırmak ve yayılmasını durdurmak.
- Kanıtları bozmadan toplamak; adli bilişim zincirini korumak.
- Hizmeti güvenilir yedekten, doğrulanmış şekilde geri getirmek.
- KVKK, DPA ve müşteri bildirimlerini zamanında ve doğru yapmak.
- Benzer olayların tekrarını önleyecek düzeltici tedbirleri takip etmek.

### 1.2 Kapsam

- Üretim API'si, web/PWA, PostgreSQL, belge deposu, Docker host'u, nginx, yedekler.
- Platform yöneticisi hesapları, destek erişimi, parola kasası, ödeme webhook'u.
- Çalışan/yönetici cihazları üzerinden gelen olaylar (kayıp cihaz, oltalama, oturum çalma).
- Tedarikçi kaynaklı olaylar (barındırma, DNS, e-posta, ödeme) — koordinasyon kapsamında.

### 1.3 İlkeler

- **Güvenlik önce:** Kanıt toplamak uğruna insan güvenliğini veya hizmeti riske atmayın.
- **Kanıtı koru:** Log, snapshot ve dosyaları silmeyin; üzerine yazmayın.
- **Tek elden yönet:** Bir olay lideri ve tek iletişim kanalı.
- **Varsayımda bulunma:** "Ele geçirilmedi" varsayımıyla hareket etmeyin; kapsamı kanıtla daraltın.
- **Gizlilik:** Olay detaylarını yalnızca bilmesi gerekenlerle paylaşın; suçlayıcı/spekülatif dil kullanmayın.
- **Zaman damgası:** Tüm kayıtlar UTC; kim, ne zaman, ne yaptı yazılır.
- **Yasal uyum:** Bildirim kararını hukukçuyla verin; süreleri kaçırmayın.

## 2. Tetikleyiciler ve ilk değerlendirme

### 2.1 Olay tetikleyicileri

- İzleme alarmı: başarısız giriş patlaması, platform girişi, `5xx`, disk, yedek, TLS.
- Kullanıcı bildirimi: "parolam değişti", "benim adıma işlem var", "verilerimi görüyorum".
- Müşteri/tenant bildirimi: başka bir işletmenin verisini gördüğünü söylemesi.
- Tedarikçi bildirimi: barındırma/e-posta/ödeme sağlayıcısından ihlal veya kötüye kullanım.
- Rutin inceleme: loglarda anormal erişim, yeni yönetici, bilinmeyen dış bağlantı.
- Yedek/restore hatası; veritabanı bütünlüğü sorunu.
- Kayıp/çalınan dizüstü bilgisayar veya telefon.
- Fidye notu, dosya uzantısı değişimi, hizmetin aniden şifrelenmesi.

### 2.2 İlk triyaj soruları

1. Ne oldu, ne zaman fark edildi, hangi sistem(ler) etkilendi?
2. Kişisel veri erişildi, değiştirildi, silindi veya dışarı sızdırıldı mı?
3. Kaç tenant ve kaç kişi etkilenmiş olabilir?
4. Saldırgan hâlâ erişimde mi? Hangi hesaplar/anahtarlar açık?
5. Olay devam ediyor mu, yoksa geçmişte mi kaldı?
6. Hangi kanıtlar mevcut; kaybolma riski var mı?
7. Bildirim gerektiren yasal süre başladı mı?

### 2.3 Olay mı, yanlış alarm mı?

- Aynı anda birden fazla kullanıcıdan benzer bildirim varsa olay kabul edin.
- Tek bir başarısız giriş olay değildir; tekrar, kapsam ve yetki değişikliği varsa olaydır.
- Emin değilseniz **SEV-3** açın; inceleme sonucu yükseltin veya kapatın. Geç açmak, hiç açmamaktan iyidir.

## 3. Önem dereceleri

| Seviye | Tanım | Örnek | İlk müdahale | Bildirim |
|---|---|---|---|---|
| **SEV-1** | Kritik, yaygın veya geri dönüşsüz etki | Platform yöneticisi ele geçirilmesi; çok kiracılı veri sızıntısı; fidye yazılımı; üretim DB'sinin silinmesi; ödeme sahteciliği; 4 saatten uzun tam kesinti | Derhal; 15 dk içinde olay lideri | Yönetim + hukuk + etkilenen müşteriler + KVKK değerlendirmesi |
| **SEV-2** | Sınırlı etki, tek tenant/hesap | Tek işletme hesabının ele geçirilmesi; sınırlı belge sızıntısı; yönetici cihazında zararlı yazılım; 1-4 saat kesinti; 48 saatten uzun yedek arızası | 1 saat içinde | Yönetim + hukuk; gerekirse müşteri |
| **SEV-3** | Düşük etki veya başarısız deneme | Engellenen tarama; tek hesapta kilitleme; politika ihlali; kişisel veri etkisi olmayan hata | 1 iş günü | İç kayıt; gerekirse kullanıcı |
| **SEV-4** | Bilgi/iyileştirme | Zayıf başlık, yanlış pozitif alarm, doküman eksiği | Planlı | Kayıt |

**Yükseltme:** Etki büyürse, kişisel veri kapsamı netleşirse veya saldırgan hâlâ aktifse seviyeyi yükseltin. Seviye düşürmek için olay lideri + hukuk onayı gerekir.

## 4. Roller ve iletişim

### 4.1 Roller

| Rol | Sorumluluk | Yedek |
|---|---|---|
| **Olay Lideri** | Karar verir, öncelikleri belirler, iletişimi koordine eder, zaman çizelgesini tutturur | `[YEDEK OLAY LİDERİ]` |
| **Teknik Lider** | Teknik analiz, kontrol altına alma, kurtarma | `[YEDEK TEKNİK LİDER]` |
| **Altyapı/Güvenlik** | Sunucu, ağ, log, yedek, anahtar işlemleri | `[YEDEK ALTYAPI]` |
| **Hukuk/KVKK** | Bildirim kararı, süreler, müşteri sözleşmeleri, gizlilik | `[YEDEK HUKUK]` |
| **İletişim/Müşteri** | Müşteri ve kamu açıklamaları, destek hattı | `[YEDEK İLETİŞİM]` |
| **Kayıt Sorumlusu** | Zaman çizelgesi, kararlar, kanıt envanteri | `[YEDEK KAYIT]` |

Küçük ekipte bir kişi birden fazla rol alabilir; ancak **olay lideri ile teknik müdahale eden kişi aynı anda aynı kişi olmasın** (mümkünse). Yedekler önceden atanır ve tatbikatta denenir.

### 4.2 İletişim listesi

| Kurum/Kişi | Ad Soyad | Telefon | E-posta | Not |
|---|---|---|---|---|
| Olay lideri | `[AD SOYAD]` | `[TELEFON]` | `[E-POSTA]` | 7/24 |
| Teknik lider | `[AD SOYAD]` | `[TELEFON]` | `[E-POSTA]` | 7/24 |
| Altyapı | `[AD SOYAD]` | `[TELEFON]` | `[E-POSTA]` | |
| Hukuk/KVKK | `[AD SOYAD]` | `[TELEFON]` | `[E-POSTA]` | |
| İletişim | `[AD SOYAD]` | `[TELEFON]` | `[E-POSTA]` | |
| Barındırma sağlayıcı | `[SAĞLAYICI]` | `[TELEFON]` | `[E-POSTA]` | Destek portalı |
| DNS sağlayıcı | `[SAĞLAYICI]` | `[TELEFON]` | `[E-POSTA]` | |
| E-posta sağlayıcı | `[SAĞLAYICI]` | `[TELEFON]` | `[E-POSTA]` | |
| Ödeme sağlayıcı | `[SAĞLAYICI]` | `[TELEFON]` | `[E-POSTA]` | |
| Siber sigorta | `[SİGORTA]` | `[TELEFON]` | `[E-POSTA]` | Poliçe no: `[NO]` |
| Adli bilişim | `[FİRMA]` | `[TELEFON]` | `[E-POSTA]` | Çerçeve sözleşme |
| Güvenlik iletişimi | — | `[ACİL İLETİŞİM / TELEFON]` | `[GÜVENLİK E-POSTA]` | |

> Telefon listesi sunucuda değil, çevrim dışı ve basılı olarak da bulunmalıdır. E-posta hesabı ele geçirilmişse iletişim için kullanılmaz.

### 4.3 İletişim kanalları

- **Birincil:** `[SIGNAL/WHATSAPP GRUBU VEYA TELEFON KÖPRÜSÜ]` — önceden kurulmuş, üretim sisteminden bağımsız.
- **İkincil:** Telefon/SMS.
- **Kayıt:** Olay kanalına yazılanlar ekran görüntüsü/export ile arşivlenir.
- **Dış iletişim:** Yalnızca olay lideri ve iletişim sorumlusu; teknik ekip müşteriye doğrudan açıklama yapmaz.

## 5. İlk 30 dakika

Bu adımlar her olay türü için geçerlidir.

1. **Güvenliği sağlayın.** Kendinizin ve ekibinizin fiziksel/güvenlik durumunu kontrol edin. Saldırganı uyarmaktan kaçının; şüpheli hesapla konuşmayın.
2. **Olay liderini atayın.** SEV-1/2 ise derhal; SEV-3 ise aynı gün. Yedekleri bilgilendirin.
3. **Olay kaydı açın.** UTC zaman, ilk fark eden, belirti, ilk kararlar. Basit bir metin dosyası yeterlidir; sonra forma geçirin.
4. **Kanıtı koruyun.** Log, ekran görüntüsü, `AuditEvents`, nginx/API logları, Docker eventleri, DB snapshot. Silme/formatlama/üzerine yazma yok.
5. **Kapsamı kabaca belirleyin.** Hangi sistem, hangi tenant, hangi veri türü, hangi zaman aralığı, saldırgan hâlâ aktif mi?
6. **Kontrol altına alın.** Etkilenen hesabı kapat, oturumları iptal et, sırları döndür, IP engelle, gerekirse host'u ağdan izole et. Kanıtı aldıktan sonra.
7. **İç bildirim.** SEV-1/2 ise yönetim, hukuk ve iletişim; SEV-3 ise teknik lider.
8. **Dış bildirim kararını başlatın.** Hukuk/KVKK ile birlikte; süre başlamış olabilir. Bildirimi tamamlamak için incelemeyi beklemeyin; aşamalı bildirim yapılabilir.
9. **Yedekleri koruyun.** Offsite/immutable kopyaya dokunmayın; yeni yedeklerin üzerine yazılmasını engelleyin.
10. **Durum güncellemesi planlayın.** İç paydaşlara ne sıklıkta, hangi kanaldan bilgi verileceğini belirleyin.

### 5.1 Yapılmaması gerekenler

- Logları, container'ları veya diskleri "temizlik" için silmeyin.
- Kanıt toplamadan sunucuyu yeniden başlatmayın/formatlamayın.
- Saldırganla pazarlık yapmayın, fidye ödemeyin (hukuk/kolluk yönlendirmesi olmadan).
- Doğrulanmamış bilgiyi müşteriyle/paydaşla paylaşmayın.
- Aynı anda birden fazla kişiye "her şey kontrol altında" demeyin; durum netleşene kadar temkinli olun.
- Ele geçirilmiş e-posta/telefon/WhatsApp kanalını kullanmayın.

## 6. Kanıt koruma ve adli bilişim

### 6.1 Toplanacak kanıtlar

| Kanıt | Nereden | Not |
|---|---|---|
| Nginx erişim/hatası | `/var/log/nginx/`, container logları | Gerçek IP, user-agent, istek yolu |
| API logları | `docker compose logs api`, Loki | `traceId`, güvenlik olayları |
| Denetim kayıtları | `AuditEvents` tablosu | Export + hash |
| PostgreSQL logları | `docker compose logs db`, `pg_log` | Bağlantı, DDL, hata |
| Docker eventleri | `docker events --since ...` | Container/image değişimi |
| Host logları | `journalctl`, `/var/log/auth.log`, `auditd` | SSH, sudo, cron |
| Süreç/ağ | `ps aux`, `ss -tulpn`, `lsof -i` | Çalışan süreçler, bağlantılar |
| Dosya sistemi | `find`/`stat`, hash | Yeni/değişen dosyalar |
| Disk/VM snapshot | Sağlayıcı paneli | Delil olarak sakla |
| Bellek | `avml`/LiME (eğitimliyse) | Kapatmadan önce |
| Ödeme/e-posta | Sağlayıcı panelleri | Webhook, teslimat, giriş |

### 6.2 Kanıt zinciri

- Her kanıt için: ne, nereden, kim topladı, ne zaman (UTC), SHA-256 hash, saklama yeri.
- Kopyala, taşıma; orijinali koru. Mümkünse yazma korumalı medya kullan.
- Dosya adlarında tarih/saat ve kaynak belirt; boşluk yerine `_` kullan.
- Kanıtı şifreli, erişimi kısıtlı bir klasörde tut; erişim kaydı tut.
- Hukukçu yönlendiriyorsa "confidential / attorney work product" olarak işaretle.
- Olay kapanana ve yasal saklama süresi dolana kadar silme.

### 6.3 Faydalı komutlar

```bash
# Zaman damgası ve sistem bilgisi
date -u
hostnamectl
uptime

# Açık portlar ve bağlantılar
ss -tulpn
lsof -i -P -n

# Süreçler
ps auxf

# Docker
docker ps -a
docker events --since 24h
docker compose logs --since 24h api
docker compose logs --since 24h db

# Host logları
journalctl --since "24 hours ago" --no-pager
journalctl -u ssh --since "24 hours ago" --no-pager

# Dosya değişiklikleri (son 24 saat)
find /etc /opt /srv -type f -mtime -1 -ls 2>/dev/null

# Hash
sha256sum dosya
```

> Windows sunucuda PowerShell karşılıklarını kullanın; kanıt toplarken dosya özniteliklerini koruyun.

## 7. Kapsam ve etki analizi

### 7.1 Sorular

- Hangi tenant(lar), hangi kullanıcılar, hangi araçlar ve iş emirleri?
- Hangi veri türleri: kimlik, iletişim, plaka/VIN, iş emri, belge, ödeme, parola?
- Veri okundu mu, değiştirildi mi, silindi mi, dışarı aktarıldı mı?
- Saldırgan hangi hesapları/anahtarları kullandı; hâlâ geçerli mi?
- İlk erişim ne zaman; ne kadar süredir aktif?
- Yedekler etkilendi mi; geri dönüş noktası güvenilir mi?
- Aynı açık başka tenant'larda da kullanılabilir mi?

### 7.2 Etki kategorileri

| Kategori | Örnek | Öncelik |
|---|---|---|
| Gizlilik ihlali | Veri okuma/sızdırma, belge indirme | KVKK + müşteri bildirimi |
| Bütünlük ihlali | Veri değiştirme/silme, sahte fatura | Yedekten dönüş + denetim |
| Erişilebilirlik | Fidye, DDoS, disk arızası | İş sürekliliği |
| Hesap ele geçirme | Platform/tenant kullanıcısı | Oturum iptali + sır rotasyonu |
| Ödeme sahteciliği | Sahte webhook, ücretsiz abonelik | Ödeme sağlayıcı + finans |
| Tedarikçi | DNS/e-posta/barındırma ihlali | Koordinasyon + alternatif |

## 8. Kontrol altına alma

### 8.1 Hesap ve oturum

- Etkilenen hesabı devre dışı bırak; `SessionStamp` ile tüm oturumları iptal et.
- Parolayı, MFA'yı ve kurtarma kodlarını sıfırla; kullanıcıya yeni davet gönder.
- Aynı parolayı kullanan diğer hesapları kontrol et; varsa parolalarını sıfırla.
- Platform yöneticisi etkilendiyse tüm platform oturumlarını ve destek oturumlarını kapat.
- API anahtarları, webhook sırları, SMTP parolası ve DB parolasını döndür.

### 8.2 Sunucu ve ağ

- Etkilenen host'u güvenlik grubu/firewall ile izole et; yalnızca yönetim erişimini bırak.
- Kanıt snapshot'ı al; ardından temiz imajdan yeniden kurmayı değerlendir.
- Bilinmeyen dış bağlantıları engelle; egress'i yalnızca gerekli hedeflere aç.
- Şüpheli container'ları durdur; imaj digest'lerini ve başlangıç komutlarını kontrol et.
- SSH anahtarlarını ve `authorized_keys` dosyalarını gözden geçir; bilinmeyen anahtarları kaldır.
- Cron/systemd timer'ları, yeni kullanıcıları ve sudoers değişikliklerini kontrol et.

### 8.3 Veritabanı ve yedek

- DB kullanıcı parolasını döndür; uygulama ve migration rollerini ayır.
- Şüpheli oturumları `pg_stat_activity` ile kes; bağlantıları kısıtla.
- Veri bütünlüğünü kontrol et; gerekiyorsa salt okunur moda al.
- Offsite/immutable yedeğe dokunma; yeni yedeklerin üzerine yazılmasını engelle.
- Geri dönüş noktasını doğrula; fidye/şifreleme varsa temiz yedek seç.

### 8.4 Ödeme ve iletişim

- Ödeme webhook sırrını döndür; şüpheli işlemleri askıya al.
- Sağlayıcıya fraud/chargeback bildirimi yap; ödeme linklerini geçici kapat.
- E-posta hesabı ele geçirildiyse parola + MFA + oturumları sıfırla; gönderilmiş iletileri incele.
- DNS değişikliklerini kontrol et; registrar kilidini ve MFA'yı doğrula.

## 9. Kök neden, temizlik ve kurtarma

### 9.1 Kök neden

- İlk erişim vektörü: zayıf/çalınmış parola, oltalama, açık CVE, yanlış yapılandırma, tedarikçi, insider.
- Kalıcılık: yeni kullanıcı, SSH anahtarı, cron, container, web shell, DB trigger, API anahtarı.
- Yatay hareket: aynı parola, paylaşılan sır, zayıf ağ segmenti.
- Veri erişimi: hangi tablolar/dosyalar, ne kadar, nereye?

### 9.2 Temizlik

- Açığı kapat: yama, yapılandırma düzeltmesi, yetki daraltma.
- Zararlı yazılım/web shell/container varsa temiz imajdan yeniden kur; "temizleme" yerine yeniden kurulumu tercih et.
- Tüm sırları döndür; etkilenmiş olabilecek tüm oturumları kapat.
- Yetkisiz kullanıcı/anahtar/cron/container bırakma.
- Düzeltmeyi test et; aynı açığın başka ortamda olmadığını doğrula.

### 9.3 Kurtarma

1. Temiz yedek ve temiz imaj seç; yedek yaşını ve bütünlüğünü doğrula.
2. Ayrı bir ortamda geri yükle; giriş, iş emri, belge, portal ve ödeme akışlarını test et.
3. Üretime aşamalı dön: iç test → pilot tenant → tüm tenantlar.
4. Dönüş sonrası 2 hafta yoğun izleme; anormal giriş/veri erişimi alarmlarını sıkılaştır.
5. Müşteriye durum ve veri doğrulama bilgisi ver.
6. Kurtarma sonrası yedekleri yeniden doğrula; yeni temiz baseline oluştur.

## 10. KVKK ve bildirim

### 10.1 Rol ayrımı

- **Servis360 veri işleyen:** Müşteri/araç/iş emri verisinde servis işletmesi veri sorumlusudur. Servis360 ihlali gecikmeksizin ilgili işletmeye bildirir; DPA hedefi 24 saattir. Kurul'a bildirim yükümlülüğü işletmededir.
- **Servis360 veri sorumlusu:** Kendi platform hesapları, faturalama, güvenlik/denetim kayıtları, portal kimlik bilgileri ve destek kayıtlarında Servis360 sorumludur. 72 saatlik Kurul bildirimi ve etkilenen kişilere bildirim değerlendirmesi yapılır.
- **Belirsizse:** Hukukçuyla birlikte veri sorumlusu/işleyen rolü belirlenir; iki taraf da bildirim yükümlülüğünü geciktirmez.

### 10.2 Bildirim kararı

Aşağıdakilerden biri varsa veri ihlali değerlendirmesi yapın:

- Kişisel veriye yetkisiz erişim veya erişim şüphesi.
- Verinin kaybı, silinmesi, değiştirilmesi veya ifşası.
- Parola/oturum/anahtar ele geçirilmesi ve kişisel veriye erişim olasılığı.
- Yanlış alıcıya e-posta/belge gönderimi.
- Fidye yazılımı veya hizmet dışı kalma nedeniyle veri erişilemezliği.

**Süreler (hukukçu teyidiyle):**

- Servis360 → veri sorumlusu işletme: gecikmeksizin, DPA hedefi 24 saat.
- Veri sorumlusu → KVKK Kurulu: öğrenmeden itibaren en kısa sürede, en geç 72 saat.
- Veri sorumlusu → etkilenen kişiler: gerekliyse en kısa sürede, anlaşılır dille.
- Tüm bildirimler kayıt altına alınır; geç bildirim gerekçesi yazılır.

### 10.3 Bildirim içeriği

- Olayın niteliği ve ne zaman fark edildiği.
- Etkilenen kişi kategorileri ve yaklaşık sayı.
- Etkilenen veri türleri (kimlik, iletişim, araç, iş emri, belge, ödeme).
- Olası sonuçlar ve riskler.
- Alınan/alınacak tedbirler.
- İletişim noktası ve daha fazla bilgi.
- Bilinmeyenler için "henüz tespit edilemedi" yazın; spekülasyon yapmayın.

### 10.4 Bildirim yapılmaması

- Bildirim yapılmaması kararı hukukçu tarafından gerekçelendirilir ve kaydedilir.
- "Veri az" veya "muhtemelen erişilmedi" tek başına yeterli gerekçe değildir; kanıt gerekir.
- Bildirimi geciktirmek için incelemenin bitmesini beklemeyin; aşamalı bildirim yapın.

## 11. İletişim

### 11.1 İlkeler

- Tek sözcü: olay lideri + iletişim sorumlusu.
- Gerçeklere dayalı, sakin, suçlayıcı olmayan dil.
- Kişisel veri, saldırgan detayı veya güvenlik açığı kamuya açıklanmaz.
- Her açıklamada bir sonraki güncelleme zamanı verilir.
- Müşteriye "ne oldu, hangi veri, ne yaptık, ne yapmalı, kime ulaşmalı" çerçevesi.

### 11.2 Şablonlar

**İlk iç bildirim:**

> Konu: [SEV-X] Güvenlik olayı — ilk bildirim  
> Bugün [TARİH/SAAT UTC] itibarıyla [KISA TANIM] tespit edildi. Olay lideri [AD]. Şu an [ETKİLENEN SİSTEM] izole edildi; kanıt korunuyor. İlk değerlendirme: [KAPSAM]. Bir sonraki güncelleme [SAAT UTC]. Bu kanal dışında paylaşım yapmayın.

**Müşteriye ilk bildirim:**

> Sayın [MÜŞTERİ],  
> [TARİH] tarihinde Servis360'da [KISA TANIM] tespit ettik. [ETKİLENEN HİZMET/VERİ] etkilenmiş olabilir. Olayı kontrol altına almak için [YAPILAN] adımlarını attık; [DURUM]. Şu an için sizden beklenen: [PAROLA DEĞİŞTİRME / OTURUM KAPATMA / DİKKATLİ OLMA]. Sorularınız için [İLETİŞİM]. Bir sonraki güncelleme [TARİH/SAAT].  
> [AD SOYAD], [GÖREV]

**Kamuya açıklama (hukuk onaylı):**

> [TARİH]'te Servis360 altyapısında bir güvenlik olayı tespit edilmiştir. Etkilenen veri ve kullanıcı sayısına ilişkin inceleme sürmektedir. Hizmetin güvenli şekilde geri getirilmesi için gerekli teknik ve idari tedbirler alınmıştır. Konuyla ilgili yetkili merciler bilgilendirilmiştir. Sorular için [İLETİŞİM].

### 11.3 Yapılmaması gereken iletişim

- "Hiçbir veri etkilenmedi" demek için kanıt yoksa söylemeyin.
- Saldırganın adını, yöntemini veya açığı kamuya açıklamayın.
- Müşterileri suçlamayın; "sizin parolanız zayıftı" gibi ifadelerden kaçının.
- Sosyal medyada tartışmaya girmeyin; tek kanal kullanın.

## 12. Olay sonrası

### 12.1 Kapanış kriterleri

- Saldırgan erişimi kesildi; tüm sırlar döndürüldü.
- Hizmet doğrulandı; veri bütünlüğü kontrol edildi.
- Yasal bildirimler yapıldı veya gerekçeli karar kaydedildi.
- Kanıtlar arşivlendi; erişim kısıtlandı.
- Müşteri iletişimi tamamlandı.
- Düzeltici tedbirler sahiplendirildi ve tarihlendirildi.

### 12.2 Kök neden raporu

5 iş günü içinde:

- Yönetici özeti (SEV, etki, süre).
- Zaman çizelgesi (UTC).
- İlk erişim vektörü ve kök neden.
- Tespit, müdahale ve kurtarma değerlendirmesi.
- Etkilenen veri/kişi/tenant.
- Yasal bildirimler.
- İyi gidenler / geliştirilecekler.
- Düzeltici tedbirler: sahip, tarih, test, durum.

### 12.3 Takip

- Risk kaydını güncelle.
- Kontrolleri ve testleri ekle; tatbikatta doğrula.
- Politika/prosedür/runbook'u güncelle.
- Çalışan farkındalığı eğitimi planla.
- 30/60/90 gün sonra tedbirlerin etkinliğini kontrol et.

## 13. Playbook'lar

### 13.1 Platform yöneticisi hesabının ele geçirilmesi

**Belirti:** Özel ağ dışından giriş, bilinmeyen destek girişi, yeni platform sahibi, parola görüntüleme/sıfırlama, anormal tenant erişimi.

1. Tüm platform oturumlarını ve destek oturumlarını iptal et (`SessionStamp`).
2. Platform sahibi parolasını, MFA'sını ve kurtarma kodlarını sıfırla.
3. `AuditEvents` ve nginx/API loglarından erişilen tenant'ları ve verileri belirle.
4. Destek girişi/parola görüntüleme kayıtlarını incele; hangi parolalar açığa çıktı?
5. Açığa çıkan tüm işletme parolalarını sıfırla; kullanıcıları bilgilendir.
6. `PLATFORM_LOGIN_LOCAL_ONLY=true` ve VPN/IP allowlist'i doğrula; proxy header'larını kontrol et.
7. MFA zorunluluğunu ve oturum süresini sıkılaştır.
8. KVKK/DPA bildirim değerlendirmesi yap.

### 13.2 Tenant hesabı ele geçirme / credential stuffing

**Belirti:** Aynı hesapta çok sayıda başarısız giriş, yeni IP/cihaz, anormal veri erişimi, kullanıcı bildirimi.

1. Hesabı kilitle; tüm oturumları iptal et.
2. Parola + MFA sıfırla; kullanıcıya güvenli kanaldan ulaş.
3. Aynı IP'den diğer hesapları kontrol et; etkilenenleri kilitle.
4. IP'yi edge'de engelle; hız sınırını sıkılaştır.
5. Erişilen müşteri/araç/iş emri/belgeleri belirle; dışa aktarma var mı?
6. Tenant sahibine ve gerekirse KVKK'ya bildir.
7. MFA'yı zorunlu hale getir; parola politikasını gözden geçir.

### 13.3 Kiracılar arası veri sızıntısı / IDOR

**Belirti:** Bir kullanıcı başka tenant'ın verisini görüyor; API'de beklenmeyen kayıt; testte A→B erişimi.

1. Etkilenen ucu geçici olarak devre dışı bırak veya erişimi kısıtla.
2. Erişilen kayıtları ve tenant'ları belirle; loglardan tekrarı kontrol et.
3. Açığı düzelt; `TenantId`/sahiplik kontrolü ekle; RLS varsa politikayı düzelt.
4. Tüm tenant uçları için negatif testleri çalıştır.
5. Etkilenen tenant sahiplerine bildir; KVKK değerlendirmesi yap.
6. `IgnoreQueryFilters` kullanımını gözden geçir; allowlist'i daralt.

### 13.4 Fidye yazılımı / sunucu ele geçirilmesi

**Belirti:** Dosyaların şifrelenmesi, fidye notu, anormal CPU/disk, bilinmeyen süreç/container, yedeklerin silinmesi.

1. Host'u ağdan izole et; snapshot al; kanıtı koru.
2. Offsite/immutable yedeğe erişimi kontrol et; saldırganın silemediğini doğrula.
3. Tüm sırları döndür; SSH anahtarlarını, API anahtarlarını, DB parolasını.
4. Temiz imajdan yeniden kur; etkilenen diskleri kullanma.
5. Temiz yedekten geri yükle; bütünlüğü doğrula.
6. Kolluk/hukuk/sigorta ile koordinasyon; fidye ödeme kararını hukuk ve kolluk yönlendirmesi olmadan verme.
7. KVKK/DPA bildirimi; müşteri iletişimi.
8. Kök neden: yama, yapılandırma, kimlik bilgisi, tedarikçi.

### 13.5 Yanlış alıcıya veri gönderimi / e-posta sızıntısı

**Belirti:** Yanlış e-posta, ekli belge, portal daveti; müşteri bildirimi.

1. Gönderimi durdur; mümkünse iletiyi geri çek/sil.
2. Alıcıdan veriyi silmesini iste; yazılı teyit al.
3. Etkilenen kişi ve veri türlerini belirle.
4. E-posta hesabının ele geçirilmediğini doğrula; oturumları ve kuralları kontrol et.
5. KVKK değerlendirmesi; gerekirse bildirim.
6. E-posta kurallarını, alıcı doğrulamasını ve DLP'yi gözden geçir.

### 13.6 Ödeme webhook sahteciliği

**Belirti:** İmza hatası, tutar uyuşmazlığı, aynı olayın tekrarı, ödenmemiş faturanın "ödendi" görünmesi.

1. Webhook ucunu geçici kapat; sırrı döndür.
2. Etkilenen ödemeleri/faturaları belirle; finans kayıtlarını kontrol et.
3. Sağlayıcıyla doğrula; sahte işlemleri iptal et.
4. Tutar/para birimi ve zaman damgası doğrulaması ekle.
5. IP allowlist ve hız sınırı uygula.
6. Denetim kayıtlarını ve erişim loglarını incele.
7. Gerekirse müşteri/finans bildirimi.

### 13.7 Yedek arızası / kaybı

**Belirti:** 26 saatten uzun başarısız yedek, boyut düşüşü, restore hatası, offsite gecikme.

1. Job loglarını ve disk/DB erişimini kontrol et.
2. Son başarılı yedeği ve offsite kopyayı doğrula.
3. Restore testini çalıştır; eksik veri varsa kapsamı belirle.
4. Yedek anahtarının erişilebilir olduğunu doğrula.
5. Healthchecks alarmını ve saklama politikasını kontrol et.
6. Veri kaybı varsa müşteri/KVKK değerlendirmesi yap.
7. Job'u düzelt; izleme ve uyarıyı sıkılaştır.

### 13.8 Tedarik zinciri / bağımlılık ele geçirilmesi

**Belirti:** Bilinmeyen paket sürümü, CI'da şüpheli değişiklik, imaj digest değişimi, gizli anahtar sızıntısı.

1. Etkilenen build'i durdur; üretimdeki imajı izole et.
2. Hangi sürümün ne zaman dağıtıldığını belirle; SBOM ve logları incele.
3. Şüpheli bağımlılığı/imajı kaldır; temiz sürümle yeniden derle.
4. Tüm CI/CD sırlarını ve dağıtım anahtarlarını döndür.
5. Üretimde zararlı kod/container var mı kontrol et; gerekirse yeniden kur.
6. Bağımlılıkları pinle; imza/SBOM doğrulaması ekle.
7. KVKK/DPA değerlendirmesi.

### 13.9 DDoS / hizmet kesintisi

**Belirti:** Trafik patlaması, 5xx/502/504, yavaş yanıt, kaynak tükenmesi.

1. Edge/CDN/WAF'ı devreye al; hız sınırı ve geo/IP blok uygula.
2. Uygulama ve DB kaynaklarını izle; gereksiz işleri durdur.
3. Saldırı trafiğini meşru trafikten ayır; müşteri iletişimi.
4. Sağlayıcıyla DDoS koruması/eskalasyon.
5. Olay sonrası kalıcı WAF/rate limit ve kapasite planı.
6. Veri ihlali belirtisi varsa KVKK değerlendirmesi.

### 13.10 Yönetici cihazı kaybı/çalınması

**Belirti:** Dizüstü/telefon kaybı, uzaktan oturum, şüpheli giriş.

1. Cihazı uzaktan kilitle/sil; oturumları iptal et.
2. Cihazdaki parolaları, API anahtarlarını, SSH anahtarlarını döndür.
3. MFA cihazını ve kurtarma kodlarını sıfırla.
4. Cihazda müşteri verisi varsa KVKK değerlendirmesi.
5. Disk şifrelemesi ve ekran kilidi politikasını gözden geçir.

## 14. Tatbikat ve bakım

- **Sıklık:** Yılda en az iki masa başı tatbikat; yılda bir teknik tatbikat (staging'de restore/izolasyon).
- **Senaryolar:** Platform yöneticisi oltalama; fidye yazılımı; kiracılar arası sızıntı; yedek kaybı; ödeme webhook sahteciliği.
- **Katılımcılar:** Olay lideri, teknik, altyapı, hukuk, iletişim, yönetim.
- **Ölçüm:** İlk müdahale süresi, doğru kişilerin bilgilendirilmesi, kanıt toplama, bildirim kararı, iletişim.
- **Çıktı:** Eksikler, sahipler, tarihler; plan ve runbook güncellemesi.
- **Bakım:** Üç ayda bir kişi listesi, telefon, tedarikçi ve yedek anahtarı erişimi gözden geçirilir; yılda bir plan onaylanır.

## 15. Ekler

### 15.1 Olay kayıt formu

| Alan | Değer |
|---|---|
| Olay no | `[INC-YYYY-XXX]` |
| SEV | `[1/2/3/4]` |
| İlk fark eden | `[AD]` |
| İlk fark zamanı (UTC) | `[YYYY-MM-DD HH:MM]` |
| Olay lideri | `[AD]` |
| Etkilenen sistem/tenant | `[ ]` |
| Veri türü | `[ ]` |
| Saldırgan aktif mi? | `[Evet/Hayır/Bilinmiyor]` |
| Alınan kontroller | `[ ]` |
| Yasal bildirim | `[Gerekli/Değil/İnceleniyor]` |
| Kanıt yeri/hash | `[ ]` |
| Kapanış zamanı | `[ ]` |
| Kök neden | `[ ]` |
| Düzeltici tedbirler | `[ ]` |

### 15.2 Sır rotasyon kontrol listesi

- [ ] Platform sahibi parolası + MFA + kurtarma kodları.
- [ ] Etkilenen tüm kullanıcı parolaları; `SessionStamp`.
- [ ] PostgreSQL parolası; uygulama/migration rolleri.
- [ ] `PAYMENT_WEBHOOK_SECRET`.
- [ ] SMTP parolası.
- [ ] Data Protection anahtar halkası (gerekirse yeni anahtar + eskiyi koru).
- [ ] API anahtarları, SSH anahtarları, CI/CD sırları.
- [ ] DNS/registrar, hosting paneli, e-posta hesabı.
- [ ] Yedek deposu erişim anahtarları.
- [ ] Üçüncü taraf entegrasyon anahtarları.

### 15.3 Bildirim kontrol listesi

- [ ] Veri sorumlusu/işleyen rolü belirlendi.
- [ ] Etkilenen kişi/tenant sayısı tahmin edildi.
- [ ] Veri türleri ve olası sonuçlar yazıldı.
- [ ] Alınan tedbirler ve iletişim noktası hazır.
- [ ] Hukukçu onayı alındı.
- [ ] Servis360 → işletme bildirimi (24 saat hedefi) yapıldı.
- [ ] İşletme → Kurul bildirimi (72 saat) için bilgi sağlandı.
- [ ] Etkilenen kişilere bildirim değerlendirildi.
- [ ] Tüm bildirimler kayıt altına alındı.

### 15.4 Faydalı bağlantılar

- [Güvenlik politikası](../../SECURITY.md)
- [Güvenlik yol haritası](./guvenlik-yol-haritasi.md)
- [Hukuki metinler dizini](../legal/README.md)
- [KVKK Aydınlatma Metni](../legal/01-kvkk-aydinlatma-metni.md)
- [Veri İşleyen Sözleşmesi](../legal/04-veri-isleyen-sozlesmesi.md)

### 15.5 Değişiklik kaydı

| Tarih | Sürüm | Değişiklik |
|---|---|---|
| 3 Aralık 2026 | 1.0 | İlk olay müdahale planı; roller, ilk 30 dakika, KVKK, playbook'lar ve şablonlar. |
