from typing import Optional

from fastapi import APIRouter, Depends, Query

from app.core.access import require_patient_access
from app.core.auth import AuthenticatedUser, get_supabase_admin

router = APIRouter(tags=["timeline"])


@router.get("/patients/{patient_id}/timeline")
def get_patient_timeline(
    category: Optional[str] = Query(default=None),
    year: Optional[int] = Query(default=None),
    date_from: Optional[str] = Query(default=None),
    date_to: Optional[str] = Query(default=None),
    include_rejected: bool = Query(default=False),
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    """Query the medical_timeline database view with filters and separate undated items."""
    _user, patient = ctx
    sb = get_supabase_admin()

    query = (
        sb.table("medical_timeline")
        .select("*")
        .eq("patient_id", patient["id"])
        .order("event_date", desc=True)
    )
    if category and category != "all":
        query = query.eq("category", category)
    if not include_rejected:
        query = query.neq("verification_status", "rejected")
    if year:
        query = query.gte("event_date", f"{year}-01-01").lte("event_date", f"{year}-12-31")
    if date_from:
        query = query.gte("event_date", date_from)
    if date_to:
        query = query.lte("event_date", date_to)

    rows = query.execute().data or []
    dated = [r for r in rows if r.get("event_date") is not None]
    undated = [r for r in rows if r.get("event_date") is None]
    return {"dated": dated, "date_unknown": undated, "total": len(rows)}
