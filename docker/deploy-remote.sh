#!/usr/bin/env bash
# Remote entrypoint for GitHub Actions → Hetzner.
# Secrets live only in server .env (never in the public git tree).
#
# Preferred path (CI sets DRACORD_USE_REGISTRY=1):
#   pull GHCR images → schema sync → rolling restart
#   NO yarn/next build on the VPS (protects shared nginx / other sites).
#
# Fallback (manual / no registry): capped sequential build on the VPS.
set -euo pipefail

DEPLOY_PATH="${DRACORD_DEPLOY_PATH:-/opt/dracord}"
BRANCH="${DRACORD_DEPLOY_BRANCH:-main}"
REPLICAS="${DRACORD_REPLICAS:-2}"

DEPLOY_LOCK="${DEPLOY_LOCK:-/var/lock/hetzner-site-deploy.lock}"
mkdir -p "$(dirname "$DEPLOY_LOCK")"
exec 9>"$DEPLOY_LOCK"
echo "==> waiting for shared deploy lock ($DEPLOY_LOCK)"
if ! flock -w 3600 9; then
  echo "ERROR: another site deploy still holds $DEPLOY_LOCK" >&2
  exit 1
fi
echo "==> acquired deploy lock"

cd "$DEPLOY_PATH"

if [[ ! -f .env ]]; then
  echo "Missing $DEPLOY_PATH/.env — create it on the server; never commit .env." >&2
  exit 1
fi

# Soft-fail if .env still looks like the public example / unsafe for prod
fail=0
check_bad() {
  local label="$1" pattern="$2"
  if grep -qE "$pattern" .env; then
    echo "ERROR: .env contains unsafe setting: $label" >&2
    fail=1
  fi
}
check_bad 'JWT_ACCESS_SECRET=change-me…' 'JWT_ACCESS_SECRET=change-me'
check_bad 'LIVEKIT_API_SECRET=secret_dracord_livekit_dev…' 'LIVEKIT_API_SECRET=secret_dracord_livekit_dev'
check_bad 'MUSIC_BOT_INTERNAL_SECRET=dracord-music-dev' 'MUSIC_BOT_INTERNAL_SECRET=dracord-music-dev'
check_bad 'APPLE_STUB_MODE=true (set false or remove)' '^APPLE_STUB_MODE=true'
check_bad 'ENABLE_DEV_LOGIN=true (set false or remove)' '^ENABLE_DEV_LOGIN=true'
if [[ "$fail" -ne 0 ]]; then
  echo "Production .env still contains example/dev secrets — refuse to deploy." >&2
  echo "Edit $DEPLOY_PATH/.env on the server, then re-run deploy." >&2
  exit 1
fi
if ! grep -qE '^ADMIN_EMAILS=.+' .env; then
  echo "Production .env missing ADMIN_EMAILS — refuse to deploy." >&2
  exit 1
fi
if ! grep -qE '^MUSIC_BOT_INTERNAL_SECRET=.{24,}' .env; then
  echo "MUSIC_BOT_INTERNAL_SECRET missing or too short (min 24) — refuse to deploy." >&2
  exit 1
fi

# YouTube müzik botu: cookie yoksa bot duvarı kaçınılmaz
if ! grep -qE '^YTDLP_COOKIES_B64=.+' .env \
  && { [[ ! -f /opt/dracord/secrets/youtube-cookies.txt ]] || ! grep -q $'\t' /opt/dracord/secrets/youtube-cookies.txt 2>/dev/null; }; then
  echo "==> UYARI: YTDLP_COOKIES_B64 / youtube-cookies.txt yok — YouTube çalma bot check ile düşer." >&2
  echo "    PC: scripts/encode-youtube-cookies.ps1 && scripts/push-youtube-cookies.ps1" >&2
fi

if [[ "${DRACORD_SKIP_GIT:-0}" != "1" ]]; then
  echo "==> Sync $DEPLOY_PATH (branch=$BRANCH)"
  git fetch --prune origin
  git checkout "$BRANCH"
  git reset --hard "origin/$BRANCH"
  # Never git clean — would risk deleting untracked .env / livekit.prod.yaml
fi

export DRACORD_COMPOSE_PROD=1
export DRACORD_REPLICAS="$REPLICAS"
export DRACORD_ROLL_MUSIC_BOT="${DRACORD_ROLL_MUSIC_BOT:-1}"
export DOCKER_BUILDKIT=1
export COMPOSE_DOCKER_CLI_BUILD=1

echo "==> Disk / Docker usage"
df -h / /var/lib/docker 2>/dev/null || df -h /
docker system df 2>/dev/null || true
ROOT_USE="$(df -P / | awk 'NR==2 {gsub(/%/,"",$5); print $5}')"
if [[ "${ROOT_USE:-0}" -ge 90 ]]; then
  echo "==> Disk >=90% — pruning dangling images/build cache (containers kept)"
  docker builder prune -f >/dev/null || true
  # Müzik botu: imaj değiştiyse yeniden oluşturulur (aynıysa compose dokunmaz). Hata deploy'u durdurmaz.
if [[ -n "${DRACORD_IMAGE_TAG:-}" ]] && docker image inspect docker-music-bot:latest >/dev/null 2>&1; then
  echo "==> music-bot (prebuilt)"
  docker compose \
    -f docker/docker-compose.yml \
    -f docker/docker-compose.zd.yml \
    -f docker/docker-compose.prod.yml \
    --env-file .env \
    up -d --no-deps --no-build music-bot || echo "!! music-bot update failed (non-fatal)" >&2
fi

docker image prune -f >/dev/null || true
fi

echo "==> Generate LiveKit prod config from .env"
LK_CFG=docker/livekit.prod.yaml
LK_BEFORE="$(sha256sum "$LK_CFG" 2>/dev/null | cut -d' ' -f1 || true)"
bash docker/generate-livekit-prod.sh .env
LK_AFTER="$(sha256sum "$LK_CFG" 2>/dev/null | cut -d' ' -f1 || true)"

echo "==> Ensure data plane"
docker compose \
  -f docker/docker-compose.yml \
  -f docker/docker-compose.zd.yml \
  -f docker/docker-compose.prod.yml \
  --env-file .env \
  up -d postgres pgbouncer redis elasticsearch

# LiveKit ayarı yalnızca açılışta okunur: dosya değiştiyse tek seferlik yeniden oluştur
# (ses odaları birkaç saniye yeniden bağlanır). Değişmediyse dokunma.
LK_ARGS=(up -d --no-deps)
if [[ -n "$LK_BEFORE" && "$LK_BEFORE" != "$LK_AFTER" ]]; then
  echo "==> LiveKit config changed — recreating livekit once"
  LK_ARGS+=(--force-recreate)
fi
docker compose \
  -f docker/docker-compose.yml \
  -f docker/docker-compose.zd.yml \
  -f docker/docker-compose.prod.yml \
  --env-file .env \
  "${LK_ARGS[@]}" livekit

USE_REGISTRY="${DRACORD_USE_REGISTRY:-0}"
if [[ -n "${DRACORD_IMAGE_TAG:-}" ]]; then
  USE_REGISTRY=1
fi

if [[ "$USE_REGISTRY" == "1" ]]; then
  echo "==> Registry deploy (no on-server app build — other sites stay up)"
  # Snapshot BEFORE pull overwrites :latest (rollback safety)
  for svc in api web admin; do
    if docker image inspect "docker-${svc}:latest" >/dev/null 2>&1; then
      docker tag "docker-${svc}:latest" "docker-${svc}:previous" || true
      echo "    pre-pull snapshot docker-${svc}:previous"
    fi
  done
  bash docker/pull-prebuilt.sh
else
  echo "==> Local build fallback (SEQUENTIAL + nice — avoids nuking shared VPS)"
  echo "    Prefer CI registry deploy (DRACORD_IMAGE_TAG). Parallel Next builds cause 502 on sibling sites."
  # One service at a time; low priority so nginx/other stacks keep CPU
  for svc in api web admin; do
    echo "==> Building (nice): $svc"
    nice -n 15 ionice -c2 -n7 docker compose \
      -f docker/docker-compose.yml \
      -f docker/docker-compose.zd.yml \
      -f docker/docker-compose.prod.yml \
      --env-file .env \
      build "$svc" \
      || nice -n 15 docker compose \
        -f docker/docker-compose.yml \
        -f docker/docker-compose.zd.yml \
        -f docker/docker-compose.prod.yml \
        --env-file .env \
        build "$svc"
  done
fi

echo "==> Schema sync (direct Postgres — required after entity changes)"
DRACORD_SCHEMA_SKIP_RECREATE=1 bash docker/schema-sync-once.sh .env

echo "==> Rolling deploy (images already ready)"
if ! DRACORD_SKIP_BUILD=1 bash docker/rolling-deploy.sh api web admin; then
  echo "==> Rolling deploy failed — dumping api logs + attempting recover"
  docker compose \
    -f docker/docker-compose.yml \
    -f docker/docker-compose.zd.yml \
    -f docker/docker-compose.prod.yml \
    --env-file .env \
    ps api || true
  for id in $(docker compose \
    -f docker/docker-compose.yml \
    -f docker/docker-compose.zd.yml \
    -f docker/docker-compose.prod.yml \
    --env-file .env \
    ps -q api 2>/dev/null || true); do
    echo "----- logs ${id:0:12} -----"
    docker logs --tail 80 "$id" 2>&1 || true
  done
  bash docker/recover-stack.sh || true
  exit 1
fi

docker image prune -f >/dev/null || true

echo "==> Smoke (local loopback)"
curl -fsS -o /dev/null -w "web %{http_code}\n" http://127.0.0.1:13000/health || true
curl -fsS -o /dev/null -w "api %{http_code}\n" http://127.0.0.1:14000/health/ready || true
curl -fsS -o /dev/null -w "admin %{http_code}\n" http://127.0.0.1:13001/health || true

# Public routing is Docker Nginx — ensure edge is on TTEN network + vhost present
# (rolling-deploy also syncs after edge recreate; this is a final guarantee)
if [[ "${DRACORD_SYNC_NGINX:-1}" == "1" ]]; then
  echo "==> Sync Dracord → ttengamesstudio-nginx (final)"
  if ! bash docker/sync-dracord-nginx.sh auto; then
    echo "!! nginx sync failed — retry" >&2
    sleep 3
    if ! bash docker/sync-dracord-nginx.sh auto; then
      echo "!! final nginx sync failed (non-fatal if edge health 200)" >&2
    fi
  fi
fi

echo "==> Deploy finished"
