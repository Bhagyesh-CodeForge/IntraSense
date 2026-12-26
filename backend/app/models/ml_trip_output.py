"""Persisted per-trip ML outputs."""

from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import DateTime, ForeignKey
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class MLTripOutput(Base):
    __tablename__ = "ml_trip_outputs"

    trip_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("trips.trip_id", ondelete="CASCADE"),
        primary_key=True,
    )
    path: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    stop_events: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    harsh_events: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    spatiotemporal_cells: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    processed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    trip: Mapped["Trip"] = relationship(back_populates="ml_output")

