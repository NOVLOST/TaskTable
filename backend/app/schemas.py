"""
Pydantic v2 схемы запросов/ответов.
"""
from datetime import date
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

Role = Literal["worker", "manager", "admin"]

# Разрешённые значения start_time
ALLOWED_START_TIMES: set[str] = {f"{h:02d}:00" for h in range(8, 20)}


# ---------- Auth ----------

class LoginIn(BaseModel):
    username: str
    password: str
    remember_me: bool = False


class ChangePasswordIn(BaseModel):
    current_password: str
    new_password: str = Field(min_length=6)


# ---------- Users ----------

class UserOut(BaseModel):
    id: int
    username: str
    role: str


class UserCreateIn(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=6)
    role: Role


# ---------- Tasks ----------

class TaskIn(BaseModel):
    address: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1)
    date: date
    start_time: str
    duration_hours: int = Field(ge=1, le=12)
    assignee_id: Optional[int] = None

    @field_validator("start_time")
    @classmethod
    def _check_start_time(cls, v: str) -> str:
        if v not in ALLOWED_START_TIMES:
            raise ValueError(
                "start_time должен быть одним из: "
                + ", ".join(sorted(ALLOWED_START_TIMES))
            )
        return v


class TaskOut(BaseModel):
    id: int
    address: str
    description: str
    date: date
    start_time: str
    duration_hours: int
    assignee_id: Optional[int] = None
    assignee_username: Optional[str] = None


# ---------- Admin SQL ----------

class SqlIn(BaseModel):
    query: str


class SqlOut(BaseModel):
    columns: list[str]
    rows: list[list]
    rowcount: int