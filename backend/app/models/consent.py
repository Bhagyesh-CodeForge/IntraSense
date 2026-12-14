"""Explicit anonymous contributor consent records."""

from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base


class ConsentRecord(Base):
    __tablename__ = "consent_records"

    consent_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True), primary_key=True, default=uuid4
    )
    anon_id: Mapped[str] = mapped_column(
        String(64),
        ForeignKey("devices.anon_id", ondelete="RESTRICT"),
        nullable=False,
    )
    consent_version: Mapped[str] = mapped_column(String(32), nullable=False)
    consented_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False
    )
    accepted: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    device: Mapped["Device"] = relationship()

    __table_args__ = (
        CheckConstraint("accepted = true", name="ck_consent_records_accepted"),
        Index("ix_consent_records_anon_id", "anon_id"),
        Index("ix_consent_records_consented_at", "consented_at"),
    )
