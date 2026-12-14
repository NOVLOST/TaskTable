"""
Роутер задач.
"""
import logging

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db import get_db
from app.deps import get_current_user, require_manager
from app.models import Task, User
from app.schemas import TaskIn, TaskOut
from app.services.tasks import check_overlap
from app.services.week import get_week_range

router = APIRouter(prefix="/api/tasks", tags=["tasks"])
logger = logging.getLogger("app.tasks")


def _task_to_dict(t: Task) -> dict:
    return {
        "id": t.id,
        "address": t.address,
        "description": t.description,
        "date": t.date.isoformat(),
        "start_time": t.start_time,
        "duration_hours": t.duration_hours,
        "assignee_id": t.assignee_id,
        "assignee_username": t.assignee.username if t.assignee else None,
    }


@router.get("", response_model=list[TaskOut])
async def list_tasks(
    week: str = "current",
    assignee_id: str = "all",
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    try:
        monday, sunday = get_week_range(week)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

    stmt = (
        select(Task)
        .options(selectinload(Task.assignee))
        .where(Task.date >= monday, Task.date <= sunday)
    )

    if user.role == "worker":
        # worker видит только свои задачи — параметр assignee_id игнорируется
        stmt = stmt.where(Task.assignee_id == user.id)
    else:
        if assignee_id != "all":
            try:
                aid = int(assignee_id)
            except ValueError:
                raise HTTPException(status_code=400, detail="Некорректный assignee_id")
            stmt = stmt.where(Task.assignee_id == aid)

    stmt = stmt.order_by(Task.date, Task.start_time, Task.id)
    result = await db.execute(stmt)
    tasks = result.scalars().all()
    return [_task_to_dict(t) for t in tasks]


@router.post("", status_code=201, response_model=TaskOut)
async def create_task(
    data: TaskIn,
    user: User = Depends(require_manager),
    db: AsyncSession = Depends(get_db),
):
    if data.assignee_id is not None:
        r = await db.execute(select(User).where(User.id == data.assignee_id))
        if r.scalar_one_or_none() is None:
            raise HTTPException(status_code=400, detail="Исполнитель не найден")

    conflict = await check_overlap(db, data)
    if conflict is not None:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Конфликт: у сотрудника уже есть задача на это время "
                f"({conflict.start_time}, {conflict.duration_hours} ч)"
            ),
        )

    task = Task(
        address=data.address,
        description=data.description,
        date=data.date,
        start_time=data.start_time,
        duration_hours=data.duration_hours,
        assignee_id=data.assignee_id,
    )
    db.add(task)
    await db.commit()

    # Перечитываем с подгрузкой assignee
    stmt = (
        select(Task)
        .options(selectinload(Task.assignee))
        .where(Task.id == task.id)
    )
    result = await db.execute(stmt)
    task = result.scalar_one()

    logger.info(
        "Task created: id=%d date=%s start=%s duration=%d assignee=%s by %s",
        task.id,
        task.date.isoformat(),
        task.start_time,
        task.duration_hours,
        task.assignee_id,
        user.username,
    )
    return _task_to_dict(task)


@router.put("/{task_id}", response_model=TaskOut)
async def update_task(
    task_id: int,
    data: TaskIn,
    user: User = Depends(require_manager),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Task).where(Task.id == task_id))
    task = result.scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=404, detail="Задача не найдена")

    if data.assignee_id is not None:
        r = await db.execute(select(User).where(User.id == data.assignee_id))
        if r.scalar_one_or_none() is None:
            raise HTTPException(status_code=400, detail="Исполнитель не найден")

    conflict = await check_overlap(db, data, exclude_id=task_id)
    if conflict is not None:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Конфликт: у сотрудника уже есть задача на это время "
                f"({conflict.start_time}, {conflict.duration_hours} ч)"
            ),
        )

    task.address = data.address
    task.description = data.description
    task.date = data.date
    task.start_time = data.start_time
    task.duration_hours = data.duration_hours
    task.assignee_id = data.assignee_id
    await db.commit()

    stmt = (
        select(Task)
        .options(selectinload(Task.assignee))
        .where(Task.id == task.id)
    )
    result = await db.execute(stmt)
    task = result.scalar_one()

    logger.info(
        "Task updated: id=%d date=%s start=%s duration=%d assignee=%s by %s",
        task.id,
        task.date.isoformat(),
        task.start_time,
        task.duration_hours,
        task.assignee_id,
        user.username,
    )
    return _task_to_dict(task)


@router.delete("/{task_id}", status_code=204)
async def delete_task(
    task_id: int,
    user: User = Depends(require_manager),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(Task).where(Task.id == task_id))
    task = result.scalar_one_or_none()
    if task is None:
        raise HTTPException(status_code=404, detail="Задача не найдена")

    await db.delete(task)
    await db.commit()
    logger.info("Task deleted: id=%d by %s", task_id, user.username)
    return Response(status_code=204)