from datetime import datetime, timezone

import httpx
import pytest

from app.adapters import google


@pytest.mark.parametrize("reason,unavailable", [("notFound", True), ("internalError", False)])
def test_nested_freebusy_error_is_not_an_empty_calendar(monkeypatch, reason, unavailable):
    monkeypatch.setattr(google.httpx, "post", lambda *args, **kwargs: httpx.Response(
        200, json={"calendars": {"calendar": {"busy": [], "errors": [{"reason": reason}]}}},
        request=httpx.Request("POST", "https://example.test"),
    ))
    now = datetime.now(timezone.utc)
    with pytest.raises(google.GoogleCalendarError) as failure:
        google.fetch_busy({"access_token": "fixture"}, "calendar", now, now)
    assert failure.value.unavailable is unavailable
