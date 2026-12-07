"""Health endpoint for the API process."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_db

router = APIRouter()


@router.get("/health", summary="Check API availability")
def health_check() -> dict[str, str]:
    """Report that the API process is responding."""
    return {"status": "ok"}


@router.get("/health/database", summary="Check database availability")
async def database_health_check(
    session: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    """Check PostgreSQL availability without exposing connection details."""
    try:
        await session.execute(text("SELECT 1"))
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database unavailable") from None
    return {"status": "ok"}
