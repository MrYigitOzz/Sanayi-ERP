# Servis360 merkezi log ve inceleme

Bu isteğe bağlı stack, Docker container loglarını ve `/var/log/servis360-*.log`
dosyalarını Loki'de toplar; Grafana'dan arama ve inceleme sağlar. Alarmlar
`scripts/ops-check.sh` tarafından üretilir; bu stack tek başına alarm göndermez.

## Kurulum

Linux üzerinde, Docker ve Docker Compose v2 ile:

```bash
cd observability
cp .env.example .env
# .env içindeki GRAFANA_ADMIN_PASSWORD değerini değiştirin
docker compose up -d
docker compose ps
```

Grafana: `http://127.0.0.1:3000` (yalnızca loopback). Sunucu dışından erişim için
SSH tüneli veya VPN kullanın; Grafana'yı doğrudan internete açmayın.

Loki: `http://127.0.0.1:3100`.

## Log kaynakları

- `service="api"`, `service="web"`, `service="db"`: Compose container logları.
- `job="servis360-ops"`: yedek ve ops-check cron çıktıları.

Örnek LogQL:

```logql
{service="api"} |= "HTTP"
{service="api"} |~ `HTTP [A-Z]+ [^ ]+ 5[0-9][0-9] `
{job="servis360-ops"} |= "status=FAIL"
{job="servis360-ops"} |= "backup"
```

API loglarında `LOG_FORMAT=json` kullanılırsa Grafana'da `| json` ile alanları
ayrıştırabilirsiniz.

## Saklama ve erişim

- Loki yerel dosya sisteminde 30 gün (`720h`) saklar; `loki-config.yml` içindeki
  `retention_period` ile değiştirin.
- Promtail Docker socket'ini salt okunur bağlar. Bu, host'a root eşdeğeri erişim
  demektir; observability host'unu ayrı ve kısıtlı tutun.
- Stack'i kapatmak için: `docker compose down` (veriyi silmek için `-v`).

## Alarm

`ops-check.sh` her 5 dakikada readiness, web, yedek tazeliği, disk, 5xx ve TLS
bitişini denetler. `ALERT_WEBHOOK_URL` boşsa yalnızca log üretir. Slack/Teams/
Mattermost webhook'u için `deploy/ops.env.example` dosyasına bakın. Ayrıntılı
kurulum: [üretim operasyon rehberi](../docs/operations/uretim-operasyon.md).
