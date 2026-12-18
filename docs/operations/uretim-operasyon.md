# Üretim operasyon kurulumu

Bu rehber, pilot/production sunucusunda şifreli yedekleri, zamanlanmış görevleri,
sağlık izlemeyi ve merkezi logları devreye almak içindir. Komutlar Ubuntu/Debian
ailesi ve Docker Compose v2 varsayımıyla yazılmıştır.

## 1. Tek seferlik kurulum

Repo'yu `/opt/servis360` altına aldıktan ve `.env` dosyasını doldurduktan sonra:

```bash
cd /opt/servis360
sudo ./scripts/setup-production-ops.sh
```

Betik şunları oluşturur:

- `/etc/servis360/backup-passphrase`: yalnızca root'un okuyabildiği, 48 byte
  rastgele yedek şifreleme parolası. **Yedeklerden ayrı bir kasada saklayın.**
- `/etc/servis360/backup.env`: yedek dizini, saklama süresi, parola dosyası ve
  rclone hedefi.
- `/etc/servis360/ops.env`: izleme eşikleri, webhook ve TLS ayarları.
- `/etc/cron.d/servis360-backup`: her gün 03:15'te şifreli yedek.
- `/etc/cron.d/servis360-ops`: her 5 dakikada readiness/yedek/disk/5xx/TLS kontrolü.
- `/etc/logrotate.d/servis360`: `/var/log/servis360-*.log` için 14 günlük rotasyon.

Betik idempotenttir; mevcut parola ve env dosyalarını ezmez.

> **Ağ notu:** Compose ağı `DOCKER_SUBNET` ile sabitlenir (varsayılan `172.28.0.0/24`) ve API forwarded header'lara yalnızca `FORWARDED_TRUSTED_NETWORKS` ağından güvenir. Alt ağı değiştirdiyseniz iki değeri birlikte güncelleyip `docker compose down && docker compose up -d` çalıştırın. Böylece konteyner DNS kayıtları yeni ağda yeniden oluşur; istemci IP'si spoof edilerek hız sınırı atlatılamaz.

## 2. Offsite kopya (rclone)

Önce rclone hedefini yapılandırın:

```bash
sudo rclone config
# Örnek: [offsite] adında S3/B2/SFTP hedefi
sudo rclone lsd offsite:
```

Ardından `/etc/servis360/backup.env` içinde:

```ini
BACKUP_RCLONE_REMOTE=offsite:servis360
```

ve `/etc/servis360/ops.env` içinde:

```ini
BACKUP_REQUIRE_OFFSITE=1
```

`BACKUP_REQUIRE_OFFSITE=1` iken son başarılı yedeğin offsite kopyası yoksa alarm
üretilir. Offsite tarafta ayrıca sürümleme/immutability ve saklama politikası
uygulayın; yalnızca `rclone copy` fidye yazılımına karşı tek başına yeterli değildir.

## 3. İlk yedek ve geri yükleme provası

```bash
sudo /usr/local/sbin/servis360-backup
sudo /usr/local/sbin/servis360-ops-check

# En son arşivi bulun
ls -lt /var/backups/servis360/ | head

# Ayrı bir geçici veritabanına geri yükleme provası
sudo ./scripts/restore-test.sh /var/backups/servis360/servis360-....tar.gz.enc
```

`restore-test.sh` canlı veritabanına dokunmaz; arşivi çözer, SHA-256 doğrular,
geçici veritabanına `pg_restore` yapar ve sonunda geçici veritabanını siler.
Prova başarısızsa yedeği üretim için kullanmayın.

## 4. Alarm webhook'u

`/etc/servis360/ops.env` içine Slack/Teams/Mattermost incoming webhook URL'sini
girin:

```ini
ALERT_WEBHOOK_URL=https://hooks.slack.com/services/...
ALERT_REPEAT_MINUTES=60
```

Davranış:

- İlk hatada alarm gönderilir.
- Hata devam ederse varsayılan 60 dakikada bir tekrar gönderilir.
- Durum düzelince "recovered" alarmı gönderilir.
- Webhook boşsa yalnızca log satırı üretilir; cron logları Loki'ye gider.

Kontroller:

| Kontrol | Varsayılan | Ayar |
|---|---|---|
| API readiness | HTTP 200 + `"status":"Healthy"` | `API_HEALTH_URL` |
| Web arayüzü | HTTP 200 | `WEB_HEALTH_URL` |
| Yedek tazeliği | 26 saat | `BACKUP_MAX_AGE_HOURS` |
| Offsite zorunluluğu | kapalı | `BACKUP_REQUIRE_OFFSITE=1` |
| Disk kullanımı | %80 | `DISK_MAX_PERCENT` |
| Son 5 dk 5xx | 10 adet | `API_5XX_MAX` |
| TLS bitişi | 14 gün | `TLS_HOST`, `TLS_MIN_DAYS` |

`TLS_HOST` boşsa TLS kontrolü atlanır. Örnek: `TLS_HOST=erp.example.com:443`.

## 5. Merkezi loglar

İsteğe bağlı Loki + Promtail + Grafana stack'i:

```bash
cd /opt/servis360/observability
cp .env.example .env
# GRAFANA_ADMIN_PASSWORD değerini değiştirin
docker compose up -d
```

Grafana `http://127.0.0.1:3000` üzerinde açılır. Dış erişim için SSH tüneli
kullanın:

```bash
ssh -L 3000:127.0.0.1:3000 kullanici@sunucu
```

Ayrıntılar ve LogQL örnekleri: [observability/README.md](../../observability/README.md).

`.env` içinde `LOG_FORMAT=json` ayarlıysa API logları JSON olarak toplanır.

## 6. Doğrulama kontrol listesi

- [ ] `systemctl status cron` aktif.
- [ ] `sudo /usr/local/sbin/servis360-backup` başarılı; `.last-success` oluştu.
- [ ] `restore-test.sh` başarılı.
- [ ] `sudo /usr/local/sbin/servis360-ops-check` çıktısı `status=OK`.
- [ ] Webhook test alarmı alındı (`OPS_CHECK_DRY_RUN=0` ile geçici bir hata).
- [ ] Grafana'da `{service="api"}` ve `{job="servis360-ops"}` logları görünüyor.
- [ ] `/var/log/servis360-backup.log` logrotate ile dönüyor.
- [ ] Yedek parola dosyası yedeklerden ayrı kasada.
- [ ] Offsite hedefte sürümleme/immutability politikası doğrulandı.
