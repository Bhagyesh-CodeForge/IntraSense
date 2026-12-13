"""Location-based commuter issue report model."""

from datetime import datetime
from uuid import UUID, uuid4

from geoalchemy2 import Geometry
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    String,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Report(Base):
    __tablename__ = "reports"

    report_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4
    )
    trip_id: Mapped[UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("trips.trip_id", ondelete="SET NULL"),
        nullable=True,
    )
    report_type: Mapped[str] = mapped_column(String(32), nullable=False)
    lat: Mapped[float] = mapped_column(Float, nullable=False)
    lon: Mapped[float] = mapped_column(Float, nullable=False)
    location: Mapped[object] = mapped_column(
        Geometry(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=False,
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="open")

    trip: Mapped["Trip | None"] = relationship(back_populates="reports")

    __table_args__ = (
        CheckConstraint(
            "report_type IN ('overcrowding', 'unsafe_driving', 'overcharging')",
            name="ck_reports_type",
        ),
        CheckConstraint("lat >= -90 AND lat <= 90", name="ck_reports_lat"),
        CheckConstraint("lon >= -180 AND lon <= 180", name="ck_reports_lon"),
        CheckConstraint(
            "status IN ('open', 'reviewed', 'closed')",
            name="ck_reports_status",
        ),
        Index("ix_reports_location", "location", postgresql_using="gist"),
        Index("ix_reports_created_at", "created_at"),
    )
