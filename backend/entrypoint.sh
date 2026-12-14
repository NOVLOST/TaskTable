#!/bin/sh
set -e

echo "==> Ожидание готовности БД (неявно, через depends_on/healthcheck)..."
echo "==> Применение миграций Alembic..."
alembic upgrade head

echo "==> Seed пользователей..."
python -m app.seed

echo "==> Запуск uvicorn..."
exec uvicorn app.main:app \
    --host 0.0.0.0 \
    --port 8000 \
    --proxy-headers \
    --forwarded-allow-ips='*'