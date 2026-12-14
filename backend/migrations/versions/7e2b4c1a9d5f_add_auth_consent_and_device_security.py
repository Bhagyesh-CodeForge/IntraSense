"""Add anonymous authentication and consent records.

Revision ID: 7e2b4c1a9d5f
Revises: 1fc6a2d7b8e4
Create Date: 2026-12-14
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "7e2b4c1a9d5f"
down_revision: Union[str, None] = "1fc6a2d7b8e4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "devices",
        sa.Column("token_hash", sa.String(length=64), nullable=True),
    )
    op.add_column(
        "devices",
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_unique_constraint(
        "uq_devices_token_hash", "devices", ["token_hash"]
    )

    op.create_table(
        "consent_records",
        sa.Column("consent_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("anon_id", sa.String(length=64), nullable=False),
        sa.Column("consent_version", sa.String(length=32), nullable=False),
        sa.Column("consented_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted", sa.Boolean(), nullable=False),
        sa.CheckConstraint(
            "accepted = true",
            name="ck_consent_records_accepted",
        ),
        sa.ForeignKeyConstraint(
            ["anon_id"], ["devices.anon_id"], ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("consent_id"),
    )
    op.create_index(
        "ix_consent_records_anon_id",
        "consent_records",
        ["anon_id"],
        unique=False,
    )
    op.create_index(
        "ix_consent_records_consented_at",
        "consent_records",
        ["consented_at"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index(
        "ix_consent_records_consented_at",
        table_name="consent_records",
    )
    op.drop_index(
        "ix_consent_records_anon_id",
        table_name="consent_records",
    )
    op.drop_table("consent_records")
    op.drop_constraint("uq_devices_token_hash", "devices", type_="unique")
    op.drop_column("devices", "revoked_at")
    op.drop_column("devices", "token_hash")
