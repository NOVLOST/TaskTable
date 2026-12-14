# Build context = корень репозитория:
#   docker build -f backend/Dockerfile -t schedule-backend .

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    PIP_NO_CACHE_DIR=1 \
    TZ=Europe/Ulyanovsk

# Системные зависимости для asyncpg/bcrypt
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    libpq-dev \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Зависимости
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# Код приложения
COPY backend/app ./app
COPY backend/alembic ./alembic
COPY backend/alembic.ini ./alembic.ini
COPY backend/templates ./templates
COPY backend/entrypoint.sh ./entrypoint.sh

RUN mkdir -p /app/logs && chmod +x /app/entrypoint.sh

EXPOSE 8000

CMD ["./entrypoint.sh"]