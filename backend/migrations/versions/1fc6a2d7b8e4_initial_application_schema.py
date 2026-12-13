"""Initial application schema.

Revision ID: 1fc6a2d7b8e4
Revises:
Create Date: 2026-12-13
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from geoalchemy2 import Geometry
from sqlalchemy.dialects import postgresql


revision: str = "1fc6a2d7b8e4"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute(
        """
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_available_extensions WHERE name = 'postgis'
            ) THEN
                RAISE EXCEPTION 'Required PostgreSQL extension postgis is not available';
            END IF;
            IF NOT EXISTS (
                SELECT 1 FROM pg_available_extensions WHERE name = 'timescaledb'
            ) THEN
                RAISE EXCEPTION 'Required PostgreSQL extension timescaledb is not available';
            END IF;
        END $$;
        """
    )
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis")
    op.execute("CREATE EXTENSION IF NOT EXISTS timescaledb")

    op.create_table(
        "devices",
        sa.Column("anon_id", sa.String(length=64), nullable=False),
        sa.Column("vehicle_type", sa.String(length=32), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "vehicle_type IN ('shared_auto', 'e_rickshaw', 'minibus', 'shuttle')",
            name="ck_devices_vehicle_type",
        ),
        sa.CheckConstraint("expires_at > created_at", name="ck_devices_expiry"),
        sa.PrimaryKeyConstraint("anon_id"),
    )

    op.create_table(
        "trips",
        sa.Column(
            "trip_id",
            postgresql.UUID(as_uuid=True),
            nullable=False,
        ),
        sa.Column("anon_id", sa.String(length=64), nullable=False),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("provenance", sa.String(length=16), nullable=False),
        sa.CheckConstraint(
            "status IN ('active', 'completed', 'cancelled')",
            name="ck_trips_status",
        ),
        sa.CheckConstraint(
            "provenance IN ('real', 'synthetic')",
            name="ck_trips_provenance",
        ),
        sa.CheckConstraint(
            "ended_at IS NULL OR ended_at >= started_at",
            name="ck_trips_time_range",
        ),
        sa.ForeignKeyConstraint(
            ["anon_id"], ["devices.anon_id"], ondelete="RESTRICT"
        ),
        sa.PrimaryKeyConstraint("trip_id"),
    )
    op.create_index("ix_trips_anon_id", "trips", ["anon_id"], unique=False)
    op.create_index("ix_trips_status", "trips", ["status"], unique=False)

    op.create_table(
        "pings",
        sa.Column("ping_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("anon_id", sa.String(length=64), nullable=False),
        sa.Column("timestamp", sa.DateTime(timezone=True), nullable=False),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lon", sa.Float(), nullable=False),
        sa.Column("speed_kmh", sa.Float(), nullable=False),
        sa.Column("heading", sa.Float(), nullable=True),
        sa.Column("accuracy_m", sa.Float(), nullable=True),
        sa.Column("passenger_load", sa.String(length=16), nullable=True),
        sa.Column("road_segment_id", sa.String(length=128), nullable=True),
        sa.Column("free_flow_speed_kmh", sa.Float(), nullable=True),
        sa.Column("event_type", sa.String(length=16), nullable=True),
        sa.Column(
            "location",
            Geometry(
                geometry_type="POINT",
                srid=4326,
                spatial_index=False,
                from_text="ST_GeomFromEWKT",
                name="geometry",
            ),
            nullable=False,
        ),
        sa.CheckConstraint("lat >= -90 AND lat <= 90", name="ck_pings_lat"),
        sa.CheckConstraint("lon >= -180 AND lon <= 180", name="ck_pings_lon"),
        sa.CheckConstraint("speed_kmh >= 0", name="ck_pings_speed"),
        sa.CheckConstraint(
            "heading IS NULL OR (heading >= 0 AND heading <= 360)",
            name="ck_pings_heading",
        ),
        sa.CheckConstraint(
            "accuracy_m IS NULL OR accuracy_m >= 0",
            name="ck_pings_accuracy",
        ),
        sa.CheckConstraint(
            "passenger_load IS NULL OR passenger_load IN ('empty', 'half', 'full')",
            name="ck_pings_passenger_load",
        ),
        sa.CheckConstraint(
            "event_type IS NULL OR event_type IN ('pickup', 'dropoff')",
            name="ck_pings_event_type",
        ),
        sa.CheckConstraint(
            "free_flow_speed_kmh IS NULL OR free_flow_speed_kmh >= 0",
            name="ck_pings_free_flow_speed",
        ),
        sa.ForeignKeyConstraint(
            ["anon_id"], ["devices.anon_id"], ondelete="RESTRICT"
        ),
        sa.ForeignKeyConstraint(
            ["trip_id"], ["trips.trip_id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("ping_id", "timestamp", name="pk_pings"),
    )
    op.create_index("ix_pings_timestamp", "pings", ["timestamp"], unique=False)
    op.create_index(
        "ix_pings_trip_timestamp", "pings", ["trip_id", "timestamp"], unique=False
    )
    op.create_index(
        "ix_pings_anon_timestamp", "pings", ["anon_id", "timestamp"], unique=False
    )
    op.create_index(
        "ix_pings_location",
        "pings",
        ["location"],
        unique=False,
        postgresql_using="gist",
    )
    op.execute(
        """
        SELECT create_hypertable(
            'pings',
            'timestamp',
            if_not_exists => TRUE,
            migrate_data => TRUE
        );
        """
    )

    op.create_table(
        "reports",
        sa.Column("report_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("trip_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("report_type", sa.String(length=32), nullable=False),
        sa.Column("lat", sa.Float(), nullable=False),
        sa.Column("lon", sa.Float(), nullable=False),
        sa.Column(
            "location",
            Geometry(
                geometry_type="POINT",
                srid=4326,
                spatial_index=False,
                from_text="ST_GeomFromEWKT",
                name="geometry",
            ),
            nullable=False,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.CheckConstraint(
            "report_type IN ('overcrowding', 'unsafe_driving', 'overcharging')",
            name="ck_reports_type",
        ),
        sa.CheckConstraint("lat >= -90 AND lat <= 90", name="ck_reports_lat"),
        sa.CheckConstraint("lon >= -180 AND lon <= 180", name="ck_reports_lon"),
        sa.CheckConstraint(
            "status IN ('open', 'reviewed', 'closed')",
            name="ck_reports_status",
        ),
        sa.ForeignKeyConstraint(
            ["trip_id"], ["trips.trip_id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("report_id"),
    )
    op.create_index("ix_reports_location", "reports", ["location"], unique=False,
                    postgresql_using="gist")
    op.create_index("ix_reports_created_at", "reports", ["created_at"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_reports_created_at", table_name="reports")
    op.drop_index("ix_reports_location", table_name="reports", postgresql_using="gist")
    op.drop_table("reports")

    op.drop_index("ix_pings_location", table_name="pings", postgresql_using="gist")
    op.drop_index("ix_pings_anon_timestamp", table_name="pings")
    op.drop_index("ix_pings_trip_timestamp", table_name="pings")
    op.drop_index("ix_pings_timestamp", table_name="pings")
    op.drop_table("pings")

    op.drop_index("ix_trips_status", table_name="trips")
    op.drop_index("ix_trips_anon_id", table_name="trips")
    op.drop_table("trips")
    op.drop_table("devices")
