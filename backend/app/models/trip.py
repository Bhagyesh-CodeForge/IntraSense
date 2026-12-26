"""Trip model."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Trip(Base):
    __tablename__ = "trips"

    trip_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4
    )
    anon_id: Mapped[str] = mapped_column(
        String(64), ForeignKey("devices.anon_id", ondelete="RESTRICT"), nullable=False
    )
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    ended_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")
    processing_status: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="not_required",
        server_default="not_required",
    )
    provenance: Mapped[str] = mapped_column(
        String(16), nullable=False, default="real"
    )

    device: Mapped["Device"] = relationship(back_populates="trips")
    pings: Mapped[list["Ping"]] = relationship(
        back_populates="trip", cascade="all, delete-orphan"
    )
    reports: Mapped[list["Report"]] = relationship(back_populates="trip")
    ml_output: Mapped["MLTripOutput | None"] = relationship(
        back_populates="trip",
        uselist=False,
        cascade="all, delete-orphan",
    )

    __table_args__ = (
        CheckConstraint(
            "status IN ('active', 'completed', 'cancelled')",
            name="ck_trips_status",
        ),
        CheckConstraint(
            "processing_status IN "
            "('not_required', 'pending', 'enqueueing', 'queued', 'completed')",
            name="ck_trips_processing_status",
        ),
        CheckConstraint(
            "provenance IN ('real', 'synthetic')",
            name="ck_trips_provenance",
        ),
        CheckConstraint(
            "ended_at IS NULL OR ended_at >= started_at",
            name="ck_trips_time_range",
        ),
        Index("ix_trips_anon_id", "anon_id"),
        Index("ix_trips_status", "status"),
    )
