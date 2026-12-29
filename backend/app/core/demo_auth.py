"""Shared demo-key protection for aggregate read APIs."""

from typing import Annotated

from fastapi import Header, HTTPException

from app.core.config import settings


async def require_demo_key(
    x_intrasense_demo_key: Annotated[
        str | None,
        Header(alias="X-InTraSense-Demo-Key"),
    ] = None,
) -> None:
    if not settings.demo_api_key:
        raise HTTPException(status_code=503, detail="Demo API key is not configured")
    if not x_intrasense_demo_key or x_intrasense_demo_key != settings.demo_api_key:
        raise HTTPException(status_code=401, detail="Invalid demo API key")
