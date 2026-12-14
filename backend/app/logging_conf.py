"""
Настройка логирования: stdout + ротация в файл.
Перенаправляет также логи uvicorn (access/error).
"""
import logging
import os
import sys
from logging.handlers import RotatingFileHandler

from app.config import settings


def _make_formatter() -> logging.Formatter:
    return logging.Formatter(
        fmt="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )


def setup_logging() -> None:
    level = getattr(logging, settings.log_level.upper(), logging.INFO)

    root = logging.getLogger()
    root.setLevel(level)
    # Убираем дефолтные хендлеры (например, поставленные uvicorn при импорте)
    for h in list(root.handlers):
        root.removeHandler(h)

    formatter = _make_formatter()

    # --- StreamHandler (stdout) ---
    stream_handler = logging.StreamHandler(sys.stdout)
    stream_handler.setFormatter(formatter)
    stream_handler.setLevel(level)
    root.addHandler(stream_handler)

    # --- RotatingFileHandler ---
    log_file = settings.log_file
    log_dir = os.path.dirname(log_file)
    if log_dir:
        os.makedirs(log_dir, exist_ok=True)

    try:
        file_handler = RotatingFileHandler(
            log_file,
            maxBytes=5 * 1024 * 1024,
            backupCount=5,
            encoding="utf-8",
        )
        file_handler.setFormatter(formatter)
        file_handler.setLevel(level)
        root.addHandler(file_handler)

        # Прокидываем файловый хендлер в логгеры uvicorn, чтобы access/error
        # тоже писались в файл (их стандартные stdout-хендлеры не трогаем).
        for name in ("uvicorn", "uvicorn.access", "uvicorn.error"):
            lg = logging.getLogger(name)
            if file_handler not in lg.handlers:
                lg.addHandler(file_handler)
            lg.setLevel(level)
    except OSError as exc:
        # Если файл открыть нельзя — не падаем, просто логируем в stdout.
        root.warning("Не удалось открыть лог-файл %s: %s", log_file, exc)