"""Add persisted stops and gap analysis.

Revision ID: e2f4a8c1b9d7
Revises: d7e9f2a4c6b8
Create Date: 2026-12-30
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision: str = "e2f4a8c1b9d7"
down_revision: Union[str, None] = "d7e9f2a4c6b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "network_aggregates",
        sa.Column(
            "stops",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
    )
    op.add_column(
        "network_aggregates",
        sa.Column(
            "gap_analysis",
            postgresql.JSONB(astext_type=sa.Text()),
            server_default=sa.text("'[]'::jsonb"),
            nullable=False,
        ),
    )


def downgrade() -> None:
    op.drop_column("network_aggregates", "gap_analysis")
    op.drop_column("network_aggregates", "stops")
