#!/usr/bin/env bash
# Servis360 production checks: readiness, backup freshness, disk, 5xx and TLS.
# Designed for cron every 5 minutes. Prints one line per run (shipped to Loki by
# Promtail) and sends a webhook alert on state changes or hourly while failing.
#
# Exit codes: 0 = all checks passed, 1 = at least one check failed.
set -uo pipefail

ENV_FILE="${OPS_ENV_FILE:-/etc/servis360/ops.env}"
if [ -r "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
fi

API_HEALTH_URL="${API_HEALTH_URL:-http://127.0.0.1:8080/api/v1/health/ready}"
WEB_HEALTH_URL="${WEB_HEALTH_URL:-http://127.0.0.1:8081/}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/servis360}"
BACKUP_STATUS_FILE="${BACKUP_STATUS_FILE:-$BACKUP_DIR/.last-success}"
BACKUP_MAX_AGE_HOURS="${BACKUP_MAX_AGE_HOURS:-26}"
BACKUP_REQUIRE_OFFSITE="${BACKUP_REQUIRE_OFFSITE:-0}"
DISK_PATH="${DISK_PATH:-$BACKUP_DIR}"
DISK_MAX_PERCENT="${DISK_MAX_PERCENT:-80}"
API_5XX_MAX="${API_5XX_MAX:-10}"
COMPOSE_DIR="${COMPOSE_DIR:-/opt/servis360}"
TLS_HOST="${TLS_HOST:-}"
TLS_MIN_DAYS="${TLS_MIN_DAYS:-14}"
ALERT_WEBHOOK_URL="${ALERT_WEBHOOK_URL:-}"
ALERT_REPEAT_MINUTES="${ALERT_REPEAT_MINUTES:-60}"
STATE_DIR="${STATE_DIR:-/var/lib/servis360}"
DRY_RUN="${OPS_CHECK_DRY_RUN:-0}"

is_uint() { case "$1" in ''|*[!0-9]*) return 1 ;; *) return 0 ;; esac; }
for value in "$BACKUP_MAX_AGE_HOURS" "$DISK_MAX_PERCENT" "$API_5XX_MAX" "$TLS_MIN_DAYS" "$ALERT_REPEAT_MINUTES"; do
  is_uint "$value" || { echo "ops-check: numeric environment value expected, got '$value'" >&2; exit 1; }
done
case "$BACKUP_REQUIRE_OFFSITE" in 0|1) ;; *) echo "ops-check: BACKUP_REQUIRE_OFFSITE must be 0 or 1" >&2; exit 1 ;; esac

failures=()
fail() { failures+=("$1"); }

check_health() {
  local body
  if ! body="$(curl -fsS --max-time 10 "$API_HEALTH_URL" 2>/dev/null)"; then
    fail "API readiness isteği başarısız ($API_HEALTH_URL)"
    return
  fi
  if ! printf '%s' "$body" | grep -Eq '"status"[[:space:]]*:[[:space:]]*"Healthy"'; then
    fail "API readiness durumu Healthy değil"
  fi
}

check_web() {
  [ -n "$WEB_HEALTH_URL" ] || return
  local code
  code="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 "$WEB_HEALTH_URL" 2>/dev/null || true)"
  [ "$code" = "200" ] || fail "web arayüzü HTTP $code ($WEB_HEALTH_URL)"
}

check_backup() {
  if [ ! -s "$BACKUP_STATUS_FILE" ]; then
    fail "başarılı yedek işareti yok ($BACKUP_STATUS_FILE)"
    return
  fi
  local mtime age_hours archive
  mtime="$(stat -c %Y "$BACKUP_STATUS_FILE" 2>/dev/null || true)"
  if ! is_uint "$mtime"; then
    fail "yedek işareti zamanı okunamadı"
    return
  fi
  age_hours=$(( ($(date +%s) - mtime) / 3600 ))
  if [ "$age_hours" -gt "$BACKUP_MAX_AGE_HOURS" ]; then
    fail "son başarılı yedek ${age_hours} saat önce (limit ${BACKUP_MAX_AGE_HOURS})"
  fi
  if [ "$BACKUP_REQUIRE_OFFSITE" = "1" ] && ! grep -q '^offsite=true$' "$BACKUP_STATUS_FILE"; then
    fail "son yedek offsite kopyalanmamış"
  fi
  archive="$(sed -n 's/^archive=//p' "$BACKUP_STATUS_FILE" | head -1)"
  if [ -n "$archive" ] && [ ! -s "$BACKUP_DIR/$archive" ]; then
    fail "yedek işaretindeki arşiv bulunamadı ($archive)"
  fi
}

check_disk() {
  local usage
  usage="$(df -P "$DISK_PATH" 2>/dev/null | awk 'NR==2 {gsub(/%/,"",$5); print $5}')"
  if ! is_uint "$usage"; then
    fail "disk kullanımı okunamadı ($DISK_PATH)"
    return
  fi
  if [ "$usage" -gt "$DISK_MAX_PERCENT" ]; then
    fail "disk kullanımı %${usage} (limit %${DISK_MAX_PERCENT})"
  fi
}

check_5xx() {
  command -v docker >/dev/null 2>&1 || return
  [ -d "$COMPOSE_DIR" ] || return
  local logs count
  logs="$(cd "$COMPOSE_DIR" && docker compose logs --since 5m api 2>/dev/null || true)"
  count="$(printf '%s\n' "$logs" | grep -Ec 'HTTP [A-Z]+ [^ ]+ 5[0-9][0-9] ' || true)"
  count="${count:-0}"
  if [ "$count" -gt "$API_5XX_MAX" ]; then
    fail "son 5 dakikada ${count} adet 5xx yanıtı (limit ${API_5XX_MAX})"
  fi
}

check_tls() {
  [ -n "$TLS_HOST" ] || return
  command -v openssl >/dev/null 2>&1 || { fail "openssl bulunamadı"; return; }
  local host port end_date end_epoch days
  host="${TLS_HOST%%:*}"
  port="${TLS_HOST##*:}"
  [ "$port" = "$TLS_HOST" ] && port=443
  end_date="$(timeout 12 openssl s_client -servername "$host" -connect "$host:$port" </dev/null 2>/dev/null \
    | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)"
  if [ -z "$end_date" ]; then
    fail "TLS sertifikası okunamadı ($host:$port)"
    return
  fi
  end_epoch="$(date -d "$end_date" +%s 2>/dev/null || true)"
  if ! is_uint "$end_epoch"; then
    fail "TLS sertifika bitiş tarihi çözümlenemedi"
    return
  fi
  days=$(( (end_epoch - $(date +%s)) / 86400 ))
  if [ "$days" -lt "$TLS_MIN_DAYS" ]; then
    fail "TLS sertifikası ${days} gün içinde bitiyor (limit ${TLS_MIN_DAYS})"
  fi
}

send_alert() {
  local message="$1" payload
  if [ -z "$ALERT_WEBHOOK_URL" ]; then
    echo "ops-check: ALERT_WEBHOOK_URL tanımlı değil; alarm gönderilmedi." >&2
    return
  fi
  if [ "$DRY_RUN" = "1" ]; then
    echo "ops-check: DRY-RUN alarm: $message"
    return
  fi
  message="$(printf '%s' "$message" | tr '\n' ' ' | sed 's/\\/\\\\/g; s/"/\\"/g')"
  payload="{\"text\":\"$message\"}"
  if ! curl -fsS --max-time 10 -H 'Content-Type: application/json' -d "$payload" "$ALERT_WEBHOOK_URL" >/dev/null; then
    echo "ops-check: alarm webhook gönderilemedi" >&2
  fi
}

check_health
check_web
check_backup
check_disk
check_5xx
check_tls

host_name="$(hostname 2>/dev/null || echo unknown)"
status="OK"
detail=""
if [ "${#failures[@]}" -gt 0 ]; then
  status="FAIL"
  detail="$(printf '%s; ' "${failures[@]}")"
  detail="${detail%; }"
fi

now="$(date +%s)"
printf '%s status=%s host=%s detail=%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$status" "$host_name" "${detail:-none}"

state_file="$STATE_DIR/ops-check.state"
last_status=""
last_epoch=0
if [ -r "$state_file" ]; then
  IFS='|' read -r last_status last_epoch < "$state_file" || true
fi
is_uint "$last_epoch" || last_epoch=0

should_alert=0
if [ "$status" = "FAIL" ]; then
  if [ "$last_status" != "FAIL" ] || [ $((now - last_epoch)) -ge $((ALERT_REPEAT_MINUTES * 60)) ]; then
    should_alert=1
  fi
elif [ "$last_status" = "FAIL" ]; then
  should_alert=1
  detail="recovered"
fi

mkdir -p "$STATE_DIR" 2>/dev/null || true
if printf '%s|%s\n' "$status" "$now" > "$state_file.tmp" 2>/dev/null && mv "$state_file.tmp" "$state_file" 2>/dev/null; then
  :
else
  echo "ops-check: durum dosyası yazılamadı ($state_file)" >&2
fi

if [ "$should_alert" -eq 1 ]; then
  message="Servis360 ${host_name} ops-check: ${status}"
  [ -n "$detail" ] && message="${message} - ${detail}"
  send_alert "$message"
fi

[ "$status" = "OK" ] || exit 1
