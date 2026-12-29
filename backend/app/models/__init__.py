"""Application SQLAlchemy models and metadata registration."""

from app.models.base import Base
from app.models.device import Device
from app.models.ping import Ping
from app.models.report import Report
from app.models.trip import Trip
from app.models.consent import ConsentRecord
from app.models.ml_trip_output import MLTripOutput
from app.models.network_aggregate import NetworkAggregate

__all__ = [
    "Base",
    "ConsentRecord",
    "Device",
    "MLTripOutput",
    "NetworkAggregate",
    "Ping",
    "Report",
    "Trip",
]
