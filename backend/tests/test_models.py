"""Unit tests for application SQLAlchemy metadata and migration discovery."""

from alembic.config import Config
from alembic.script import ScriptDirectory
from geoalchemy2.types import Geometry
from app.models import Base, ConsentRecord, Device, NetworkAggregate, Ping, Report, Trip


def test_application_metadata_contains_foundation_tables() -> None:
    assert set(Base.metadata.tables) == {
        "devices",
        "trips",
        "pings",
        "reports",
        "consent_records",
        "ml_trip_outputs",
        "network_aggregates",
    }


def test_ping_is_timescale_compatible_and_spatial() -> None:
    table = Ping.__table__
    assert {column.name for column in table.primary_key.columns} == {
        "ping_id",
        "timestamp",
    }

    timestamp = table.c.timestamp
    assert timestamp.type.timezone is True

    location = table.c.location.type
    assert isinstance(location, Geometry)
    assert location.srid == 4326
    assert location.geometry_type == "POINT"

    index_names = {index.name for index in table.indexes}
    assert "ix_pings_location" in index_names
    assert "ix_pings_trip_timestamp" in index_names
    assert "ix_pings_timestamp" in index_names


def test_trip_device_report_relationship_definitions() -> None:
    assert "processing_status" in Trip.__table__.c
    assert Trip.device.property.mapper.class_ is Device
    assert Trip.pings.property.mapper.class_ is Ping
    assert Trip.reports.property.mapper.class_ is Report
    assert Report.trip.property.mapper.class_ is Trip


def test_database_constraints_cover_vehicle_and_provenance_values() -> None:
    device_names = {constraint.name for constraint in Device.__table__.constraints}
    trip_names = {constraint.name for constraint in Trip.__table__.constraints}
    ping_names = {constraint.name for constraint in Ping.__table__.constraints}
    report_names = {constraint.name for constraint in Report.__table__.constraints}

    assert "ck_devices_vehicle_type" in device_names
    assert {
        "ck_trips_status",
        "ck_trips_processing_status",
        "ck_trips_provenance",
        "ck_trips_time_range",
    } <= trip_names
    assert "ck_pings_lat" in ping_names
    assert "ck_pings_lon" in ping_names
    assert "ck_pings_event_type" in ping_names
    assert "ck_reports_type" in report_names


def test_alembic_initial_revision_is_discoverable() -> None:
    script = ScriptDirectory.from_config(Config("alembic.ini"))
    heads = script.get_heads()

    assert heads == ["e2f4a8c1b9d7"]


def test_network_aggregate_is_singleton() -> None:
    assert NetworkAggregate.__table__.c.id.primary_key
    assert "ck_network_aggregates_singleton" in {
        constraint.name for constraint in NetworkAggregate.__table__.constraints
    }
