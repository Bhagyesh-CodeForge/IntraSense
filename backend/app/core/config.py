"""Environment-backed application settings."""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Settings loaded from environment variables or a local .env file."""

    app_name: str = "INTRASENSE API"
    environment: str = "development"
    api_prefix: str = "/api/v1"
    allowed_cors_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ]
    database_url: str
    ingestion_rate_limit_per_minute: int = 120
    lifecycle_rate_limit_per_minute: int = 30
    ingestion_max_batch_size: int = 500
    trip_trim_distance_m: float = 200.0
    consent_version: str = "1"
    celery_broker_url: str = "memory://"
    celery_result_backend: str = "cache+memory://"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


settings = Settings()
