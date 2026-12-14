"""Bearer-token authentication for anonymous contributors."""

import hashlib
from datetime import datetime, timezone
from typing import Annotated

from fastapi import Depends, Header, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db
from app.models.device import Device


def hash_bearer_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


async def get_authenticated_device(
    authorization: Annotated[str | None, Header()] = None,
    session: AsyncSession = Depends(get_db),
) -> Device:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Bearer authentication required")

    token = authorization.removeprefix("Bearer ").strip()
    if not token:
        raise HTTPException(status_code=401, detail="Invalid bearer token")

    result = await session.execute(
        select(Device).where(Device.token_hash == hash_bearer_token(token))
    )
    device = result.scalar_one_or_none()
    if device is None:
        raise HTTPException(status_code=401, detail="Invalid bearer token")
    if device.revoked_at is not None:
        raise HTTPException(status_code=401, detail="Bearer token has been revoked")

    now = datetime.now(timezone.utc)
    expires_at = device.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=__import__("datetime").timezone.utc)
    if expires_at <= now:
        raise HTTPException(status_code=401, detail="Anonymous identity has expired")
    return device
