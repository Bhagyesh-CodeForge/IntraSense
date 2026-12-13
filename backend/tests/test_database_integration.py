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
        finally:
            await engine.dispose()

    asyncio.run(check())


@pytest.mark.integration
def test_initial_schema_extensions_and_hypertable() -> None:
    async def check() -> None:
        try:
            async with engine.connect() as connection:
                postgis = await connection.execute(
                    text(
                        "SELECT EXISTS "
                        "(SELECT 1 FROM pg_available_extensions "
                        "WHERE name = 'postgis' AND default_version IS NOT NULL)"
                    )
                )
                assert postgis.scalar_one()

                timescaledb = await connection.execute(
                    text(
                        "SELECT EXISTS "
                        "(SELECT 1 FROM pg_available_extensions "
                        "WHERE name = 'timescaledb' AND default_version IS NOT NULL)"
                    )
                )
                assert timescaledb.scalar_one()

                spatial_column = await connection.execute(
                    text(
                        "SELECT type, srid "
                        "FROM geometry_columns "
                        "WHERE f_table_schema = 'public' "
                        "AND f_table_name = 'pings' "
                        "AND f_geometry_column = 'location'"
                    )
                )
                spatial_row = spatial_column.first()
                assert spatial_row is not None
                assert spatial_row.type == "POINT"
                assert spatial_row.srid == 4326

                hypertable = await connection.execute(
                    text(
                        "SELECT EXISTS "
                        "(SELECT 1 FROM timescaledb_information.hypertables "
                        "WHERE hypertable_schema = 'public' "
                        "AND hypertable_name = 'pings')"
                    )
                )
                assert hypertable.scalar_one()
        finally:
            await engine.dispose()

    asyncio.run(check())
