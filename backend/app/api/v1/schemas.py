"""Pydantic request and response schemas for trip lifecycle APIs."""

from datetime import datetime, timezone
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


VEHICLE_TYPES = {"shared_auto", "e_rickshaw", "minibus", "shuttle"}


def utc_datetime(value: datetime) -> datetime:
    if value.tzinfo is None:
        raise ValueError("Timestamp must include timezone information")
    return value.astimezone(timezone.utc)


class StartTripRequest(BaseModel):
    vehicle_type: str
    consent: bool
    started_at: datetime | None = None

    @field_validator("vehicle_type")
    @classmethod
    def validate_vehicle_type(cls, value: str) -> str:
        if value not in VEHICLE_TYPES:
            raise ValueError("Unsupported vehicle type")
        return value

    @field_validator("consent")
    @classmethod
    def validate_consent(cls, value: bool) -> bool:
        if not value:
            raise ValueError("Consent must be explicitly accepted")
        return value

    @field_validator("started_at")
    @classmethod
    def validate_started_at(cls, value: datetime | None) -> datetime | None:
        return utc_datetime(value) if value is not None else None


class PingRequest(BaseModel):
    ping_id: UUID
    timestamp: datetime
    lat: float = Field(ge=-90, le=90)
    lon: float = Field(ge=-180, le=180)
    speed_kmh: float = Field(ge=0, le=100)
    heading: float | None = Field(default=None, ge=0, le=360)
    accuracy_m: float | None = Field(default=None, ge=0, le=100)
    passenger_load: str | None = None
    event_type: str | None = None

    @field_validator("timestamp")
    @classmethod
    def validate_timestamp(cls, value: datetime) -> datetime:
        return utc_datetime(value)

    @field_validator("passenger_load")
    @classmethod
    def validate_passenger_load(cls, value: str | None) -> str | None:
        if value is not None and value not in {"empty", "half", "full"}:
            raise ValueError("Unsupported passenger_load")
        return value

    @field_validator("event_type")
    @classmethod
    def validate_event_type(cls, value: str | None) -> str | None:
        if value is not None and value not in {"pickup", "dropoff"}:
            raise ValueError("Unsupported event_type")
        return value


class IngestPingsRequest(BaseModel):
    trip_id: UUID
    pings: list[PingRequest] = Field(min_length=1)


class EndTripRequest(BaseModel):
    trip_id: UUID
    ended_at: datetime

    @field_validator("ended_at")
    @classmethod
    def validate_ended_at(cls, value: datetime) -> datetime:
        return utc_datetime(value)
