"""
Админ-роутер: raw SQL + чтение логов.

Замечание по admin-SQL:
    SQLAlchemy async `conn.execute()` не отдаёт строки для SELECT и
    мультизапросы через простой протокол работают нестабильно. Поэтому
    используем raw asyncpg:
      * `conn.fetch(stmt)` — для запросов, возвращающих строки (SELECT/SHOW/…)
      * `conn.execute(stmt)` — для DML/DDL, возвращает command tag с rowcount
      * Обёртка в `conn.transaction()` гарантирует атомарность мультизапроса
    Пул соединений не создаём — админ-SQL редкий, простое соединение на запрос
    не создаёт заметной нагрузки.
"""
import datetime as _dt
import logging
import os
import re
from decimal import Decimal
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse

from app.config import settings
from app.deps import require_admin
from app.models import User
from app.schemas import SqlIn

router = APIRouter(prefix="/api/admin", tags=["admin"])
logger = logging.getLogger("app.admin")

_BLOCKED_WORDS = ("drop", "truncate", "alter")
_ROW_RETURNING_KEYWORDS = (
    "SELECT",
    "SHOW",
    "EXPLAIN",
    "WITH",
    "VALUES",
    "TABLE",
)


def _check_blocklist(query: str) -> str | None:
    for word in _BLOCKED_WORDS:
        if re.search(rf"\b{word}\b", query, re.IGNORECASE):
            return word
    return None


def _serialize(v):
    if v is None:
        return None
    if isinstance(v, bool):
        return v
    if isinstance(v, (int, float, str)):
        return v
    if isinstance(v, (_dt.date, _dt.datetime, _dt.time)):
        return v.isoformat()
    if isinstance(v, Decimal):
        return float(v)
    if isinstance(v, UUID):
        return str(v)
    if isinstance(v, (bytes, bytearray, memoryview)):
        return bytes(v).decode("utf-8", errors="replace")
    if isinstance(v, list):
        return [_serialize(x) for x in v]
    if isinstance(v, dict):
        return {str(k): _serialize(val) for k, val in v.items()}
    return str(v)


def _split_sql(query: str) -> list[str]:
    """Разбивает SQL по `;`, игнорируя точки с запятой внутри строк."""
    parts: list[str] = []
    current: list[str] = []
    in_single = False
    in_double = False
    for ch in query:
        if ch == "'" and not in_double:
            in_single = not in_single
            current.append(ch)
        elif ch == '"' and not in_single:
            in_double = not in_double
            current.append(ch)
        elif ch == ";" and not in_single and not in_double:
            parts.append("".join(current))
            current = []
        else:
            current.append(ch)
    if current:
        parts.append("".join(current))
    return parts


async def _execute_admin_sql(query: str) -> dict:
    dsn = settings.database_url.replace("postgresql+asyncpg://", "postgresql://")
    conn = await asyncpg.connect(dsn)
    try:
        async with conn.transaction():
            statements = [s.strip() for s in _split_sql(query) if s.strip()]
            if not statements:
                return {"columns": [], "rows": [], "rowcount": 0}

            last: dict = {"columns": [], "rows": [], "rowcount": 0}
            for stmt in statements:
                upper = stmt.lstrip().upper()
                if upper.startswith(_ROW_RETURNING_KEYWORDS):
                    rows = await conn.fetch(stmt)
                    if rows:
                        columns = list(rows[0].keys())
                        data = [[_serialize(v) for v in row.values()] for row in rows]
                        last = {
                            "columns": columns,
                            "rows": data,
                            "rowcount": len(rows),
                        }
                    else:
                        last = {"columns": [], "rows": [], "rowcount": 0}
                else:
                    status = await conn.execute(stmt)
                    parts = status.split()
                    rowcount = (
                        int(parts[-1])
                        if parts and parts[-1].isdigit()
                        else 0
                    )
                    last = {"columns": [], "rows": [], "rowcount": rowcount}
            return last
    except asyncpg.PostgresError as e:
        raise ValueError(str(e))
    finally:
        await conn.close()


@router.post("/sql")
async def run_sql(
    data: SqlIn,
    admin: User = Depends(require_admin),
):
    blocked = _check_blocklist(data.query)
    if blocked is not None:
        logger.info(
            "Admin SQL blocked (%s): %s",
            blocked,
            data.query[:200].replace("\n", " "),
        )
        return JSONResponse(
            {"error": f"Операция запрещена: {blocked}"},
            status_code=400,
        )

    try:
        result = await _execute_admin_sql(data.query)
    except ValueError as e:
        logger.warning(
            "Admin SQL error by %s: %s | query=%s",
            admin.username,
            str(e),
            data.query[:200].replace("\n", " "),
        )
        return JSONResponse({"error": str(e)}, status_code=400)

    logger.info(
        "Admin SQL by %s: rowcount=%d | query=%s",
        admin.username,
        result["rowcount"],
        data.query[:200].replace("\n", " "),
    )
    return result


@router.get("/logs")
async def get_logs(
    request: Request,
    lines: int = 200,
    admin: User = Depends(require_admin),
):
    log_path = settings.log_file
    if not os.path.exists(log_path):
        return {"lines": []}

    lines = max(1, min(int(lines), 5000))

    try:
        with open(log_path, "rb") as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            block_size = 8192
            data = b""
            while size > 0 and data.count(b"\n") <= lines:
                read_size = min(block_size, size)
                size -= read_size
                f.seek(size)
                data = f.read(read_size) + data
            text = data.decode("utf-8", errors="replace")
            all_lines = text.splitlines()
            result_lines = all_lines[-lines:] if all_lines else []
    except OSError as e:
        logger.error("Не удалось прочитать лог-файл %s: %s", log_path, e)
        return {"lines": []}

    return {"lines": result_lines}