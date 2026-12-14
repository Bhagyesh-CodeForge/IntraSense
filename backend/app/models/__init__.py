"""Application SQLAlchemy models and metadata registration."""

from app.models.base import Base
from app.models.device import Device
from app.models.ping import Ping
from app.models.report import Report
from app.models.trip import Trip
from app.models.consent import ConsentRecord

__all__ = ["Base", "ConsentRecord", "Device", "Ping", "Report", "Trip"]
