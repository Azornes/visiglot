from __future__ import annotations

import threading
from dataclasses import dataclass, field
from typing import Any


@dataclass
class BackendJob:
    """Lifecycle state for one asynchronous model operation."""

    job_id: str
    operation: str
    status: str = "running"
    progress: float = 0.0
    progress_payload: dict[str, Any] | None = None
    result: dict[str, Any] | None = None
    error: str | None = None
    cancel_event: threading.Event = field(default_factory=threading.Event)
