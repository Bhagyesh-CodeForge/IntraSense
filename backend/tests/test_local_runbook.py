"""Syntax check for the local PowerShell runbook."""

from pathlib import Path


def test_local_runbook_contains_local_only_and_solo_pool() -> None:
    script = (
        Path(__file__).resolve().parents[2] / "run-local-demo.ps1"
    ).read_text(encoding="utf-8")

    assert "NEON_DIRECT_DATABASE_URL" in script
    assert "NEON_POOLED_DATABASE_URL" in script
    assert "alembic upgrade head" in script
    assert "celery -A app.core.tasks.celery_app worker" in script
    assert "--pool=solo" in script
    assert "docker compose -p intrasense-db up -d db redis" in script
    assert "$env:DEMO_API_KEY='local-demo-key'" in script
    assert "$env:VITE_DEMO_API_KEY='local-demo-key'" in script
