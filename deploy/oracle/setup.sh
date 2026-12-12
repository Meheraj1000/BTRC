#!/usr/bin/env bash
# Installs and starts the Nirapad Transit API on an Ubuntu server.
# Usage: sudo bash setup.sh [database.dump] [media.tar.gz]
# Running it again updates the code and keeps the data.
set -euo pipefail

APP=/opt/nirapad
REPO=https://github.com/Meheraj1000/BTRC.git
DUMP=${1:-}
MEDIA=${2:-}

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker

if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

# Oracle Ubuntu images reject new connections except SSH until these rules are added.
for port in 80 443; do
  if ! iptables -C INPUT -p tcp --dport "$port" -j ACCEPT 2>/dev/null; then
    iptables -I INPUT 1 -p tcp --dport "$port" -j ACCEPT
  fi
done
if command -v netfilter-persistent >/dev/null 2>&1; then
  netfilter-persistent save
fi

if [ -d "$APP/.git" ]; then
  git -C "$APP" pull --ff-only
else
  git clone "$REPO" "$APP"
fi

cd "$APP/deploy/oracle"
IP=$(curl -fsS https://api.ipify.org)
HOST="${IP//./-}.sslip.io"

if [ ! -f .env.server ]; then
  cat > .env.server <<EOF
NODE_ENV=production
TZ=Asia/Dhaka
API_PREFIX=/api
API_HOST=$HOST
FRONTEND_URL=https://nirapad-transit.vercel.app
CORS_ORIGINS=https://nirapad-transit.vercel.app
JWT_SECRET=$(openssl rand -hex 32)
JWT_REFRESH_SECRET=$(openssl rand -hex 32)
JWT_EXPIRES_IN=8h
JWT_REFRESH_EXPIRES_IN=7d
POSTGRES_USER=nirapad
POSTGRES_PASSWORD=$(openssl rand -hex 24)
POSTGRES_DB=nirapad_transit
GPS_SOURCE_MODE=SIMULATION
LOG_LEVEL=info
EOF
  chmod 600 .env.server
fi
sed -i "s/^API_HOST=.*/API_HOST=$HOST/" .env.server

compose() { docker compose --env-file .env.server "$@"; }

if [ -n "$DUMP" ]; then
  compose up -d db
  until compose exec -T db pg_isready -q; do sleep 2; done
  set -a; . ./.env.server; set +a
  compose stop backend 2>/dev/null || true
  compose exec -T db pg_restore --clean --if-exists --no-owner --no-acl \
    -U "$POSTGRES_USER" -d "$POSTGRES_DB" < "$DUMP" || true
fi

if [ -n "$MEDIA" ]; then
  compose run --rm --no-deps -v "$(realpath "$MEDIA")":/tmp/media.tar.gz:ro --entrypoint sh backend \
    -c "mkdir -p /app/storage && tar -xzf /tmp/media.tar.gz -C /app/storage"
fi

compose up -d --build
echo "API address: https://$HOST"
