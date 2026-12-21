"""Asynchronous SQLAlchemy engine and reusable request session dependency."""

from collections.abc import AsyncIterator

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import settings
from app.core.database import build_database_connection

database_url, connect_args = build_database_connection(
    settings.application_database_url
)
engine = create_async_engine(
    database_url,
    echo=False,
    hide_parameters=True,
    pool_pre_ping=True,
    pool_size=5,
    max_overflow=10,
    connect_args=connect_args,
)
SessionFactory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


async def get_db() -> AsyncIterator[AsyncSession]:
    async with SessionFactory() as session:
        try:
            yield session
        except Exception as request_error:
            try:
                await session.rollback()
            except Exception as rollback_error:
                raise request_error from rollback_error
            raise
