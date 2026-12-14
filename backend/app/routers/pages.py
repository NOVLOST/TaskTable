"""
HTML-страницы (Jinja2-шаблоны из backend/templates/).
"""
import os

from fastapi import APIRouter, Depends, Request
from fastapi.responses import HTMLResponse, RedirectResponse
from fastapi.templating import Jinja2Templates
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db import get_db
from app.deps import get_session_payload
from app.models import User

# backend/app/routers/pages.py -> ... -> backend/templates
_TEMPLATES_DIR = os.path.join(
    os.path.dirname(
        os.path.dirname(
            os.path.dirname(os.path.abspath(__file__))
        )
    ),
    "templates",
)
templates = Jinja2Templates(directory=_TEMPLATES_DIR)

router = APIRouter(tags=["pages"])


def _user_dict(u: User) -> dict:
    return {"id": u.id, "username": u.username, "role": u.role}


async def _get_user_optional(request: Request, db: AsyncSession) -> User | None:
    payload = get_session_payload(request)
    if not payload:
        return None
    uid = payload.get("uid")
    if not isinstance(uid, int):
        return None
    r = await db.execute(select(User).where(User.id == uid))
    return r.scalar_one_or_none()


def _csrf_from_request(request: Request) -> str:
    payload = get_session_payload(request)
    if payload:
        return str(payload.get("csrf", ""))
    return ""


@router.get("/login", response_class=HTMLResponse)
async def login_page(request: Request, db: AsyncSession = Depends(get_db)):
    user = await _get_user_optional(request, db)
    if user is not None:
        return RedirectResponse("/", status_code=302)

    return templates.TemplateResponse(
        "login.html",
        {"request": request, "user": None, "csrf_token": ""},
    )


@router.get("/", response_class=HTMLResponse)
async def board_page(request: Request, db: AsyncSession = Depends(get_db)):
    user = await _get_user_optional(request, db)
    if user is None:
        return RedirectResponse("/login", status_code=302)

    return templates.TemplateResponse(
        "board.html",
        {
            "request": request,
            "user": _user_dict(user),
            "csrf_token": _csrf_from_request(request),
        },
    )


@router.get("/admin", response_class=HTMLResponse)
async def admin_page(request: Request, db: AsyncSession = Depends(get_db)):
    user = await _get_user_optional(request, db)
    if user is None:
        return RedirectResponse("/login", status_code=302)
    if user.role != "admin":
        return RedirectResponse("/", status_code=302)

    return templates.TemplateResponse(
        "admin.html",
        {
            "request": request,
            "user": _user_dict(user),
            "csrf_token": _csrf_from_request(request),
        },
    )