"""Singleton persisted network aggregate results."""

from datetime import datetime, timezone
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, Integer
from sqlalchemy.dialects.postgresql import JSONB, UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base


class NetworkAggregate(Base):
    __tablename__ = "network_aggregates"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    run_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False, default=uuid4)
    completed_trip_count: Mapped[int] = mapped_column(Integer, nullable=False)
    routes: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    stops: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    trip_route_assignments: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    demand_hourly: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    congestion_segments: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    gap_analysis: Mapped[list[dict]] = mapped_column(JSONB, nullable=False)
    insights: Mapped[list[str]] = mapped_column(JSONB, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        default=lambda: datetime.now(timezone.utc),
    )

    __table_args__ = (
        CheckConstraint("id = 1", name="ck_network_aggregates_singleton"),
        CheckConstraint(
            "completed_trip_count >= 0",
            name="ck_network_aggregates_completed_trip_count",
        ),
    )
