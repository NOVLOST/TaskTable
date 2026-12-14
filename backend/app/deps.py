"""
Зависимости FastAPI: текущий пользователь, ролевые ограничения, сессия.
"""
from typing import Optional

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.db import get_db
from app.models import User
from app.security import decode_session_cookie, make_serializer

_serializer = make_serializer(settings.secret_key)


def get_serializer():
    return _serializer


def get_session_payload(request: Request) -> Optional[dict]:
    """Декодирует cookie-сессию. Возвращает dict или None."""
    cookie = request.cookies.get("session")
    if not cookie:
        return None
    payload = decode_session_cookie(_serializer, cookie, settings.session_max_age)
    if not payload or not isinstance(payload, dict):
        return None
    if "uid" not in payload or "csrf" not in payload:
        return None
    return payload


async def get_current_user(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> User:
    payload = get_session_payload(request)
    if not payload:
        raise HTTPException(status_code=401, detail="Не авторизован")
    uid = payload.get("uid")
    if not isinstance(uid, int):
        raise HTTPException(status_code=401, detail="Не авторизован")
    result = await db.execute(select(User).where(User.id == uid))
    user = result.scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=401, detail="Не авторизован")
    return user


async def require_manager(user: User = Depends(get_current_user)) -> User:
    if user.role not in ("manager", "admin"):
        raise HTTPException(status_code=403, detail="Доступ запрещён")
    return user


async def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Доступ запрещён")
    return user