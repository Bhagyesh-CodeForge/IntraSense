"""Focused tests for environment-specific database configuration."""

import ssl

from sqlalchemy.engine import make_url

from app.core.config import Settings
from app.core.database import (
    build_database_connection,
    normalize_asyncpg_url,
)


def test_neon_urls_work_without_database_url() -> None:
    settings = Settings(
        neon_pooled_database_url=(
            "postgresql://neon:password@ep-test-pooler.neon.tech/neondb"
        ),
        neon_direct_database_url=(
            "postgresql://neon:password@ep-test.neon.tech/neondb"
        ),
        _env_file=None,
    )

    assert (
        settings.application_database_url
        == settings.neon_pooled_database_url
    )

    assert (
        settings.migration_database_url
        == settings.neon_direct_database_url
    )


def test_local_database_url_is_application_fallback() -> None:
    settings = Settings(
        database_url="postgresql+asyncpg://local:password@127.0.0.1/local",
        _env_file=None,
    )

    assert settings.application_database_url == settings.database_url


def test_neon_direct_url_takes_precedence_for_alembic() -> None:
    settings = Settings(
        database_url="postgresql+asyncpg://local:password@127.0.0.1/local",
        neon_direct_database_url="postgresql://neon:password@ep-test.neon.tech/neondb",
        _env_file=None,
    )

    assert settings.migration_database_url == settings.neon_direct_database_url


def test_local_database_url_is_alembic_fallback() -> None:
    settings = Settings(
        database_url="postgresql+asyncpg://local:password@127.0.0.1/local",
        _env_file=None,
    )

    assert settings.migration_database_url == settings.database_url


def test_neon_url_normalization_removes_only_unsupported_parameters() -> None:
    url = normalize_asyncpg_url(
        "postgresql://neon:password@ep-test.neon.tech/neondb"
        "?sslmode=verify-full&channel_binding=require&application_name=intrasense"
    )

    assert url.drivername == "postgresql+asyncpg"
    assert url.query == {"application_name": "intrasense"}
    assert url.render_as_string(hide_password=True).startswith(
        "postgresql+asyncpg://neon:***@ep-test.neon.tech/neondb"
    )
    assert "password" not in repr(url)


def test_neon_connection_uses_verified_ssl_context() -> None:
    url, connect_args = build_database_connection(
        "postgresql://neon:password@ep-test.neon.tech/neondb"
        "?sslmode=verify-full&channel_binding=require"
    )

    ssl_context = connect_args["ssl"]
    assert isinstance(ssl_context, ssl.SSLContext)
    assert ssl_context.check_hostname is True
    assert ssl_context.verify_mode == ssl.CERT_REQUIRED
    assert url.query == {}


def test_local_connection_does_not_require_neon_ssl() -> None:
    url, connect_args = build_database_connection(
        "postgresql+asyncpg://local:password@127.0.0.1/local"
    )

    assert make_url(url).host == "127.0.0.1"
    assert connect_args == {}

def test_application_url_rejects_missing_database_url() -> None:
    settings = Settings(_env_file=None)

    try:
        settings.application_database_url
        assert False, "Expected ValueError for missing application database URL"
    except ValueError as exc:
        assert "NEON_POOLED_DATABASE_URL" in str(exc)


def test_migration_url_rejects_missing_database_url() -> None:
    settings = Settings(_env_file=None)

    try:
        settings.migration_database_url
        assert False, "Expected ValueError for missing migration database URL"
    except ValueError as exc:
        assert "NEON_DIRECT_DATABASE_URL" in str(exc)


def test_empty_database_urls_are_rejected() -> None:
    settings = Settings(
        database_url="   ",
        neon_pooled_database_url="",
        neon_direct_database_url="",
        _env_file=None,
    )

    try:
        settings.application_database_url
        assert False, "Expected ValueError for empty application database URL"
    except ValueError:
        pass

    try:
        settings.migration_database_url
        assert False, "Expected ValueError for empty migration database URL"
    except ValueError:
        pass