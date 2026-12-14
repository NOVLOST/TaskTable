"""
Настройки приложения через pydantic-settings.
Значения читаются из переменных окружения и/или файла .env.
"""
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    # Подключение к БД (SQLAlchemy-формат, asyncpg-драйвер)
    database_url: str = "postgresql+asyncpg://app:app@localhost:5432/schedule"

    # Секрет для подписи cookie-сессии (itsdangerous)
    secret_key: str = "dev-secret-key-change-me-at-least-32-chars"

    # Флаг Secure для cookie (true только за HTTPS)
    cookie_secure: bool = False

    # Уровень логирования
    log_level: str = "INFO"

    # Файл лога (в контейнере /app/logs/app.log; локально — ./logs/app.log)
    log_file: str = "/app/logs/app.log"

    # CORS (dev-режим) — список через запятую
    cors_origins: str = "http://localhost:8080,http://127.0.0.1:8080"

    # Время жизни сессии (сек). 30 суток.
    session_max_age: int = 30 * 86400

    # Сколько строк лога отдавать по умолчанию в /api/admin/logs
    log_lines_default: int = 200

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()