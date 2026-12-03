from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import Range
from sqlalchemy.orm import Session, contains_eager, joinedload, selectinload

from app.domain import BusyInterval, GridSpec, OverlayResult, free_to_busy, merge_intervals, overlay
from app.services.availability import users_with_availability, windows_by_user
from app.models import AppUser, BusyIntervalRow, CalendarCollection, CalendarConnection, ConnectionStatus


@dataclass(frozen=True)
class MemberInfo:
    user_id: uuid.UUID
    email: str
    calendars: int
    last_synced_at: datetime | None
    in_overlay: bool
    status: str


@dataclass(frozen=True)
class CalendarAvailability:
    coverage: BusyInterval | None
    synced_at: datetime | None
    error: str | None

    def reason(self, start: datetime, end: datetime, now: datetime) -> str | None:
        if self.error:
            return self.error
        if not self.coverage or not self.synced_at:
            return "not_synced"
        if self.coverage.start > start or self.coverage.end < end:
            return "outside_coverage"
        if now - self.synced_at > timedelta(minutes=Constants.STALE_MINUTES):
            return "stale"
        return None


@dataclass(frozen=True)
class Availability:
    member: MemberInfo
    busy: list[BusyInterval]
    coverage: list[BusyInterval]
    calendars: list[CalendarAvailability]

    def reasons(self, start: datetime, end: datetime, now: datetime) -> list[str]:
        if self.calendars:
            return sorted({
                reason for calendar in self.calendars if (reason := calendar.reason(start, end, now))
            })
        if self.member.status == "manual":
            return [] if any(span.start <= start and span.end >= end for span in self.coverage) else ["manual_unmarked"]
        return ["no_calendars"]


def load_availability(
    session: Session, now: datetime, start: datetime, end: datetime, tz: ZoneInfo, user_ids: list[uuid.UUID],
) -> list[Availability]:
    users = {user.id: user for user in session.scalars(select(AppUser).where(AppUser.id.in_(user_ids)))}
    period = Range(start, end, bounds="[)")
    overlapping_intervals = CalendarCollection.busy_intervals.and_(BusyIntervalRow.period.op("&&")(period))
    collections = session.scalars(
        select(CalendarCollection)
        .join(CalendarConnection)
        .where(CalendarConnection.user_id.in_(user_ids), CalendarCollection.selected.is_(True))
        .options(contains_eager(CalendarCollection.connection), joinedload(overlapping_intervals))
    ).unique()
    per_user: dict[uuid.UUID, list[CalendarCollection]] = {user_id: [] for user_id in user_ids}
    for collection in collections:
        per_user[collection.connection.user_id].append(collection)
    manual_users = users_with_availability(session, [user_id for user_id in user_ids if not per_user[user_id]])
    manual_windows = windows_by_user(session, list(manual_users), start, end)

    results = []
    for user_id in user_ids:
        owned = per_user[user_id]
        calendars = [_calendar_availability(collection) for collection in owned]
        syncs = [item.synced_at for item in calendars if item.synced_at]
        last_synced_at = min(syncs) if syncs and len(syncs) == len(calendars) else None
        has_manual = user_id in manual_users
        status = member_status(bool(owned), False, last_synced_at, now, has_manual)
        failed = [item.error for item in calendars if item.error]
        if failed:
            status = "partial" if len(failed) < len(calendars) else (
                "auth_failed" if "access_lost" in failed else "partial"
            )
        member = MemberInfo(
            user_id, users[user_id].email or "", len(owned), last_synced_at, bool(owned or has_manual), status,
        )
        if owned:
            busy, coverage = _calendar_intervals(owned, calendars, now, start, end)
        else:
            windows = manual_windows.get(user_id, [])
            coverage = merge_intervals(marked_days(windows, tz))
            busy = [
                item for span in coverage
                for item in free_to_busy(windows, max(start, span.start), min(end, span.end))
            ]
        results.append(Availability(member, busy, coverage, calendars))
    return results


def _calendar_availability(collection: CalendarCollection) -> CalendarAvailability:
    coverage = (
        BusyInterval(collection.coverage_start, collection.coverage_end)
        if collection.coverage_start and collection.coverage_end else None
    )
    error = collection.sync_error
    if collection.connection.status == ConnectionStatus.AUTH_FAILED:
        error = "access_lost"
    return CalendarAvailability(coverage, collection.last_synced_at, error)


def _calendar_intervals(
    collections: list[CalendarCollection], calendars: list[CalendarAvailability],
    now: datetime, start: datetime, end: datetime,
) -> tuple[list[BusyInterval], list[BusyInterval]]:
    busy = []
    fresh = []
    for collection, calendar in zip(collections, calendars):
        span = calendar.coverage
        if not span or calendar.reason(span.start, span.end, now):
            continue
        fresh.append(span)
        for row in collection.busy_intervals:
            lower = max(row.period.lower, span.start, start)
            upper = min(row.period.upper, span.end, end)
            if lower < upper:
                busy.append(BusyInterval(lower, upper))
    if len(fresh) != len(collections):
        return busy, []
    lower = max(span.start for span in fresh)
    upper = min(span.end for span in fresh)
    return busy, [BusyInterval(lower, upper)] if lower < upper else []


def build_grid(
    session: Session, now: datetime, spec: GridSpec, user_ids: list[uuid.UUID],
) -> tuple[OverlayResult, list[Availability]]:
    start = datetime.combine(spec.date_from, datetime.min.time(), tzinfo=spec.tz)
    end = datetime.combine(spec.date_to + timedelta(days=1), datetime.min.time(), tzinfo=spec.tz)
    availability = load_availability(session, now, start, end, spec.tz, user_ids)
    included = [item for item in availability if item.member.in_overlay]
    return overlay(
        [item.busy for item in included], now, spec, [item.coverage for item in included], count_known_busy=True,
        user_ids=[str(item.member.user_id) for item in included],
    ), availability


def unverified(
    availability: list[Availability], start: datetime, end: datetime, now: datetime,
) -> list[dict]:
    return [
        {"user_id": str(item.member.user_id), "reasons": reasons}
        for item in availability if (reasons := item.reasons(start, end, now))
    ]


def freshness_cache_ttl(availability: list[Availability], now: datetime) -> int:
    freshness = timedelta(minutes=Constants.STALE_MINUTES)
    remaining = [
        int((calendar.synced_at + freshness - now).total_seconds())
        for item in availability for calendar in item.calendars
        if calendar.synced_at and not calendar.error and calendar.synced_at + freshness >= now
    ]
    return min([60, *remaining])


def marked_days(windows: list[BusyInterval], tz: ZoneInfo) -> list[BusyInterval]:
    """Дни (в поясе сетки), где участник отметил хоть одно окно: только в них он учитывается."""
    days: set = set()
    for item in windows:
        day = item.start.astimezone(tz).date()
        last = (item.end - timedelta(microseconds=1)).astimezone(tz).date()
        while day <= last:
            days.add(day)
            day += timedelta(days=1)
    return [
        BusyInterval(
            start=datetime.combine(day, datetime.min.time(), tzinfo=tz),
            end=datetime.combine(day + timedelta(days=1), datetime.min.time(), tzinfo=tz),
        )
        for day in sorted(days)
    ]


def member_status(
    has_calendars: bool,
    has_failed: bool,
    last_synced_at: datetime | None,
    now: datetime,
    has_manual: bool = False,
) -> str:
    """ok / manual / no_calendars / auth_failed / stale: что показать капитану про участника."""
    if not has_calendars:
        if has_manual:
            return "manual"
        return "auth_failed" if has_failed else "no_calendars"
    if last_synced_at is None or now - last_synced_at > timedelta(minutes=Constants.STALE_MINUTES):
        return "stale"
    return "ok"


def list_selected_sources(session: Session, user_id: uuid.UUID) -> list[dict]:
    rows = session.scalars(
        select(CalendarCollection)
        .join(CalendarConnection)
        .where(CalendarConnection.user_id == user_id)
        .options(selectinload(CalendarCollection.connection))
        .order_by(CalendarCollection.display_name)
    )
    return [
        {
            "id": str(item.id),
            "connection_id": str(item.connection_id),
            "name": item.display_name,
            "provider": item.connection.provider,
            "selected": item.selected,
            "status": "auth_failed" if item.sync_error == "access_lost" else (
                "sync_failed" if item.sync_error else item.connection.status
            ),
            "account_email": item.connection.account_email,
            "last_error": (
                "Календарь недоступен" if item.sync_error == "access_lost"
                else "Не удалось обновить календарь" if item.sync_error
                else item.connection.last_error if item.connection.status == ConnectionStatus.AUTH_FAILED
                else None
            ),
            "last_synced_at": item.last_synced_at,
        }
        for item in rows
        if item.selected
    ]


class Constants:
    STALE_MINUTES = 15
