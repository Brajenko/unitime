from __future__ import annotations

import uuid

import httpx
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.caldav_client import CalDavAuthError, CalDavError
from app.adapters import google
from app.adapters.google import GoogleOAuthNotConfigured
from app.config import settings
from app.api.deps import current_user
from app.db import get_db
from app.domain import Constants as DomainConstants
from app.models import AppUser, CalendarConnection, Provider, SyncJob, SyncStatus
from app.adapters.link import LinkError
from app.schemas import (
    CalendarPasswordIn, ConnectionOut, LinkConnectIn, SelectCollectionsIn,
    SyncAccepted, SyncJobOut, SyncResult,
)
from app.services import oauth_state
from app.services.connections import (
    create_password_connection,
    create_link_connection,
    create_oauth_connection,
    delete_connection,
    get_connection,
    list_connections,
    select_collections,
)

router = APIRouter()


def _serialize(connection) -> ConnectionOut:
    return ConnectionOut(
        id=str(connection.id),
        provider=connection.provider,
        status=connection.status,
        account_email=connection.account_email,
        last_error=connection.last_error,
        collections=[
            {"id": str(item.id), "name": item.display_name, "selected": item.selected}
            for item in connection.collections
        ],
    )


@router.get("/providers")
def providers():
    return [
        {"id": Provider.GOOGLE, "name": "Google", "oauth": True},
        {"id": Provider.YANDEX, "name": "Яндекс", "oauth": False},
        {"id": Provider.APPLE, "name": "Apple", "oauth": False},
        {"id": Provider.LINK, "name": "Ссылка на календарь", "oauth": False},
    ]


@router.get("/connections", response_model=list[ConnectionOut])
def connections(user: AppUser = Depends(current_user), db: Session = Depends(get_db)):
    return [_serialize(item) for item in list_connections(db, user.id)]


@router.get("/connections/{connection_id}", response_model=ConnectionOut)
def connection_detail(connection_id: uuid.UUID, user: AppUser = Depends(current_user), db: Session = Depends(get_db)):
    try:
        return _serialize(get_connection(db, connection_id, user.id))
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Подключение не найдено") from error


@router.get("/connections/google/start")
def google_start(user: AppUser = Depends(current_user)):
    try:
        url = google.authorization_url(oauth_state.put_state(Provider.GOOGLE, str(user.id)))
    except GoogleOAuthNotConfigured:
        return RedirectResponse(f"{settings.public_url}/connect?error=google_config")
    return RedirectResponse(url)


@router.get("/auth/google/callback")
def google_callback(code: str | None = None, state: str | None = None, error: str | None = None, db: Session = Depends(get_db)):
    return _oauth_callback(Provider.GOOGLE, code, state, error, db, google.exchange_code)


@router.post("/connections/apple", response_model=ConnectionOut)
def apple_connect(body: CalendarPasswordIn, user: AppUser = Depends(current_user), db: Session = Depends(get_db)):
    try:
        connection = create_password_connection(db, user.id, Provider.APPLE, body.email.strip(), body.app_password.strip())
    except Exception as error:
        raise HTTPException(status_code=401, detail="Не удалось войти в iCloud. Проверьте email и пароль приложения.") from error
    return _serialize(connection)


@router.post("/connections/yandex/password", response_model=ConnectionOut)
def yandex_password_connect(body: CalendarPasswordIn, user: AppUser = Depends(current_user), db: Session = Depends(get_db)):
    try:
        connection = create_password_connection(db, user.id, Provider.YANDEX, body.email.strip(), body.app_password.strip())
    except CalDavAuthError as error:
        raise HTTPException(status_code=401, detail="Яндекс отклонил логин или пароль приложения для Календаря.") from error
    except (CalDavError, httpx.HTTPError) as error:
        raise HTTPException(status_code=502, detail="Не удалось получить список календарей Яндекса.") from error
    return _serialize(connection)


@router.post("/connections/link", response_model=ConnectionOut)
def link_connect(body: LinkConnectIn, user: AppUser = Depends(current_user), db: Session = Depends(get_db)):
    try:
        connection = create_link_connection(db, user.id, body.url)
    except LinkError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    return _serialize(connection)


@router.patch("/connections/{connection_id}/collections", response_model=ConnectionOut)
def patch_collections(
    connection_id: uuid.UUID,
    body: SelectCollectionsIn,
    user: AppUser = Depends(current_user),
    db: Session = Depends(get_db),
):
    try:
        ids = [uuid.UUID(item) for item in body.selected_ids]
        connection = select_collections(db, connection_id, ids, user.id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Подключение не найдено") from error
    except ValueError as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    return _serialize(connection)


@router.delete("/connections/{connection_id}", status_code=204)
def remove_connection(connection_id: uuid.UUID, user: AppUser = Depends(current_user), db: Session = Depends(get_db)):
    try:
        delete_connection(db, connection_id, user.id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Подключение не найдено") from error


@router.post("/connections/{connection_id}/sync", response_model=SyncAccepted)
def enqueue_sync(
    connection_id: uuid.UUID,
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    tz: str = Query(default=DomainConstants.DISPLAY_TZ.key, max_length=64),
    user: AppUser = Depends(current_user),
    db: Session = Depends(get_db),
):
    try:
        get_connection(db, connection_id, user.id)
    except KeyError as error:
        raise HTTPException(status_code=404, detail="Подключение не найдено") from error
    try:
        zone = ZoneInfo(tz)
    except (KeyError, ValueError) as error:
        raise HTTPException(status_code=400, detail="Неизвестный часовой пояс") from error
    today = datetime.now(zone).date()
    start = date_from or today
    end = date_to or start + timedelta(days=DomainConstants.DEFAULT_RANGE_DAYS - 1)
    if end < start or end == date.max or (end - start).days >= DomainConstants.MAX_RANGE_DAYS:
        raise HTTPException(status_code=400, detail=f"Диапазон от 1 до {DomainConstants.MAX_RANGE_DAYS} дней")
    job = SyncJob(connection_id=connection_id, date_from=start, date_to=end, tz=zone.key)
    db.add(job)
    db.flush()
    accepted = SyncAccepted(job_id=str(job.id))
    db.commit()
    return accepted


@router.get("/connections/{connection_id}/sync/{job_id}", response_model=SyncJobOut)
def sync_status(
    connection_id: uuid.UUID,
    job_id: uuid.UUID,
    user: AppUser = Depends(current_user),
    db: Session = Depends(get_db),
):
    job = db.scalar(
        select(SyncJob)
        .join(CalendarConnection)
        .where(
            SyncJob.id == job_id,
            SyncJob.connection_id == connection_id,
            CalendarConnection.user_id == user.id,
        )
    )
    if job is None:
        raise HTTPException(status_code=404, detail="Задание не найдено")
    result = None
    if job.status == SyncStatus.SUCCEEDED:
        result = SyncResult(last_synced_at=job.finished_at, interval_count=job.interval_count)
    return SyncJobOut(
        job_id=str(job.id), status=job.status, attempts=job.attempts,
        process_count=job.process_count, result=result,
        error=job.error if job.status == SyncStatus.FAILED else None,
    )


def _oauth_callback(provider: str, code: str | None, state: str | None, error: str | None, db, exchange) -> RedirectResponse:
    frontend = f"{settings.public_url}/connect"
    if error == "invalid_scope":
        return RedirectResponse(f"{frontend}?error=invalid_scope")
    if error or not code or not state:
        return RedirectResponse(f"{frontend}?error=oauth")
    payload_state = oauth_state.pop_state(state)
    if payload_state is None or payload_state.get("provider") != provider:
        return RedirectResponse(f"{frontend}?error=state")
    try:
        token = exchange(code)
    except Exception:
        return RedirectResponse(f"{frontend}?error=token")
    secret = {
        "access_token": token["access_token"],
        "refresh_token": token.get("refresh_token"),
        "email": token.get("email"),
    }
    if token.get("expires_in"):
        secret["expires_at"] = (
            datetime.now(timezone.utc) + timedelta(seconds=int(token["expires_in"]))
        ).isoformat()
    connection = create_oauth_connection(db, uuid.UUID(payload_state["user_id"]), provider, secret, token.get("email"))
    return RedirectResponse(f"{frontend}?connection_id={connection.id}&step=select")
