from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import datetime

# HTTPX logs full request URLs at INFO, including private calendar URLs.
logging.getLogger("httpx").setLevel(logging.WARNING)


@dataclass(frozen=True)
class DiscoveredCalendar:
    external_id: str
    display_name: str
    selected_by_default: bool = True


@dataclass(frozen=True)
class BusyOccurrence:
    uid: str
    start: datetime
    end: datetime
