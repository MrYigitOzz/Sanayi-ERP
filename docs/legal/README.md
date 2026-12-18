# Servis360 — Hukuki Metinler

Bu dizin, Servis360 platformunun yayına alınması için gereken temel hukuki metinleri içerir.

> **Önemli not:** Bu metinler genel bir çerçeve sunan taslaklardır; hukuki danışmanlık yerine geçmez. Yürürlüğe almadan önce KVKK, ticaret hukuku ve sözleşmeler konusunda uzman bir avukata inceletin. Şirket bilgileri, alt veri işleyenler, sunucu lokasyonları ve ticari koşullar kesinleşmeden metinleri yayımlamayın.

## Metinler

| # | Dosya | Ne zaman kullanılır? |
|---|-------|----------------------|
| 1 | [KVKK Aydınlatma Metni](./01-kvkk-aydinlatma-metni.md) | Platform kullanıcılarına, portal kullanıcılarına ve ziyaretçilere veri işleme faaliyetlerini anlatmak için. |
| 2 | [Gizlilik Politikası](./02-gizlilik-politikasi.md) | Web sitesinde ve uygulamada yayımlanan genel gizlilik/çerez açıklaması için. |
| 3 | [Kullanım Şartları](./03-kullanim-sartlari.md) | İşletme abonelikleri ve araç sahibi portalı kullanımı için genel sözleşme. |
| 4 | [Veri İşleyen Sözleşmesi](./04-veri-isleyen-sozlesmesi.md) | Her servis işletmesiyle (veri sorumlusu) imzalanacak KVKK m. 8/12 sözleşmesi. |
| 5 | [Pilot Sözleşmesi](./05-pilot-sozlesmesi.md) | Pilot müşterilerle değerlendirme dönemi için. |

## Doldurulması gereken alanlar

Köşeli parantez içindeki tüm alanlar doldurulmalıdır. Ortak alanlar:

| Alan | Açıklama |
|------|----------|
| `[ŞİRKET UNVANI]` | Platformu işleten tüzel kişinin tam unvanı. |
| `[MERSİS NO]`, `[TİCARET SİCİL NO]`, `[VERGİ DAİRESİ / VERGİ NO]` | Şirket sicil ve vergi bilgileri. |
| `[MERKEZ ADRESİ]`, `[KEP ADRESİ]`, `[TELEFON]`, `[WEB SİTESİ]` | Tebligat ve iletişim bilgileri. |
| `[KVKK E-POSTA]` | KVKK başvuruları için ayrılmış e-posta adresi (ör. kvkk@alanadiniz.com). |
| `[DESTEK E-POSTA]` | Destek ve abonelik bildirimleri için e-posta. |
| `[GÜVENLİK E-POSTA]` | Güvenlik açığı bildirimleri için ayrılmış e-posta adresi (ör. security@alanadiniz.com). |
| `[VERBİS KAYIT NO / KAPSAM DIŞI]` | VERBİS kaydı varsa kayıt numarası; yoksa “kapsam dışı” yazılmalı. |
| `[BARINDIRMA SAĞLAYICISI]`, `[BARINDIRMA ÜLKESİ/ŞEHRİ]` | VPS/veri merkezi sağlayıcısı ve sunucu lokasyonu. |
| `[E-POSTA GÖNDERİM SAĞLAYICISI]`, `[E-POSTA SAĞLAYICI ÜLKESİ]` | SMTP/e-posta altyapısı. |
| `[ÖDEME HİZMET SAĞLAYICISI]`, `[ÖDEME SAĞLAYICI ÜLKESİ]` | Ödeme kuruluşu; henüz yoksa “yapılandırılmadı” yazılmalı. |
| `[DESTEK/IT SAĞLAYICISI]`, `[DESTEK SAĞLAYICI ÜLKESİ]` | Uzaktan destek, bakım veya altyapı hizmeti veren tedarikçiler. |
| `[DNS/TLS SAĞLAYICISI]` | Alan adı, sertifika veya CDN sağlayıcısı. |
| `[ACİL İLETİŞİM / TELEFON]` | Veri ihlali bildirimi için 7/24 ulaşılabilir iletişim. |
| `[MÜŞTERİ UNVANI]`, `[MÜŞTERİ ADRESİ]`, `[MÜŞTERİ VERGİ BİLGİLERİ]`, `[MÜŞTERİ MERSİS]`, `[MÜŞTERİ YETKİLİ ADI / GÖREVİ]`, `[MÜŞTERİ YETKİLİ ADI]`, `[MÜŞTERİ E-POSTA]`, `[MÜŞTERİ KEP]`, `[MÜŞTERİ TELEFON]` | DPA ve pilot sözleşmesinde karşı taraf bilgileri. |
| `[PİLOT MÜŞTERİ UNVANI]`, `[PİLOT MÜŞTERİ ADRESİ]`, `[PİLOT MÜŞTERİ VERGİ BİLGİLERİ]`, `[PİLOT MÜŞTERİ MERSİS]`, `[PİLOT MÜŞTERİ YETKİLİ ADI / GÖREVİ]`, `[PİLOT MÜŞTERİ E-POSTA]`, `[PİLOT MÜŞTERİ TELEFON]` | Pilot sözleşmesindeki pilot müşteri taraf bilgileri. |
| `[SERVİS İŞLETMESİ UNVANI]`, `[ADRES]`, `[TELEFON]`, `[E-POSTA]`, `[KEP]` | KVKK Aydınlatma Metni Ek-1’deki araç sahibi aydınlatma şablonu için her servis işletmesinin kendi bilgileri. Bunlar Servis360 tarafından doldurulmaz. |
| `[ÜLKE]` | DPA Ek-3 ve Ek-4’te alt veri işleyenin veya alıcının ülkesi. |
| `[SÖZLEŞME TARİHİ]`, `[TARİH]`, `[AD SOYAD]`, `[GÖREV]`, `[YETKİLİ ADI / GÖREVİ]` | İmza ve taraf yetkilisi bilgileri. |
| `[PİLOT BAŞLANGIÇ TARİHİ]`, `[PİLOT BİTİŞ TARİHİ]`, `[PİLOT KULLANICI SAYISI]`, `[PİLOT ŞUBE SAYISI]`, `[PİLOT KAPSAMI]`, `[PİLOT BEDELİ]`, `[PİLOT İNDİRİMİ]`, `[EĞİTİM / KURULUM / VERİ AKTARIMI]` | Pilot sözleşmesine özgü ticari ve operasyonel alanlar. Varsayılan pilot süresi 60 gün, uzatma 30 gündür. |

Tablolarda geçen `[Aynı]`, `[Belge/ek]` ve `[Yeterlilik kararı / standart sözleşme / taahhütname / açık rıza / yurt dışı aktarım yok]` gibi ifadeler, ilgili satırdaki seçeneğin tekrarlanacağı veya belgenin ekleneceği anlamına gelir; bunları aynen bırakmayın. `[PİLOT KAPSAMI — ör. ...]`, `[PİLOT BEDELİ — ...]` ve `[PİLOT İNDİRİMİ — ...]` gibi örnek açıklamalı alanlarda yalnızca tire sonrasındaki örnek metin değiştirilir; köşeli parantezler kaldırılır.

Pilot kabul kriterlerindeki 20 iş emri, 10 randevu, 5 portal daveti, 3 saniye, 4/5 memnuniyet ve 4 saatlik kesinti eşikleri varsayılan hedeflerdir; pilot başlangıç toplantısında yazılı olarak teyit edilmelidir.

## Metinler arası tutarlılık

- KVKK Aydınlatma Metni, Gizlilik Politikası ve Kullanım Şartları 3 Aralık 2026 tarihli; Veri İşleyen Sözleşmesi ve Pilot Sözleşmesi imza tarihinde yürürlüğe girer. Tüm metinler Sürüm 1.0 taslağıdır.
- Plan fiyatları KDV hariçtir; yıllık fiyat 10 aylık bedele denk gelir.
- Deneme 30 gündür; deneme bitince seçilen planın ilk fatura dönemi başlar. Aylık planda ilk fatura, deneme bitişinden sonraki ilk 5’inci günde (deneme 5’inde biterse aynı gün) oluşturulur ve ilk dönem kısmi olabilir. Yıllık planda ilk fatura, deneme bitiş tarihinde oluşturulur ve 12 ayı kapsar. 3 günlük ek süre sonunda hesap salt okunur olur.
- Plan veya dönem değişikliği modül ve kullanıcı erişimini derhal günceller; yeni dönem bedeli bir sonraki fatura döneminden itibaren uygulanır.
- Pilot varsayılan 60 gündür, 30 güne kadar uzatılabilir; pilotta SLA yoktur, ancak öncelikli destek kuyruğu tanımlanabilir.
- Saklama: ticari/finansal kayıtlar 10 yıl; erişim logları 1 yıl; genel denetim kayıtları 2 yıl; yedekler günlük 30 gün/aylık 12 ay; silme talebi 30 gün, yedekten silme 90 gün.
- Veri ihlali bildirimi Servis360 tarafından 24 saat, veri sorumlusu tarafından Kurul’a 72 saat içinde yapılır.

## Yayın öncesi kontrol listesi

- [ ] Şirket unvanı, adres, KEP, vergi ve MERSİS bilgileri doğrulandı.
- [ ] Hangi verilerin Servis360 tarafından veri sorumlusu, hangilerinin veri işleyen sıfatıyla işlendiği netleştirildi.
- [ ] Barındırma, e-posta, ödeme ve destek sağlayıcıları ile sunucu lokasyonları listelendi.
- [ ] Yurt dışına aktarım varsa KVKK m. 9 dayanağı (yeterlilik kararı, standart sözleşme, taahhütname veya açık rıza) belirlendi.
- [ ] Her servis işletmesiyle Veri İşleyen Sözleşmesi imzalandı; Kullanım Şartları’na eklenen DPA atfı kontrol edildi.
- [ ] Servis işletmelerinin araç sahiplerine kendi aydınlatma metnini verdiği teyit edildi.
- [ ] VERBİS kayıt yükümlülüğü değerlendirildi; veri işleme envanteri hazırlandı.
- [ ] KVKK başvuru e-postası, KEP ve başvuru formu hazır; başvuruların 30 gün içinde yanıtlanması için süreç atandı.
- [ ] [Olay müdahale planı](../security/olay-mudahale-plani.md) onaylandı; kişiler, telefonlar ve 72 saatlik Kurul bildirimi akışı dolduruldu; tatbikat yapıldı.
- [ ] Saklama/silme süreleri operasyonel olarak uygulanabilir; yedeklerden silme prosedürü tanımlı.
- [ ] Metinler web sitesinde ve uygulamada erişilebilir; sürüm ve yürürlük tarihi yayımlandı.
- [ ] Deneme sonrası ilk faturanın otomatik oluştuğu kullanıcıya açıkça bildiriliyor; deneme iptal ve itiraz süreci tanımlı.
- [ ] Ödeme sağlayıcısı ticari yayın öncesi yapılandırıldı; deneme sonrası fatura ve ödeme bağlantısı test edildi.
- [ ] Günlük yedekleme, yedek şifreleme ve geri yükleme testi operasyonel olarak doğrulandı; [yol haritası](../security/guvenlik-yol-haritasi.md#104-yedek-şifreleme-offsite-ve-geri-yükleme) uygulandı.
- [ ] Destek girişi ve parola görüntüleme için destek talebi/işletme onayı bağlantısı kuruldu veya süreç yazılı olarak tanımlandı; [yol haritası](../security/guvenlik-yol-haritasi.md#108-destek-erişimi-ve-parola-kasası) uygulandı.

## Ürünle ilgili uyum notları

Aşağıdaki noktalar metinlerin vaat ettiği bazı yükümlülüklerin ürün tarafında henüz otomatik olmadığını gösterir. Yayın öncesinde bunlar için manuel süreç veya geliştirme planı oluşturulmalıdır:

1. **Veri sahibi başvuruları:** Uygulamada self-servis veri indirme/silme ekranı yok. Başvurular e-posta/KEP üzerinden alınmalı ve platform yöneticisi tarafından manuel yürütülmelidir.
2. **Saklama ve silme:** Otomatik saklama süresi dolan verilerin silinmesi/görevleri yok. Belirlenen süreler için zamanlanmış iş veya manuel prosedür gerekir.
3. **Parola kasası:** Destek amacıyla parolalar geri döndürülebilir şekilde şifreli kasada tutuluyor. Bu, KVKK’nın veri minimizasyonu ve güvenlik ilkeleri açısından yüksek riskli bir tasarımdır. Mümkünse kaldırılması; kaldırılamıyorsa yalnızca işletme sahibinin açık talebiyle, çift onayla ve denetim kaydıyla sınırlandırılması önerilir.
4. **Destek girişi ve parola görüntüleme:** Platform yöneticisinin işletme kullanıcısı olarak oturum açması ve parola görüntülemesi denetim kaydına yazılıyor. Ancak bu işlemler teknik olarak bir destek talebine veya işletme onayına bağlı değil. Sözleşmede amaçla sınırlandırılmalı; mümkünse destek talebi numarası ve işletme onayı zorunlu hale getirilmelidir.
5. **MFA:** Yönetici ve işletme sahibi hesapları için çok faktörlü kimlik doğrulama yok. Özellikle platform yöneticisi hesapları için eklenmesi önerilir.
6. **Bekleme halinde (at rest) şifreleme:** Veritabanı ve belge deposu uygulama düzeyinde şifrelenmiyor; yalnızca parola kasası şifreli. Barındırma sağlayıcısında disk şifrelemesi etkinleştirilmeli ve yedekler şifrelenmelidir.
7. **Denetim kayıtları:** “Önceki değer / yeni değer” alanları kişisel veri içerebilir. Bu kayıtlara erişim, saklama ve maskeleme kuralları tanımlanmalıdır.
8. **E-posta outbox:** Gönderilen davet/hatırlatma e-postalarının gövdeleri veritabanında tutuluyor. Saklama süresi ve erişim yetkisi sınırlandırılmalıdır.
9. **Alt veri işleyen listesi:** Barındırma, SMTP, ödeme ve destek sağlayıcıları netleştiğinde DPA Ek-3 güncellenmelidir.
10. **Pazarlama:** Şu anda pazarlama amaçlı elektronik ileti gönderilmiyor. İleride eklenirse 6563 sayılı Kanun, İYS ve açık rıza süreçleri kurulmalıdır.
11. **Deneme ve otomatik fatura:** Deneme, seçilen plan için 30 gündür. Aylık planda ilk fatura, deneme bitişinden sonraki ilk 5’inci günde; yıllık planda deneme bitiş tarihinde oluşturulur. Kullanım Şartları bu davranışı yansıtır; yine de deneme başlangıcında açık bilgilendirme/onay ve bitiş hatırlatması eklenmesi önerilir. Uygulamada abonelik iptal ucu yok; iptal talepleri e-posta/destek üzerinden manuel işlenmelidir.
12. **24 saatlik ihlal bildirimi:** DPA’daki 24 saatlik bildirim taahhüdü 7/24 iletişim veya nöbet gerektirir. Operasyonel olarak karşılanamıyorsa süre ve eskalasyon prosedürü gözden geçirilmelidir.
13. **Saklama süreleri:** Müşteri, araç ve iş emri kayıtları için öngörülen 10 yıllık süre, ticari kayıt ve zamanaşımı gerekçesine dayanır. Yalnızca gerçekten gerekli kayıtlarla sınırlandırılmalı ve hukukçu görüşü alınmalıdır.
14. **Ödeme sağlayıcısı:** Sağlayıcı yapılandırılmadığında checkout ucu 503 döner; deneme sonrası oluşan ilk fatura ödenemez ve 3 günlük ek süre sonunda hesap salt okunur olur. Ticari yayın öncesi ödeme sağlayıcısı bağlanmalı ve bu akış test edilmelidir.
15. **Yedekleme ve geri yükleme:** `scripts/backup.ps1` ve README yedek adımlarını tanımlar; ancak günlük çalışma, şifreleme, saklama ve geri yükleme testi operasyonel olarak doğrulanmalıdır. DPA Ek-2’deki günlük yedek ve yıllık geri yükleme taahhüdü ancak bu şekilde karşılanır.
16. **Tenant izolasyonu:** İzolasyon uygulama katmanındaki `TenantId` filtrelerine dayanır; PostgreSQL satır düzeyi güvenlik (RLS) yoktur. Regresyon testleri güçlendirilmeli ve mümkünse RLS eklenmelidir.

## Önerilen sonraki adımlar

- Hukukçu incelemesi ve şirket bilgilerinin doldurulması.
- Her müşteriyle imzalı DPA’nın arşivlenmesi; Kullanım Şartları’nda DPA’ya atıf.
- KVKK başvuru formu, veri ihlali bildirim şablonu ve veri işleme envanterinin hazırlanması.
- MFA, bekleme halinde (at rest) şifreleme, otomatik saklama/silme ve veri dışa aktarma için [güvenlik yol haritası](../security/guvenlik-yol-haritasi.md) ve [olay müdahale planı](../security/olay-mudahale-plani.md) takip edilmeli.
- Güvenlik açığı bildirimi için `SECURITY.md` ve `[GÜVENLİK E-POSTA]` yayımlanmalı; `security.txt` eklenmeli.
- ISO 27001 veya benzeri güvenlik çerçevesine geçiş planı; siber sorumluluk sigortası değerlendirmesi.
