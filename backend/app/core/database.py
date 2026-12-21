"""Database URL selection and asyncpg connection configuration."""

import ssl

import certifi
from sqlalchemy.engine import URL, make_url


def is_neon_url(database_url: str) -> bool:
    host = make_url(database_url).host
    return bool(host and host.lower().rstrip(".").endswith(".neon.tech"))


def normalize_asyncpg_url(database_url: str) -> URL:
    url = make_url(database_url)
    query = dict(url.query)
    if is_neon_url(database_url):
        query.pop("channel_binding", None)
        query.pop("sslmode", None)
    return url.set(drivername="postgresql+asyncpg", query=query)


def build_database_connection(database_url: str) -> tuple[URL, dict]:
    url = normalize_asyncpg_url(database_url)
    if not is_neon_url(database_url):
        return url, {}

    ssl_context = ssl.create_default_context(cafile=certifi.where())
    ssl_context.check_hostname = True
    ssl_context.verify_mode = ssl.CERT_REQUIRED
    return url, {"ssl": ssl_context}
