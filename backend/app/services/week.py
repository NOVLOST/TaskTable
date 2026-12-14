"""
Расчёт границ недели в часовом поясе Europe/Ulyanovsk (UTC+4).
"""
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

ULYANOVSK_TZ = ZoneInfo("Europe/Ulyanovsk")


def get_week_range(week: str) -> tuple[date, date]:
    """
    Возвращает (monday, sunday) включительно для недели:
      - 'current' — текущая неделя по Ульяновску;
      - 'next'    — та же неделя + 7 суток.
    """
    if week not in ("current", "next"):
        raise ValueError("week должен быть 'current' или 'next'")

    now = datetime.now(ULYANOVSK_TZ)
    today = now.date()
    monday = today - timedelta(days=today.weekday())
    if week == "next":
        monday = monday + timedelta(days=7)
    sunday = monday + timedelta(days=6)
    return monday, sunday