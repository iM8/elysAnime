#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"

if ! command -v docker >/dev/null 2>&1; then
  echo "[error] Docker is required (not found)."
  echo "Install Docker Desktop: https://www.docker.com/products/docker-desktop/"
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "[error] Docker daemon is not running. Please start Docker Desktop first."
  exit 1
fi

echo "[mysql] starting container..."
cd "$ROOT_DIR"
docker compose up -d mysql

echo "[mysql] waiting for healthy..."
for i in {1..60}; do
  if docker inspect --format='{{json .State.Health.Status}}' elysanime-mysql 2>/dev/null | grep -q '"healthy"'; then
    echo "[mysql] healthy"
    break
  fi
  sleep 2
  if [ "$i" -eq 60 ]; then
    echo "[error] mysql container did not become healthy in time"
    docker compose logs --tail=100 mysql || true
    exit 1
  fi
done

echo "[db] prisma push + seed..."
cd "$ROOT_DIR/backend"
npm run prisma:push
npm run seed

echo "[dev] start backend + frontend + admin"
cd "$ROOT_DIR"
exec npm run dev:all
