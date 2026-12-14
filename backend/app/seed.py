"""
Идемпотентный seed пользователей. Запускается из entrypoint после миграций.
"""
import asyncio
import logging

from sqlalchemy import select

from app.db import AsyncSessionLocal
from app.models import User
from app.security import hash_password

logger = logging.getLogger("app.seed")

SEED_USERS = [
    ("admin", "admin123", "admin"),
    ("manager", "manager123", "manager"),
    ("worker1", "worker123", "worker"),
    ("worker2", "worker123", "worker"),
]


async def seed() -> None:
    async with AsyncSessionLocal() as db:
        for username, password, role in SEED_USERS:
            r = await db.execute(select(User).where(User.username == username))
            if r.scalar_one_or_none() is not None:
                logger.info("Seed: пользователь уже существует: %s", username)
                continue
            db.add(
                User(
                    username=username,
                    password_hash=hash_password(password),
                    role=role,
                )
            )
            logger.info("Seed: создан пользователь %s (%s)", username, role)
        await db.commit()
    logger.info("Seed завершён")


if __name__ == "__main__":
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    )
    asyncio.run(seed())