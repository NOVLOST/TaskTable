"""
Роутер пользователей (manager/admin: список; admin: создание/удаление).
"""
import logging

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.deps import require_admin, require_manager
from app.models import User
from app.schemas import UserCreateIn
from app.security import hash_password

router = APIRouter(prefix="/api/users", tags=["users"])
logger = logging.getLogger("app.users")


@router.get("")
async def list_users(
    _: User = Depends(require_manager),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(User).order_by(User.id))
    users = result.scalars().all()
    return [{"id": u.id, "username": u.username, "role": u.role} for u in users]


@router.post("", status_code=201)
async def create_user(
    data: UserCreateIn,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    existing = await db.execute(select(User).where(User.username == data.username))
    if existing.scalar_one_or_none() is not None:
        raise HTTPException(
            status_code=400,
            detail="Пользователь с таким именем уже существует",
        )

    user = User(
        username=data.username,
        password_hash=hash_password(data.password),
        role=data.role,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    logger.info("User created: %s (%s) by %s", user.username, user.role, admin.username)
    return {"id": user.id, "username": user.username, "role": user.role}


@router.delete("/{user_id}", status_code=204)
async def delete_user(
    user_id: int,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    if user_id == admin.id:
        raise HTTPException(status_code=400, detail="Нельзя удалить самого себя")

    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if user is None:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    await db.delete(user)
    await db.commit()
    logger.info("User deleted: %s (id=%d) by %s", user.username, user_id, admin.username)
    return Response(status_code=204)