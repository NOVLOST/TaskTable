"""
Доменная логика задач: проверка пересечений по времени у одного исполнителя.
"""
from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Task
from app.schemas import TaskIn


def _interval(date_obj, start_time: str, duration_hours: int) -> tuple[datetime, datetime]:
    """Возвращает [start, end) как naive datetime (локальная дата/время)."""
    h, m = (int(x) for x in start_time.split(":"))
    start_dt = datetime.combine(date_obj, datetime.min.time().replace(hour=h, minute=m))
    end_dt = start_dt + timedelta(hours=duration_hours)
    return start_dt, end_dt


async def check_overlap(
    db: AsyncSession,
    data: TaskIn,
    exclude_id: Optional[int] = None,
) -> Optional[Task]:
    """
    Проверяет, пересекается ли новая задача по времени с существующей
    задачей того же исполнителя. Возвращает конфликтующую задачу или None.
    Если assignee_id == None — пересечения не проверяем.
    """
    if data.assignee_id is None:
        return None

    new_start, new_end = _interval(data.date, data.start_time, data.duration_hours)

    # Задачи на предыдущий/текущий/следующий день — покрывает перенос через полночь
    # (start_time 19:00 + duration 12ч = 07:00 следующего дня).
    prev_day = data.date - timedelta(days=1)
    next_day = data.date + timedelta(days=1)

    stmt = select(Task).where(
        Task.assignee_id == data.assignee_id,
        Task.date >= prev_day,
        Task.date <= next_day,
    )
    if exclude_id is not None:
        stmt = stmt.where(Task.id != exclude_id)

    result = await db.execute(stmt)
    existing = result.scalars().all()

    for t in existing:
        t_start, t_end = _interval(t.date, t.start_time, t.duration_hours)
        if new_start < t_end and t_start < new_end:
            return t
    return None