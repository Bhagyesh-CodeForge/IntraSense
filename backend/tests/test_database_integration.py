"""Integration checks requiring the local Docker PostgreSQL database."""

import asyncio

import pytest
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from app.db.session import engine


@pytest.mark.integration
def test_database_readiness_against_postgres() -> None:
    async def check() -> None:
        try:
            async with engine.connect() as connection:
                assert (await connection.execute(text("SELECT 1"))).scalar_one() == 1
        except SQLAlchemyError:
            pytest.fail(
                "PostgreSQL integration check could not connect or execute SELECT 1.",
                pytrace=False,
            )

    asyncio.run(check())
