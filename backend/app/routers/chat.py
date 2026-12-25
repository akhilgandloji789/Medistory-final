from typing import Optional

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, Field

from app.core.access import require_patient_access, validate_uuid
from app.core.audit import write_audit_log
from app.core.auth import AuthenticatedUser, get_supabase_admin
from app.core.rate_limit import enforce_ai_user_limit
from app.core.security import AppError
from app.services.chat_service import ask_patient_chat, resolve_citations_server_side

router = APIRouter(tags=["chat"])


class ChatQueryRequest(BaseModel):
    question: str = Field(min_length=2, max_length=1000)
    conversation_id: Optional[str] = None


@router.post("/patients/{patient_id}/chat")
def post_patient_chat(
    body: ChatQueryRequest,
    request: Request,
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    user, patient = ctx
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only clinicians with active access can use the clinical chatbot")

    enforce_ai_user_limit(user.id)
    conv_id = validate_uuid(body.conversation_id, "conversation_id") if body.conversation_id else None

    result = ask_patient_chat(
        patient_id=patient["id"],
        doctor_id=user.id,
        question=body.question.strip(),
        conversation_id=conv_id,
        caller_role="doctor",
        caller_name=user.full_name or "",
    )
    write_audit_log(
        actor_id=user.id,
        action="chat.query",
        resource_type="chat_conversation",
        resource_id=result["conversation_id"],
        patient_id=patient["id"],
        request=request,
        metadata={"cited_count": len(result.get("citations") or [])},
    )
    return result


def get_conversation_history(patient_id: str, owner_id: str) -> list[dict]:
    """Load persisted chat conversations and resolve cited fact evidence for a patient."""
    sb = get_supabase_admin()
    convs = (
        sb.table("chat_conversations")
        .select("*")
        .eq("patient_id", patient_id)
        .eq("doctor_id", owner_id)
        .order("created_at", desc=True)
        .limit(10)
        .execute()
        .data
        or []
    )
    if not convs:
        return []

    conv_ids = [c["id"] for c in convs]
    messages = (
        sb.table("chat_messages")
        .select("*")
        .in_("conversation_id", conv_ids)
        .order("created_at", desc=False)
        .execute()
        .data
        or []
    )
    msgs_by_conv: dict[str, list[dict]] = {}
    for m in messages:
        if m["sender"] == "assistant" and m.get("cited_fact_ids"):
            m_content = dict(m.get("content") or {})
            if not m_content.get("citations"):
                m_content["citations"] = resolve_citations_server_side(patient_id, m["cited_fact_ids"])
            m["content"] = m_content
        msgs_by_conv.setdefault(m["conversation_id"], []).append(m)

    for c in convs:
        c["messages"] = msgs_by_conv.get(c["id"], [])
    return convs


@router.get("/patients/{patient_id}/chat/conversations")
def list_patient_conversations(
    ctx: tuple[AuthenticatedUser, dict] = Depends(require_patient_access),
):
    user, patient = ctx
    if user.role != "doctor":
        raise AppError(403, "FORBIDDEN", "Only clinicians with active access can view clinical chat history")

    return {"conversations": get_conversation_history(patient["id"], user.id)}
