"""
Роутер аутентификации: login / logout / me / change-password.
"""
import logging
import secrets

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_db
from app.deps import get_current_user, get_serializer, get_session_payload
from app.models import User
from app.schemas import ChangePasswordIn, LoginIn
from app.security import create_session_cookie, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])
logger = logging.getLogger("app.auth")


@router.post("/login")
async def login(
    data: LoginIn,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(User).where(User.username == data.username))
    user = result.scalar_one_or_none()
    if user is None or not verify_password(data.password, user.password_hash):
        logger.info("Login failed: %s", data.username)
        raise HTTPException(status_code=401, detail="Неверные учётные данные")

    csrf = secrets.token_hex(16)
    serializer = get_serializer()
    cookie_val = create_session_cookie(serializer, user.id, csrf)

    response.set_cookie(
        key="session",
        value=cookie_val,
        httponly=True,
        samesite="lax",
        secure=settings.cookie_secure,
        max_age=settings.session_max_age if data.remember_me else None,
        path="/",
    )

    logger.info("Login success: %s (id=%d)", user.username, user.id)
    return {"id": user.id, "username": user.username, "role": user.role}


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response):
    payload = get_session_payload(request)
    uid = payload.get("uid") if payload else None
    if uid is not None:
        logger.info("Logout: uid=%s", uid)
    response.delete_cookie("session", path="/")
    # Возвращаем None — FastAPI отправит 204 с применёнными к response изменениями.
    return None


@router.get("/me")
async def me(user: User = Depends(get_current_user)):
    return {"id": user.id, "username": user.username, "role": user.role}


@router.post("/change-password", status_code=204)
async def change_password(
    data: ChangePasswordIn,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not verify_password(data.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Неверный текущий пароль")

    user.password_hash = hash_password(data.new_password)
    await db.commit()
    logger.info("Password changed: %s (id=%d)", user.username, user.id)
    return None