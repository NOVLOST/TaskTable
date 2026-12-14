"""
Пароли (bcrypt) и подписанная cookie-сессия (itsdangerous).
"""
from typing import Optional

import bcrypt
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer

# bcrypt не принимает пароль длиннее 72 байт — обрезаем по границе байт.
_BCRYPT_MAX_BYTES = 72


def _truncate(password: str) -> bytes:
    raw = password.encode("utf-8")
    if len(raw) > _BCRYPT_MAX_BYTES:
        return raw[:_BCRYPT_MAX_BYTES]
    return raw


def hash_password(password: str) -> str:
    return bcrypt.hashpw(_truncate(password), bcrypt.gensalt(rounds=12)).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(_truncate(password), password_hash.encode("utf-8"))
    except (ValueError, TypeError):
        return False


def make_serializer(secret_key: str) -> URLSafeTimedSerializer:
    # salt фиксирует пространство ключей (чтобы нельзя было переиспользовать
    # подпись для других целей).
    return URLSafeTimedSerializer(secret_key, salt="session")


def create_session_cookie(serializer: URLSafeTimedSerializer, user_id: int, csrf: str) -> str:
    payload = {"uid": user_id, "csrf": csrf}
    return serializer.dumps(payload)


def decode_session_cookie(
    serializer: URLSafeTimedSerializer,
    cookie: str,
    max_age: int,
) -> Optional[dict]:
    try:
        return serializer.loads(cookie, max_age=max_age)
    except (BadSignature, SignatureExpired):
        return None