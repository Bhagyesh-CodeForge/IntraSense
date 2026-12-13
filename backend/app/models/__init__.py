"""Application SQLAlchemy models and metadata registration."""

from app.models.base import Base
from app.models.device import Device
from app.models.ping import Ping
from app.models.report import Report
from app.models.trip import Trip

__all__ = ["Base", "Device", "Ping", "Report", "Trip"]
