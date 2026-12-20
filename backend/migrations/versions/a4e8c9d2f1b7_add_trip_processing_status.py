"""Add durable completed-trip processing state.

Revision ID: a4e8c9d2f1b7
Revises: 7e2b4c1a9d5f
Create Date: 2026-12-20
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "a4e8c9d2f1b7"
down_revision: Union[str, None] = "7e2b4c1a9d5f"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "trips",
        sa.Column(
            "processing_status",
            sa.String(length=16),
            nullable=False,
            server_default="not_required",
        ),
    )
    op.execute(
        """
        UPDATE trips
        SET processing_status = 'pending'
        WHERE status = 'completed'
        """
    )
    op.create_check_constraint(
        "ck_trips_processing_status",
        "trips",
        "processing_status IN "
        "('not_required', 'pending', 'enqueueing', 'queued', 'completed')",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_trips_processing_status",
        "trips",
        type_="check",
    )
    op.drop_column("trips", "processing_status")
