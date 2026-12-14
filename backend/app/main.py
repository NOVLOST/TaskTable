"""
Точка входа FastAPI-приложения.
"""
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app.db import engine
from app.deps import get_session_payload
from app.logging_conf import setup_logging
from app.routers import admin as admin_router
from app.routers import auth as auth_router
from app.routers import pages as pages_router
from app.routers import tasks as tasks_router
from app.routers import users as users_router

setup_logging()
logger = logging.getLogger("app")


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("=== Application starting ===")
    if len(settings.secret_key) < 16:
        logger.warning("SECRET_KEY слишком короткий — задайте длинный в production")
    yield
    logger.info("=== Application shutting down ===")
    await engine.dispose()


app = FastAPI(
    title="Доска расписания задач сотрудников",
    version="1.0.0",
    lifespan=lifespan,
)

# --- CORS (для dev; в production браузер видит same-origin через nginx) ---
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# --- CSRF middleware ---
# Все мутации, кроме /api/auth/login, требуют X-CSRF-Token, равный csrf из сессии.
@app.middleware("http")
async def csrf_middleware(request: Request, call_next):
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        if request.url.path != "/api/auth/login":
            payload = get_session_payload(request)
            if payload is not None:
                header_csrf = request.headers.get("X-CSRF-Token", "")
                session_csrf = str(payload.get("csrf", ""))
                if not header_csrf or header_csrf != session_csrf:
                    return JSONResponse(
                        {"detail": "CSRF token invalid"},
                        status_code=403,
                    )
    return await call_next(request)


# --- Роутеры ---
app.include_router(auth_router.router)
app.include_router(users_router.router)
app.include_router(tasks_router.router)
app.include_router(admin_router.router)
app.include_router(pages_router.router)


@app.get("/healthz", include_in_schema=False)
async def healthz():
    return {"status": "ok"}