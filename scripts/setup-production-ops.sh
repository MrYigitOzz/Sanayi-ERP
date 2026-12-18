#!/usr/bin/env bash
# One-time production setup for encrypted backups and the 5-minute ops monitor.
#
# Usage (on the server, from the repository root):
#   sudo ./scripts/setup-production-ops.sh
#   sudo BACKUP_RCLONE_REMOTE=offsite:servis360 ./scripts/setup-production-ops.sh
#
# The script is idempotent: it creates missing files, never overwrites an existing
# passphrase or environment file, and reinstalls the cron/logrotate definitions.
# DESTDIR is supported for a dry run into a temporary directory.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
REPO_DIR="${REPO_DIR:-$ROOT}"
DESTDIR="${DESTDIR:-}"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/servis360}"
BACKUP_REMOTE="${BACKUP_RCLONE_REMOTE:-}"
API_PORT="${API_PORT:-8080}"

if [ -z "$DESTDIR" ] && [ "$(id -u)" -ne 0 ]; then
  echo "Bu betik root gerektirir: sudo $0" >&2
  exit 1
fi
command -v openssl >/dev/null 2>&1 || { echo "openssl bulunamadı." >&2; exit 1; }
command -v curl >/dev/null 2>&1 || { echo "curl bulunamadı." >&2; exit 1; }

ETC_DIR="$DESTDIR/etc/servis360"
SBIN_DIR="$DESTDIR/usr/local/sbin"
CRON_DIR="$DESTDIR/etc/cron.d"
LOGROTATE_DIR="$DESTDIR/etc/logrotate.d"
LOG_DIR="$DESTDIR/var/log"
STATE_DIR="$DESTDIR/var/lib/servis360"
PASSPHRASE_FILE="${PASSPHRASE_FILE:-$ETC_DIR/backup-passphrase}"
BACKUP_ENV_FILE="${BACKUP_ENV_FILE:-$ETC_DIR/backup.env}"
OPS_ENV_FILE="${OPS_ENV_FILE:-$ETC_DIR/ops.env}"

install -d -m 700 "$ETC_DIR"
install -d -m 755 "$SBIN_DIR" "$CRON_DIR" "$LOGROTATE_DIR" "$LOG_DIR"
install -d -m 750 "$STATE_DIR" "$DESTDIR$BACKUP_DIR"

if [ ! -s "$PASSPHRASE_FILE" ]; then
  umask 077
  openssl rand -base64 48 > "$PASSPHRASE_FILE"
  chmod 600 "$PASSPHRASE_FILE"
  echo "[setup] yedek şifreleme parolası oluşturuldu: $PASSPHRASE_FILE"
else
  echo "[setup] mevcut yedek parola dosyası korunuyor: $PASSPHRASE_FILE"
fi
chmod 600 "$PASSPHRASE_FILE"

if [ ! -f "$BACKUP_ENV_FILE" ]; then
  cat > "$BACKUP_ENV_FILE" <<EOF
# Servis360 encrypted backup configuration (root-only).
BACKUP_DIR=$BACKUP_DIR
BACKUP_RETENTION_DAYS=14
BACKUP_ENCRYPTION_PASSPHRASE_FILE=$PASSPHRASE_FILE
# Example: offsite:servis360 after "rclone config". Leave empty for local-only.
BACKUP_RCLONE_REMOTE=$BACKUP_REMOTE
EOF
  chmod 600 "$BACKUP_ENV_FILE"
  echo "[setup] yedek ayarları oluşturuldu: $BACKUP_ENV_FILE"
else
  echo "[setup] mevcut yedek ayarları korunuyor: $BACKUP_ENV_FILE"
  if [ -n "$BACKUP_REMOTE" ]; then
    sed -i "s|^BACKUP_RCLONE_REMOTE=.*|BACKUP_RCLONE_REMOTE=$BACKUP_REMOTE|" "$BACKUP_ENV_FILE"
    echo "[setup] BACKUP_RCLONE_REMOTE güncellendi: $BACKUP_REMOTE"
  fi
fi

if [ ! -f "$OPS_ENV_FILE" ]; then
  cat > "$OPS_ENV_FILE" <<EOF
# Servis360 ops-check configuration (root-only).
API_HEALTH_URL=http://127.0.0.1:$API_PORT/api/v1/health/ready
WEB_HEALTH_URL=http://127.0.0.1:8081/
BACKUP_DIR=$BACKUP_DIR
BACKUP_STATUS_FILE=$BACKUP_DIR/.last-success
BACKUP_MAX_AGE_HOURS=26
BACKUP_REQUIRE_OFFSITE=$([ -n "$BACKUP_REMOTE" ] && echo 1 || echo 0)
DISK_PATH=$BACKUP_DIR
DISK_MAX_PERCENT=80
API_5XX_MAX=10
COMPOSE_DIR=$REPO_DIR
TLS_HOST=
TLS_MIN_DAYS=14
# Slack/Teams/Mattermost incoming webhook. Leave empty to log only.
ALERT_WEBHOOK_URL=
ALERT_REPEAT_MINUTES=60
STATE_DIR=/var/lib/servis360
EOF
  chmod 600 "$OPS_ENV_FILE"
  echo "[setup] izleme ayarları oluşturuldu: $OPS_ENV_FILE"
else
  echo "[setup] mevcut izleme ayarları korunuyor: $OPS_ENV_FILE"
fi

cat > "$SBIN_DIR/servis360-backup" <<EOF
#!/usr/bin/env bash
exec "$REPO_DIR/scripts/run-backup.sh"
EOF
chmod 755 "$SBIN_DIR/servis360-backup"

cat > "$SBIN_DIR/servis360-ops-check" <<EOF
#!/usr/bin/env bash
exec "$REPO_DIR/scripts/run-ops-check.sh"
EOF
chmod 755 "$SBIN_DIR/servis360-ops-check"

cat > "$CRON_DIR/servis360-backup" <<EOF
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=""
15 3 * * * root $SBIN_DIR/servis360-backup >> $LOG_DIR/servis360-backup.log 2>&1
EOF
chmod 644 "$CRON_DIR/servis360-backup"

cat > "$CRON_DIR/servis360-ops" <<EOF
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
MAILTO=""
*/5 * * * * root $SBIN_DIR/servis360-ops-check >> $LOG_DIR/servis360-monitor.log 2>&1
EOF
chmod 644 "$CRON_DIR/servis360-ops"

cat > "$LOGROTATE_DIR/servis360" <<EOF
$LOG_DIR/servis360-*.log {
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    copytruncate
    su root root
}
EOF

if [ -z "$DESTDIR" ] && [ "$(id -u)" -eq 0 ]; then
  chown root:root "$ETC_DIR" "$PASSPHRASE_FILE" "$BACKUP_ENV_FILE" "$OPS_ENV_FILE" \
    "$SBIN_DIR/servis360-backup" "$SBIN_DIR/servis360-ops-check" \
    "$CRON_DIR/servis360-backup" "$CRON_DIR/servis360-ops" "$LOGROTATE_DIR/servis360"
fi

echo "[setup] tamamlandı."
echo "  Yedek ayarları : $BACKUP_ENV_FILE"
echo "  İzleme ayarları: $OPS_ENV_FILE"
echo "  Cron            : $CRON_DIR/servis360-backup, $CRON_DIR/servis360-ops"
echo "  Logrotate       : $LOGROTATE_DIR/servis360"
echo
echo "Sıradaki adımlar:"
echo "  1. Offsite için: sudo rclone config; ardından $BACKUP_ENV_FILE içindeki"
echo "     BACKUP_RCLONE_REMOTE değerini doldurun ve BACKUP_REQUIRE_OFFSITE=1 yapın."
echo "  2. $OPS_ENV_FILE içinde ALERT_WEBHOOK_URL ve varsa TLS_HOST değerini girin."
echo "  3. İlk yedeği elle çalıştırın: sudo $SBIN_DIR/servis360-backup"
echo "  4. İzlemeyi elle çalıştırın: sudo $SBIN_DIR/servis360-ops-check"
echo "  5. Cron servisinin çalıştığını doğrulayın: systemctl status cron"
echo "  6. Geri yükleme provası: sudo ./scripts/restore-test.sh <arşiv>"
