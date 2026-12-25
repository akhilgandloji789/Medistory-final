"""In-memory pinned snapshot cache keyed by (patient_id, data_version)."""

from __future__ import annotations

from threading import Lock
from typing import Optional

_lock = Lock()
_pins: dict[tuple[str, str], dict] = {}


def pin_key(patient_id: str, data_version) -> tuple[str, str]:
    return (str(patient_id), str(data_version if data_version is not None else 1))


def get_pinned_snapshot(patient_id: str, data_version) -> Optional[dict]:
    with _lock:
        cached = _pins.get(pin_key(patient_id, data_version))
        return dict(cached) if cached else None


def pin_snapshot(patient_id: str, snapshot: dict) -> dict:
    version = snapshot.get("data_version") or (snapshot.get("patient") or {}).get("data_version") or 1
    payload = dict(snapshot)
    payload["data_version"] = version
    payload["patient_id"] = patient_id
    with _lock:
        # Drop older versions for this patient so only the current pin remains.
        for key in [item for item in _pins if item[0] == str(patient_id) and item[1] != str(version)]:
            _pins.pop(key, None)
        _pins[pin_key(patient_id, version)] = payload
    return payload


def invalidate_patient_snapshot(patient_id: str) -> None:
    with _lock:
        for key in [item for item in _pins if item[0] == str(patient_id)]:
            _pins.pop(key, None)


def clear_snapshot_pins() -> None:
    with _lock:
        _pins.clear()
