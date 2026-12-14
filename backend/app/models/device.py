"""Anonymous device model."""

from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class Device(Base):
    __tablename__ = "devices"

    anon_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    vehicle_type: Mapped[str] = mapped_column(String(32), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    token_hash: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    trips: Mapped[list["Trip"]] = relationship(back_populates="device")

    __table_args__ = (
        CheckConstraint(
            "vehicle_type IN ('shared_auto', 'e_rickshaw', 'minibus', 'shuttle')",
            name="ck_devices_vehicle_type",
        ),
        CheckConstraint("expires_at > created_at", name="ck_devices_expiry"),
    )
