#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SERVICES=(backend frontend admin)
PIDS=()

BACKEND_PORT=3000
FRONTEND_PORT=5173
ADMIN_PORT=5174
DB_PORT=3306

free_port() {
  local port="$1"
  local pids
  pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN || true)"

  if [ -n "$pids" ]; then
    echo "[port:$port] occupied, killing: $pids"
    kill -9 $pids 2>/dev/null || true
  fi
}

check_database() {
  if ! nc -z 127.0.0.1 "$DB_PORT" >/dev/null 2>&1; then
    echo "[warn] MySQL is not listening on 127.0.0.1:$DB_PORT"
    echo "[warn] Admin login APIs require DATABASE_URL + running MySQL."
    echo "[warn] Start MySQL first, then run:"
    echo "       cd $ROOT_DIR/backend && npm run prisma:push && npm run seed"
    echo
  fi
}

install_if_missing() {
  local service="$1"
  local service_dir="$ROOT_DIR/$service"

  if [ ! -f "$service_dir/package.json" ]; then
    echo "[$service] 跳过：未找到 package.json"
    return
  fi

  if [ ! -d "$service_dir/node_modules" ]; then
    echo "[$service] 检测到未安装依赖，正在执行 npm install..."
    (cd "$service_dir" && npm install)
  fi
}

start_service() {
  local service="$1"
  local service_dir="$ROOT_DIR/$service"

  echo "[$service] starting..."
  (
    cd "$service_dir"
    npm run dev
  ) &

  PIDS+=("$!")
}

cleanup() {
  for pid in "${PIDS[@]:-}"; do
    kill "$pid" 2>/dev/null || true
  done

  # hard cleanup for leftover dev processes in this workspace
  pkill -f "$ROOT_DIR/backend/node_modules/.bin/nodemon src/server.js" 2>/dev/null || true
  pkill -f "$ROOT_DIR/frontend/node_modules/.bin/vite" 2>/dev/null || true
  pkill -f "$ROOT_DIR/admin/node_modules/.bin/vite" 2>/dev/null || true
}

trap cleanup INT TERM EXIT

free_port "$BACKEND_PORT"
free_port "$FRONTEND_PORT"
free_port "$ADMIN_PORT"
check_database

for service in "${SERVICES[@]}"; do
  install_if_missing "$service"
done

for service in "${SERVICES[@]}"; do
  start_service "$service"
done

printf '\nAll dev services are up. Press Ctrl+C to stop all.\n\n'
printf 'Backend:  http://localhost:%s\n' "$BACKEND_PORT"
printf 'Frontend: http://localhost:%s\n' "$FRONTEND_PORT"
printf 'Admin:    http://localhost:%s\n\n' "$ADMIN_PORT"

wait
