import json
import re
from typing import Optional

from pydantic import BaseModel, Field

from app.core.auth import get_supabase_admin
from app.prompts.loader import load_prompt
from app.services.gemini_client import generate_structured_json
from app.services.summary_dossier_service import get_or_build_detailed_dossier


class ChatResponseSchema(BaseModel):
    direct_answer: str
    details: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    missing_information: list[str] = Field(default_factory=list)
    uncertainty_statement: str = ""
    cited_fact_ids: list[str] = Field(default_factory=list)
    cited_pages: list[str] = Field(default_factory=list)


def _select_relevant_facts(patient_id: str, question: str, all_facts: list[dict]) -> list[dict]:
    """Pass compact full list when <= 80 facts; otherwise narrow with keyword + Postgres FTS."""
    if len(all_facts) <= 80:
        return all_facts

    sb = get_supabase_admin()
    tokens = [t for t in re.findall(r"[a-zA-Z0-9]{3,}", question.lower())][:6]
    matched_ids: set[str] = set()
    if tokens:
        query_str = " | ".join(tokens)
        try:
            fts_rows = (
                sb.table("medical_facts")
                .select("id")
                .eq("patient_id", patient_id)
                .neq("verification_status", "rejected")
                .text_search("name", query_str)
                .limit(50)
                .execute()
                .data
                or []
            )
            matched_ids.update(r["id"] for r in fts_rows)
        except Exception:
            pass

    scored: list[tuple[int, dict]] = []
    for f in all_facts:
        hay = f"{f.get('category','')} {f.get('name','')} {f.get('normalized_name','')} {f.get('value','')} {f.get('source_text','')}".lower()
        score = (3 if f["id"] in matched_ids else 0) + sum(1 for t in tokens if t in hay)
        scored.append((score, f))
    scored.sort(key=lambda pair: pair[0], reverse=True)
    return [pair[1] for pair in scored[:60]]


def resolve_citations_server_side(patient_id: str, raw_fact_ids: list[str]) -> list[dict]:
    """Verify every cited fact ID in PostgreSQL for THIS patient only; drop invalid or foreign IDs."""
    clean_ids = []
    for fid in raw_fact_ids:
        if isinstance(fid, str) and re.fullmatch(r"[0-9a-fA-F-]{36}", fid.strip()):
            clean_ids.append(fid.strip().lower())
    if not clean_ids:
        return []

    sb = get_supabase_admin()
    rows = (
        sb.table("medical_facts")
        .select(
            "id, patient_id, document_id, category, name, value, unit, dosage, event_date, "
            "source_page, source_text, bbox, verification_status, "
            "document:medical_documents(id, filename, hospital_name, document_date)"
        )
        .eq("patient_id", patient_id)
        .neq("verification_status", "rejected")
        .in_("id", clean_ids)
        .execute()
        .data
        or []
    )

    by_id = {r["id"].lower(): r for r in rows}
    citations = []
    seen = set()
    for cid in clean_ids:
        if cid in seen or cid not in by_id:
            continue
        seen.add(cid)
        fact = by_id[cid]
        doc = fact.get("document") or {}
        citations.append(
            {
                "fact_id": fact["id"],
                "document_id": fact["document_id"],
                "document_filename": doc.get("filename", "Document"),
                "document_date": doc.get("document_date") or fact.get("event_date"),
                "source_page": fact["source_page"],
                "source_text": fact["source_text"],
                "bbox": fact.get("bbox"),
                "name": fact["name"],
                "category": fact["category"],
            }
        )
    return citations


def _select_relevant_pages(
    question: str,
    docs_by_id: dict[str, dict],
    all_pages: list[dict],
    max_chars: int = 18000,
) -> list[dict]:
    """Select compact document page texts already stored in Postgres (never re-reading PDFs)."""
    if not all_pages or max_chars <= 0:
        return []
    tokens = [t for t in re.findall(r"[a-zA-Z0-9]{3,}", question.lower())][:8]
    scored: list[tuple[int, dict]] = []
    for p in all_pages:
        text = (p.get("text") or "").strip()
        if not text:
            continue
        doc = docs_by_id.get(p["document_id"]) or {}
        hay = f"{doc.get('filename', '')} {doc.get('hospital_name', '')} {text}".lower()
        score = sum(1 for t in tokens if t in hay)
        scored.append((score, p))

    # Prioritize keyword matches, while keeping chronological/page coverage up to max_chars
    scored.sort(key=lambda pair: (-pair[0], pair[1].get("page_number", 1)))
    selected = []
    total_chars = 0
    for _score, p in scored:
        doc = docs_by_id.get(p["document_id"]) or {}
        excerpt = (p.get("text") or "").strip()[:2600]
        if total_chars + len(excerpt) > max_chars and selected:
            break
        total_chars += len(excerpt)
        selected.append(
            {
                "document_id": p["document_id"],
                "filename": doc.get("filename"),
                "hospital_name": doc.get("hospital_name"),
                "document_date": doc.get("document_date"),
                "page_number": p["page_number"],
                "text": excerpt,
            }
        )
    return selected


def _resolve_page_citations(patient_id: str, raw_refs: list[str], docs_by_id: dict[str, dict]) -> list[dict]:
    """Verify '<document_id>:<page_number>' references against THIS patient's documents only."""
    citations = []
    seen: set[tuple[str, int]] = set()
    for ref in raw_refs:
        if not isinstance(ref, str) or ":" not in ref:
            continue
        doc_id_part, page_part = ref.rsplit(":", 1)
        doc_id_clean = doc_id_part.strip().lower()
        if not re.fullmatch(r"[0-9a-f-]{36}", doc_id_clean):
            continue
        doc = docs_by_id.get(doc_id_clean)
        if not doc or doc.get("patient_id") != patient_id:
            continue
        try:
            page_num = max(1, int(page_part.strip()))
        except ValueError:
            continue
        key = (doc_id_clean, page_num)
        if key in seen:
            continue
        seen.add(key)
        citations.append(
            {
                "fact_id": f"page-{doc_id_clean}-{page_num}",
                "document_id": doc["id"],
                "document_filename": doc.get("filename", "Document"),
                "document_date": doc.get("document_date"),
                "source_page": page_num,
                "source_text": doc.get("hospital_name") or doc.get("filename") or "",
                "bbox": None,
                "name": doc.get("hospital_name") or doc.get("filename") or "Source Page",
                "category": "document_page",
            }
        )
    return citations


def ask_patient_chat(
    *,
    patient_id: str,
    doctor_id: str,
    question: str,
    conversation_id: Optional[str] = None,
    caller_role: str = "doctor",
    caller_name: str = "",
) -> dict:
    sb = get_supabase_admin()

    if conversation_id:
        conv_check = (
            sb.table("chat_conversations")
            .select("*")
            .eq("id", conversation_id)
            .eq("patient_id", patient_id)
            .limit(1)
            .execute()
            .data
        )
        if not conv_check:
            conversation_id = None

    if not conversation_id:
        conv = (
            sb.table("chat_conversations")
            .insert(
                {
                    "patient_id": patient_id,
                    "doctor_id": doctor_id,
                    "title": question.strip()[:64] or "Clinical Evidence Chat",
                }
            )
            .execute()
            .data[0]
        )
        conversation_id = conv["id"]

    # Retrieve stored facts, documents, visits, pages, and alerts from PostgreSQL (never re-reading PDFs)
    all_facts = (
        sb.table("medical_facts")
        .select(
            "id, document_id, category, name, normalized_name, value, unit, dosage, frequency, event_date, "
            "source_page, source_text, verification_status, created_at, "
            "document:medical_documents(filename, hospital_name, document_date)"
        )
        .eq("patient_id", patient_id)
        .neq("verification_status", "rejected")
        .order("event_date", desc=True)
        .execute()
        .data
        or []
    )
    docs = (
        sb.table("medical_documents")
        .select("id, patient_id, filename, doc_type, hospital_name, document_date, created_at")
        .eq("patient_id", patient_id)
        .order("document_date", desc=False)
        .execute()
        .data
        or []
    )
    docs_by_id = {d["id"].lower(): d for d in docs}
    visits = (
        sb.table("medical_visits")
        .select("id, document_id, hospital_name, visit_type, visit_date, date_precision")
        .eq("patient_id", patient_id)
        .order("visit_date", desc=False)
        .execute()
        .data
        or []
    )
    all_pages = []
    if docs:
        all_pages = (
            sb.table("document_pages")
            .select("document_id, page_number, text")
            .in_("document_id", [d["id"] for d in docs])
            .order("page_number", desc=False)
            .execute()
            .data
            or []
        )
    alerts = (
        sb.table("discrepancies")
        .select("type, severity, explanation, status")
        .eq("patient_id", patient_id)
        .eq("status", "open")
        .limit(15)
        .execute()
        .data
        or []
    )

    dossier_text = ""
    try:
        if docs or all_facts:
            dossier_obj = get_or_build_detailed_dossier(patient_id, use_gemini=False)
            dossier_text = (dossier_obj.get("detailed_text") or "").strip()
    except Exception:
        dossier_text = ""

    selected_facts = _select_relevant_facts(patient_id, question, all_facts)
    # Since the consolidated detailed dossier is already provided, keep raw OCR page excerpts compact
    selected_pages = _select_relevant_pages(
        question,
        docs_by_id,
        all_pages,
        max_chars=6000 if dossier_text else 18000,
    )

    pat_rows = (
        sb.table("patients")
        .select("full_name, patient_code")
        .eq("id", patient_id)
        .limit(1)
        .execute()
        .data
        or []
    )
    patient_info = pat_rows[0] if pat_rows else {}

    # Check if this exact normalized question was already answered for this caller after newest data
    norm_q = re.sub(r"\s+", " ", question.strip().lower())
    latest_data_ts = max(
        [*(f.get("created_at") or "" for f in all_facts), *(d.get("created_at") or "" for d in docs)],
        default="",
    )
    cached_answer: Optional[dict] = None
    cached_ids: list[str] = []
    if all_facts or selected_pages:
        owner_convs = (
            sb.table("chat_conversations")
            .select("id")
            .eq("patient_id", patient_id)
            .eq("doctor_id", doctor_id)
            .execute()
            .data
            or []
        )
        owner_conv_ids = [c["id"] for c in owner_convs]
        prev_q_rows = (
            sb.table("chat_messages")
            .select("id, conversation_id, content, created_at")
            .eq("patient_id", patient_id)
            .in_("conversation_id", owner_conv_ids)
            .eq("sender", "doctor")
            .order("created_at", desc=True)
            .limit(40)
            .execute()
            .data
            or []
        ) if owner_conv_ids else []
        for pq in prev_q_rows:
            pq_text = re.sub(r"\s+", " ", ((pq.get("content") or {}).get("text") or "").strip().lower())
            if pq_text == norm_q and (pq.get("created_at") or "") >= latest_data_ts:
                prev_ans = (
                    sb.table("chat_messages")
                    .select("content, cited_fact_ids, created_at")
                    .eq("conversation_id", pq["conversation_id"])
                    .eq("sender", "assistant")
                    .gt("created_at", pq["created_at"])
                    .order("created_at", desc=False)
                    .limit(1)
                    .execute()
                    .data
                )
                ans_content = (prev_ans[0].get("content") or {}) if prev_ans else {}
                direct_txt = ans_content.get("direct_answer") or ""
                if prev_ans and direct_txt and "do not contain" not in direct_txt.lower():
                    cached_answer = dict(ans_content)
                    cached_ids = list(prev_ans[0].get("cited_fact_ids") or [])
                    if cached_ids:
                        cached_answer["citations"] = resolve_citations_server_side(patient_id, cached_ids)
                    break

    compact = [
        {
            "id": f["id"],
            "document_id": f.get("document_id"),
            "category": f["category"],
            "name": f["name"],
            "value": f.get("value"),
            "unit": f.get("unit"),
            "dosage": f.get("dosage"),
            "frequency": f.get("frequency"),
            "date": f.get("event_date") or (f.get("document") or {}).get("document_date") or "unknown",
            "hospital": (f.get("document") or {}).get("hospital_name"),
            "source_text": f.get("source_text"),
            "status": f.get("verification_status"),
            "document": (f.get("document") or {}).get("filename"),
            "page": f.get("source_page"),
        }
        for f in selected_facts
    ]

    compact_visits = [
        {
            "document_id": v.get("document_id"),
            "document": (docs_by_id.get((v.get("document_id") or "").lower()) or {}).get("filename"),
            "hospital_name": v.get("hospital_name") or (docs_by_id.get((v.get("document_id") or "").lower()) or {}).get("hospital_name"),
            "visit_type": v.get("visit_type"),
            "visit_date": v.get("visit_date") or (docs_by_id.get((v.get("document_id") or "").lower()) or {}).get("document_date"),
        }
        for v in visits
    ]
    compact_docs = [
        {
            "document_id": d["id"],
            "filename": d.get("filename"),
            "doc_type": d.get("doc_type"),
            "hospital_name": d.get("hospital_name"),
            "document_date": d.get("document_date"),
        }
        for d in docs
    ]

    # Store doctor message
    sb.table("chat_messages").insert(
        {
            "conversation_id": conversation_id,
            "patient_id": patient_id,
            "sender": "doctor",
            "content": {"text": question},
            "cited_fact_ids": [],
        }
    ).execute()

    if cached_answer is not None:
        answer_obj = cached_answer
        valid_ids = cached_ids
    elif not compact and not selected_pages and not compact_visits:
        answer_obj = {
            "direct_answer": "The uploaded records do not contain any extracted clinical facts yet.",
            "details": [],
            "warnings": [],
            "missing_information": ["No processed medical facts found in uploaded records."],
            "uncertainty_statement": "Unable to answer without uploaded and processed clinical documents.",
            "citations": [],
        }
        valid_ids: list[str] = []
    else:
        caller_desc = {
            "authenticated_role": caller_role,
            "caller_name": caller_name or patient_info.get("full_name") or "",
            "patient_name": patient_info.get("full_name") or "",
            "patient_code": patient_info.get("patient_code") or "",
            "is_patient_self": caller_role == "patient",
        }
        dossier_section = (
            f"<<<PATIENT_DETAILED_SUMMARY_START>>>\n{dossier_text}\n<<<PATIENT_DETAILED_SUMMARY_END>>>\n\n"
            if dossier_text
            else ""
        )
        prompt_body = (
            f"<<<CALLER_CONTEXT_START>>>\n{json.dumps(caller_desc)}\n<<<CALLER_CONTEXT_END>>>\n\n"
            f"Question: {question}\n\n"
            f"{dossier_section}"
            f"<<<PATIENT_DOCUMENTS_START>>>\n{json.dumps(compact_docs)}\n<<<PATIENT_DOCUMENTS_END>>>\n\n"
            f"<<<PATIENT_VISITS_START>>>\n{json.dumps(compact_visits)}\n<<<PATIENT_VISITS_END>>>\n\n"
            f"<<<PATIENT_ALERTS_START>>>\n{json.dumps(alerts)}\n<<<PATIENT_ALERTS_END>>>\n\n"
            f"<<<PATIENT_FACTS_START>>>\n{json.dumps(compact)}\n<<<PATIENT_FACTS_END>>>\n\n"
            f"<<<DOCUMENT_PAGES_START>>>\n{json.dumps(selected_pages)}\n<<<DOCUMENT_PAGES_END>>>"
        )
        chat_model = "gemini-3.5-flash-lite" if caller_role == "patient" else "gemini-3.5-flash"
        parsed, _ = generate_structured_json(
            system_instruction=load_prompt("clinical_chat_v1.txt"),
            contents=prompt_body,
            response_schema=ChatResponseSchema,
            thinking_level="LOW",
            model=chat_model,
        )
        fact_citations = resolve_citations_server_side(patient_id, parsed.cited_fact_ids)
        page_citations = _resolve_page_citations(patient_id, parsed.cited_pages, docs_by_id)
        citations = fact_citations + [
            pc for pc in page_citations if not any(fc["document_id"] == pc["document_id"] and fc["source_page"] == pc["source_page"] for fc in fact_citations)
        ]
        valid_ids = [c["fact_id"] for c in fact_citations]

        direct_answer = parsed.direct_answer
        if not citations and "do not contain" not in direct_answer.lower():
            # Enforce evidence-first invariant: if zero valid citations exist, no ungrounded answer
            direct_answer = "The uploaded records do not contain verified evidence to answer this question."

        answer_obj = {
            "direct_answer": direct_answer,
            "details": parsed.details if citations else [],
            "warnings": parsed.warnings,
            "missing_information": parsed.missing_information,
            "uncertainty_statement": parsed.uncertainty_statement,
            "citations": citations,
        }

    saved_msg = (
        sb.table("chat_messages")
        .insert(
            {
                "conversation_id": conversation_id,
                "patient_id": patient_id,
                "sender": "assistant",
                "content": answer_obj,
                "cited_fact_ids": valid_ids,
            }
        )
        .execute()
        .data[0]
    )

    return {
        "conversation_id": conversation_id,
        "message_id": saved_msg["id"],
        **answer_obj,
    }
