from typing import Optional
from fastapi import Request

from app.core.auth import get_supabase_admin


def extract_client_ip(request: Optional[Request]) -> Optional[str]:
    if not request:
        return None
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else None


def write_audit_log(
    *,
    actor_id: Optional[str],
    action: str,
    resource_type: str,
    resource_id: Optional[str] = None,
    patient_id: Optional[str] = None,
    request: Optional[Request] = None,
    metadata: Optional[dict] = None,
) -> None:
    """Record an audit log row. Never store clinical values, passwords, or keys in metadata."""
    sb = get_supabase_admin()
    payload = {
        "actor_id": actor_id,
        "action": action,
        "patient_id": patient_id,
        "resource_type": resource_type,
        "resource_id": str(resource_id) if resource_id else None,
        "ip": extract_client_ip(request),
        "metadata": metadata or {},
    }
    sb.table("audit_logs").insert(payload).execute()
