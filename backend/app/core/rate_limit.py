"""Small in-memory sliding-window rate limiter for the prototype."""

import time
from collections import defaultdict, deque
from threading import Lock

from fastapi import HTTPException, Request

from app.core.config import settings


windows: dict[str, deque[float]] = defaultdict(deque)
lock = Lock()


def check_rate_limit(request: Request, action: str) -> None:
    limit = (
        settings.ingestion_rate_limit_per_minute
        if action == "ingest"
        else settings.lifecycle_rate_limit_per_minute
    )
    forwarded = request.headers.get("x-forwarded-for")
    source = (
        forwarded.split(",", 1)[0].strip()
        if forwarded
        else (request.client.host if request.client else "unknown")
    )
    key = f"{action}:{source}"
    now = time.monotonic()

    with lock:
        events = windows[key]
        cutoff = now - 60
        while events and events[0] <= cutoff:
            events.popleft()
        if len(events) >= limit:
            raise HTTPException(status_code=429, detail="Rate limit exceeded")
        events.append(now)
