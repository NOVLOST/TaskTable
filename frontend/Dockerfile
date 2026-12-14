# ============================================================
# Stage 1: сборка CSS через Tailwind CLI
# ВАЖНО: build context должен быть КОРНЕМ репозитория:
#   docker build -f frontend/Dockerfile -t schedule-frontend .
# (это нужно, чтобы дотянуться до ../backend/templates)
# ============================================================
FROM node:20-alpine AS builder

WORKDIR /app

# Зависимости
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci || npm install

# Конфиг Tailwind и исходники CSS
COPY frontend/tailwind.config.js ./
COPY frontend/src ./src

# JS для content-сканирования
COPY frontend/static/js ./static/js

# Jinja-шаблоны (для content-сканирования)
COPY backend/templates /backend/templates

# Правим пути в конфиге под build-окружение
RUN sed -i 's|\.\./backend/templates|/backend/templates|g' tailwind.config.js

# Собираем output.css
RUN npm run build:css

# ============================================================
# Stage 2: nginx
# ============================================================
FROM nginx:1.27-alpine AS runtime

# Конфиг nginx
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

# Статика: собранный CSS + JS
COPY --from=builder /app/static /usr/share/nginx/html/static

EXPOSE 8080

CMD ["nginx", "-g", "daemon off;"]