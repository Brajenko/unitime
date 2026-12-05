from __future__ import annotations

from dataclasses import dataclass, field, replace
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo


@dataclass(frozen=True)
class BusyInterval:
    start: datetime
    end: datetime


@dataclass(frozen=True)
class GridSpec:
    date_from: date
    date_to: date
    time_start: time
    time_end: time
    step_minutes: int
    slot_minutes: int
    tz: ZoneInfo = field(default_factory=lambda: Constants.DISPLAY_TZ)


@dataclass(frozen=True)
class GridCell:
    start: datetime
    end: datetime
    free_count: int
    total: int
    day_index: int
    hour: int
    minute: int
    day: str
    slot_start: bool = False
    in_slot: bool = False
    busy_user_ids: tuple[str, ...] = ()


@dataclass(frozen=True)
class OverlayResult:
    cells: list[GridCell]
    total: int


def overlay(
    sources: list[list[BusyInterval]],
    now: datetime,
    spec: GridSpec | None = None,
    coverage: list[list[BusyInterval] | None] | None = None,
    count_known_busy: bool = False,
    user_ids: list[str] | None = None,
) -> OverlayResult:
    """Сетка занятости. Источник — участник: он занят, если занят в любом из своих календарей.

    Слот длины `slot_minutes` может начинаться в клетке (`slot_start`), если эта клетка и
    следующие подряд в тот же день свободны у всех и начинаются не раньше `now`.
    `in_slot` — клетка входит хотя бы в один возможный слот.
    `coverage[i]` — где источник i вообще известен (None — везде). Вне покрытия источник
    не учитывается в клетке: ни в `free_count`, ни в `total` этой клетки.
    """
    window = spec or default_grid_spec(now.date())
    total = len(sources)
    merged = [_merge(intervals) for intervals in sources]
    known = [_merge(item) if item is not None else None for item in (coverage or [None] * total)]
    step = timedelta(minutes=window.step_minutes)
    day_count = (window.date_to - window.date_from).days + 1
    cells: list[GridCell] = []
    for day_index in range(day_count):
        day = window.date_from + timedelta(days=day_index)
        cursor = datetime.combine(day, window.time_start, tzinfo=window.tz)
        day_end = datetime.combine(day, window.time_end, tzinfo=window.tz)
        while cursor + step <= day_end:
            end = cursor + step
            free_count = counted = 0
            busy_users = []
            for index, (intervals, spans) in enumerate(zip(merged, known)):
                busy = _overlaps(intervals, cursor, end)
                if spans is None or _covers(spans, cursor, end) or (count_known_busy and busy):
                    counted += 1
                    free_count += not busy
                    if busy and user_ids is not None:
                        busy_users.append(user_ids[index])
            cells.append(
                GridCell(
                    start=cursor,
                    end=end,
                    free_count=free_count,
                    total=counted,
                    day_index=day_index,
                    hour=cursor.hour,
                    minute=cursor.minute,
                    day=day.isoformat(),
                    busy_user_ids=tuple(busy_users),
                )
            )
            cursor = end
    return OverlayResult(cells=_mark_slots(cells, now, window), total=total)


def monday_of(day: date) -> date:
    return day - timedelta(days=day.weekday())


def default_grid_spec(today: date) -> GridSpec:
    return GridSpec(
        date_from=today,
        date_to=today + timedelta(days=Constants.DEFAULT_RANGE_DAYS - 1),
        time_start=time(Constants.GRID_HOUR_START),
        time_end=time(Constants.GRID_HOUR_END),
        step_minutes=Constants.DEFAULT_STEP_MINUTES,
        slot_minutes=Constants.DEFAULT_SLOT_MINUTES,
    )


def parse_clock(value: str) -> time:
    if len(value) != 5 or value[2] != ":":
        raise ValueError("Время в формате ЧЧ:ММ")
    return time.fromisoformat(value)


def validate_grid_spec(
    date_from: date,
    date_to: date,
    time_from: str,
    time_to: str,
    step_minutes: int,
    slot_minutes: int,
    tz: ZoneInfo | None = None,
) -> GridSpec:
    if step_minutes not in Constants.STEP_MINUTES:
        raise ValueError("Шаг сетки должен быть от 15 минут до 2 часов")
    if slot_minutes not in Constants.SLOT_MINUTES:
        raise ValueError("Длительность слота задана неверно")
    if slot_minutes < step_minutes or slot_minutes % step_minutes != 0:
        raise ValueError("Длительность слота должна быть кратна шагу сетки")
    if date_to < date_from or date_to == date.max:
        raise ValueError("Дата начала должна быть не позже даты конца")
    span = (date_to - date_from).days + 1
    if span > Constants.MAX_RANGE_DAYS:
        raise ValueError(f"Диапазон дат не больше {Constants.MAX_RANGE_DAYS} дней")
    start = parse_clock(time_from)
    end = parse_clock(time_to)
    if start >= end:
        raise ValueError("Время начала сетки должно быть раньше конца")
    last = datetime.combine(date(2000, 1, 1), start) + timedelta(minutes=step_minutes)
    limit = datetime.combine(date(2000, 1, 1), end)
    if last > limit:
        raise ValueError("Шаг больше выбранного окна времени")
    if datetime.combine(date(2000, 1, 1), start) + timedelta(minutes=slot_minutes) > limit:
        raise ValueError("Слот длиннее выбранного окна времени")
    return GridSpec(
        date_from=date_from,
        date_to=date_to,
        time_start=start,
        time_end=end,
        step_minutes=step_minutes,
        slot_minutes=slot_minutes,
        tz=tz or Constants.DISPLAY_TZ,
    )


def free_to_busy(free: list[BusyInterval], window_start: datetime, window_end: datetime) -> list[BusyInterval]:
    """Дополнение свободных окон до [window_start, window_end): всё неотмеченное время считается занятым."""
    busy: list[BusyInterval] = []
    cursor = window_start
    for start, end in _merge(free):
        start, end = max(start, window_start), min(end, window_end)
        if end <= start:
            continue
        if start > cursor:
            busy.append(BusyInterval(start=cursor, end=start))
        cursor = max(cursor, end)
    if cursor < window_end:
        busy.append(BusyInterval(start=cursor, end=window_end))
    return busy


def merge_intervals(intervals: list[BusyInterval]) -> list[BusyInterval]:
    return [BusyInterval(start=start, end=end) for start, end in _merge(intervals)]


def _merge(intervals: list[BusyInterval]) -> list[tuple[datetime, datetime]]:
    merged: list[tuple[datetime, datetime]] = []
    for item in sorted(intervals, key=lambda value: value.start):
        if item.end <= item.start:
            continue
        if merged and item.start <= merged[-1][1]:
            if item.end > merged[-1][1]:
                merged[-1] = (merged[-1][0], item.end)
        else:
            merged.append((item.start, item.end))
    return merged


def _overlaps(merged: list[tuple[datetime, datetime]], start: datetime, end: datetime) -> bool:
    # последний интервал, начавшийся до конца клетки; интервалы не пересекаются и отсортированы
    lo, hi = 0, len(merged)
    while lo < hi:
        mid = (lo + hi) // 2
        if merged[mid][0] < end:
            lo = mid + 1
        else:
            hi = mid
    return lo > 0 and merged[lo - 1][1] > start


def _covers(merged: list[tuple[datetime, datetime]], start: datetime, end: datetime) -> bool:
    return any(span_start <= start and span_end >= end for span_start, span_end in merged)


def _mark_slots(cells: list[GridCell], now: datetime, spec: GridSpec) -> list[GridCell]:
    if not cells:
        return cells
    length = spec.slot_minutes // spec.step_minutes
    if length < 1 or spec.slot_minutes % spec.step_minutes != 0:
        return cells
    usable = [cell.total > 0 and cell.free_count == cell.total and cell.start >= now for cell in cells]
    starts = [False] * len(cells)
    for index in range(len(cells) - length + 1):
        if all(
            usable[index + offset]
            and cells[index + offset].day_index == cells[index].day_index
            and (offset == 0 or cells[index + offset].start == cells[index + offset - 1].end)
            for offset in range(length)
        ):
            starts[index] = True
    covered = [False] * len(cells)
    for index, is_start in enumerate(starts):
        if is_start:
            for offset in range(length):
                covered[index + offset] = True
    return [
        replace(cell, slot_start=starts[index], in_slot=covered[index]) for index, cell in enumerate(cells)
    ]


class Constants:
    DISPLAY_TZ = ZoneInfo("Europe/Moscow")
    DAYS_IN_WEEK = 7
    DEFAULT_RANGE_DAYS = 7
    MAX_RANGE_DAYS = 14
    GRID_HOUR_START = 9
    GRID_HOUR_END = 21
    DEFAULT_STEP_MINUTES = 60
    DEFAULT_SLOT_MINUTES = 60
    STEP_MINUTES = (15, 30, 45, 60, 90, 120)
    SLOT_MINUTES = (15, 30, 45, 60, 90, 120, 180)
