"""GPS ping time-series model."""

from datetime import datetime
from uuid import UUID, uuid4

from geoalchemy2 import Geometry
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    PrimaryKeyConstraint,
    String,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Ping(Base):
    __tablename__ = "pings"

    ping_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), nullable=False, default=uuid4
    )
    trip_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("trips.trip_id", ondelete="CASCADE"),
        nullable=False,
    )
    anon_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("devices.anon_id", ondelete="RESTRICT"),
        nullable=False,
    )
    timestamp: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)
    speed_kmh: Mapped[float] = mapped_column(Float, nullable=False)
    heading: Mapped[float | None] = mapped_column(Float, nullable=True)
    accuracy_m: Mapped[float | None] = mapped_column(Float, nullable=True)
    passenger_load: Mapped[str | None] = mapped_column(String(16), nullable=True)
    road_segment_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    free_flow_speed_kmh: Mapped[float | None] = mapped_column(Float, nullable=True)
    event_type: Mapped[str | None] = mapped_column(String(16), nullable=True)
    location: Mapped[object] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=False,
    )

    trip: Mapped["Trip"] = relationship(back_populates="pings")

    __table_args__ = (
        PrimaryKeyConstraint("ping_id", "timestamp", name="pk_pings"),
        CheckConstraint("lat >= -90 AND lat <= 90", name="ck_pings_lat"),
        CheckConstraint("lon >= -180 AND lon <= 180", name="ck_pings_lon"),
        CheckConstraint("speed_kmh >= 0", name="ck_pings_speed"),
        CheckConstraint(
            "heading IS NULL OR (heading >= 0 AND heading <= 360)",
            name="ck_pings_heading",
        ),
        CheckConstraint(
            "accuracy_m IS NULL OR accuracy_m >= 0",
            name="ck_pings_accuracy",
        ),
        CheckConstraint(
            "passenger_load IS NULL OR passenger_load IN ('empty', 'half', 'full')",
            name="ck_pings_passenger_load",
        ),
        CheckConstraint(
            "event_type IS NULL OR event_type IN ('pickup', 'dropoff')",
            name="ck_pings_event_type",
        ),
        CheckConstraint(
            "free_flow_speed_kmh IS NULL OR free_flow_speed_kmh >= 0",
            name="ck_pings_free_flow_speed",
        ),
        Index("ix_pings_timestamp", "timestamp"),
        Index("ix_pings_trip_timestamp", "trip_id", "timestamp"),
        Index("ix_pings_anon_timestamp", "anon_id", "timestamp"),
        Index("ix_pings_location", "location", postgresql_using="gist"),
    )
