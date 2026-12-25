"""Generate and store detailed_summary.txt + detailed_dossier DB cache for all existing patients."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.auth import get_supabase_admin
from app.services.summary_dossier_service import build_and_store_patient_dossier


def main() -> None:
    sb = get_supabase_admin()
    patients = sb.table("patients").select("id, patient_code, full_name").execute().data or []
    print(f"Found {len(patients)} patient(s) in database.")
    for p in patients:
        pid = p["id"]
        docs = (
            sb.table("medical_documents")
            .select("id")
            .eq("patient_id", pid)
            .eq("processing_status", "done")
            .execute()
            .data
            or []
        )
        res = build_and_store_patient_dossier(pid, use_gemini=bool(docs), force=True)
        print(
            f"  [OK] {p.get('patient_code')} ({p.get('full_name')}): "
            f"docs={res.get('documents_count', 0)}, facts={res.get('facts_count', 0)}, "
            f"storage={res.get('storage_path')}, len={len(res.get('detailed_text') or '')} chars"
        )


if __name__ == "__main__":
    main()
