from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field

from app.models import SyncStatus


class CollectionOut(BaseModel):
    id: str
    name: str
    selected: bool


class ConnectionOut(BaseModel):
    id: str
    provider: str
    status: str
    account_email: str | None
    last_error: str | None
    collections: list[CollectionOut]


class SelectCollectionsIn(BaseModel):
    selected_ids: list[str]


class SyncAccepted(BaseModel):
    ok: bool = True
    job_id: str


class SyncResult(BaseModel):
    last_synced_at: datetime
    interval_count: int


class SyncJobOut(BaseModel):
    job_id: str
    status: SyncStatus
    attempts: int
    process_count: int
    result: SyncResult | None
    error: str | None


class CalendarPasswordIn(BaseModel):
    email: str
    app_password: str = Field(min_length=8)


class UnverifiedAvailabilityOut(BaseModel):
    user_id: str
    reasons: list[str]


class GridCellOut(BaseModel):
    day_index: int
    day: str
    hour: int
    minute: int
    free_count: int
    total: int
    start: datetime
    end: datetime
    slot_start: bool
    in_slot: bool
    unverified: list[UnverifiedAvailabilityOut]
    busy_user_ids: tuple[str, ...]


class SourceOut(BaseModel):
    id: str
    connection_id: str
    name: str
    provider: str
    selected: bool
    status: str
    account_email: str | None = None
    last_error: str | None = None
    last_synced_at: datetime | None = None


class MemberOut(BaseModel):
    user_id: str
    email: str
    calendars: int
    last_synced_at: datetime | None
    in_overlay: bool
    status: str


class GridOut(BaseModel):
    date_from: str
    date_to: str
    total: int
    cells: list[GridCellOut]
    slot_minutes: int
    step_minutes: int
    sources: list[SourceOut]
    members: list[MemberOut]
    team_id: str | None = None
    generated_at: datetime
    tz: str


class CredentialsIn(BaseModel):
    email: str
    password: str = Field(min_length=1, max_length=256)


class UserOut(BaseModel):
    id: str
    email: str


class TeamCreateIn(BaseModel):
    name: str = Field(min_length=1, max_length=128)


class TeamJoinIn(BaseModel):
    invite_token: str


class TeamMemberOut(BaseModel):
    user_id: str
    email: str


class TeamOut(BaseModel):
    id: str
    name: str
    invite_token: str
    is_owner: bool
    members: list[TeamMemberOut]


class LinkConnectIn(BaseModel):
    url: str = Field(min_length=8, max_length=2048)


class MeetingIn(BaseModel):
    start: datetime
    end: datetime
    title: str | None = Field(default=None, max_length=200)
    allow_incomplete_data: bool = False
    tz: str = Field(default="Europe/Moscow", max_length=64)


class MeetingOut(BaseModel):
    id: str
    team_id: str
    start: datetime
    end: datetime
    title: str | None
    created_by_email: str
    can_cancel: bool


class AvailabilityWindowIO(BaseModel):
    start: datetime
    end: datetime


class AvailabilityIn(BaseModel):
    windows: list[AvailabilityWindowIO] = Field(default_factory=list)
