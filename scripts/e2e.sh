#!/usr/bin/env bash
# Runs the Playwright suite against the local Compose stack with the deterministic
# E2E tenant enabled. The API is recreated without the seed flag afterwards.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

if ! command -v docker >/dev/null 2>&1 || ! docker info >/dev/null 2>&1; then
  echo "E2E: Docker daemon erişilebilir değil." >&2
  exit 1
fi

if [ ! -d web/node_modules ]; then
  (cd web && npm ci)
fi

env_file="${E2E_ENV_FILE:-.env}"
if [ ! -f "$env_file" ]; then
  echo "E2E: $env_file bulunamadı. önce '.env.example' dosyasını '.env' olarak kopyalayın." >&2
  exit 1
fi
env_file="$(cd "$(dirname "$env_file")" && pwd)/$(basename "$env_file")"

web_port="${WEB_PORT:-$(sed -n 's/^WEB_PORT=//p' "$env_file" | tail -n 1 | tr -d '\r')}"
web_port="${web_port:-8081}"
# Playwright opens the page on localhost; both loopback spellings are allowed so
# CLIENT_ORIGIN does not depend on how the developer copied .env.
client_origin="http://localhost:${web_port},http://127.0.0.1:${web_port}"

restore_api() {
  cd "$root"
  E2E_SEED=0 docker compose --env-file "$env_file" up -d --no-deps --force-recreate api >/dev/null 2>&1 || true
}
trap restore_api EXIT

# The suite drives the whole app from one IP; keep every API limiter out of the way,
# including the endpoint-specific auth/import/KVKK policies.
test_rate_limit="${E2E_RATE_LIMIT_API_PER_MINUTE:-10000}"
test_policy_rate_limit="${E2E_RATE_LIMIT_POLICY_PER_MINUTE:-10000}"

CLIENT_ORIGIN="$client_origin" E2E_SEED=1 \
  RATE_LIMIT_API_PER_MINUTE="$test_rate_limit" \
  RATE_LIMIT_AUTH_PER_MINUTE="$test_policy_rate_limit" \
  RATE_LIMIT_IMPORT_PER_MINUTE="$test_policy_rate_limit" \
  RATE_LIMIT_PRIVACY_PER_MINUTE="$test_policy_rate_limit" \
  docker compose --env-file "$env_file" up -d --build api web

environment="$(docker compose --env-file "$env_file" exec -T api printenv ASPNETCORE_ENVIRONMENT | tr -d '\r')"
if [ "$environment" != "Development" ]; then
  echo "E2E: ASPNETCORE_ENVIRONMENT=$environment. Test seed yalnızca Development ortamında çalışır." >&2
  exit 1
fi

api_port="$(docker compose --env-file "$env_file" port api 8080 | awk -F: '{print $NF}' | tr -d '\r')"
api_port="${api_port:-8080}"

ready=0
for _ in $(seq 1 90); do
  if curl -fsS "http://127.0.0.1:${api_port}/api/v1/health/ready" >/dev/null 2>&1 \
    && curl -fsS "http://localhost:${web_port}/" >/dev/null 2>&1; then
    ready=1
    break
  fi
  sleep 2
done
if [ "$ready" != "1" ]; then
  echo "E2E: API veya web hazır olmadı; 'docker compose logs api web' ile inceleyin." >&2
  exit 1
fi

cd web
E2E_BASE_URL="http://localhost:${web_port}" npx playwright test "$@"
