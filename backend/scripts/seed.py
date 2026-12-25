"""Seed synthetic demo accounts (1 Admin, 2 Doctors, 1 Patient) and initial access rows."""
import os
from pathlib import Path
import sys

# Ensure backend/ is on sys.path when invoked directly
BACKEND_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BACKEND_DIR))

from app.core.auth import get_supabase_admin  # noqa: E402

DEMO_PASSWORD = os.environ.get("DEMO_USER_PASSWORD", "MediStoryDemo#2026")

DEMO_USERS = [
    {
        "email": "admin@medistory-demo.org",
        "role": "admin",
        "full_name": "Medistory Demo Admin",
        "specialty": None,
    },
    {
        "email": "dr.meera@medistory-demo.org",
        "role": "doctor",
        "full_name": "Dr. Meera Nair",
        "specialty": "Internal Medicine",
    },
    {
        "email": "dr.vikram@medistory-demo.org",
        "role": "doctor",
        "full_name": "Dr. Vikram Patel",
        "specialty": "Cardiology",
    },
    {
        "email": "raghavendra@medistory-demo.org",
        "role": "patient",
        "full_name": "Raghavendra Rao",
        "specialty": None,
    },
]


def _ensure_auth_user(email: str, full_name: str, role: str, specialty: str | None) -> str:
    sb = get_supabase_admin()
    existing_profile = sb.table("profiles").select("id").eq("email", email).limit(1).execute()
    if existing_profile.data:
        uid = existing_profile.data[0]["id"]
        sb.auth.admin.update_user_by_id(uid, {"password": DEMO_PASSWORD, "email_confirm": True})
    else:
        # Check auth users list in case profile wasn't synced
        uid = None
        for u in sb.auth.admin.list_users():
            if getattr(u, "email", None) == email:
                uid = u.id
                sb.auth.admin.update_user_by_id(uid, {"password": DEMO_PASSWORD, "email_confirm": True})
                break
        if uid is None:
            created = sb.auth.admin.create_user(
                {
                    "email": email,
                    "password": DEMO_PASSWORD,
                    "email_confirm": True,
                    "user_metadata": {"full_name": full_name},
                }
            )
            uid = created.user.id

    sb.table("profiles").upsert(
        {
            "id": uid,
            "role": role,
            "full_name": full_name,
            "email": email,
            "specialty": specialty,
            "is_active": True,
        }
    ).execute()
    return uid


def run_seed() -> dict:
    sb = get_supabase_admin()
    uids: dict[str, str] = {}
    for spec in DEMO_USERS:
        uids[spec["email"]] = _ensure_auth_user(
            spec["email"], spec["full_name"], spec["role"], spec["specialty"]
        )

    pat_profile_id = uids["raghavendra@medistory-demo.org"]
    existing_patient = (
        sb.table("patients").select("*").eq("patient_code", "SYN-2026-001").limit(1).execute()
    )
    if existing_patient.data:
        patient_id = existing_patient.data[0]["id"]
    else:
        pat_res = (
            sb.table("patients")
            .insert(
                {
                    "profile_id": pat_profile_id,
                    "patient_code": "SYN-2026-001",
                    "full_name": "Raghavendra Rao",
                    "date_of_birth": "1958-04-18",
                    "sex": "Male",
                    "blood_group": "B+",
                    "emergency_contact_name": "Ananya Rao",
                    "emergency_contact_phone": "+91-90000-00001",
                    "is_synthetic": True,
                }
            )
            .execute()
        )
        patient_id = pat_res.data[0]["id"]

    # Active consented access for Dr. Meera Nair (Dr. Vikram Patel intentionally unassigned for 403 tests)
    doc_meera_id = uids["dr.meera@medistory-demo.org"]
    admin_id = uids["admin@medistory-demo.org"]
    existing_acc = (
        sb.table("doctor_patient_access")
        .select("id")
        .eq("doctor_id", doc_meera_id)
        .eq("patient_id", patient_id)
        .limit(1)
        .execute()
    )
    if not existing_acc.data:
        sb.table("doctor_patient_access").insert(
            {
                "doctor_id": doc_meera_id,
                "patient_id": patient_id,
                "status": "active",
                "granted_by": admin_id,
                "consent_given_at": "2026-01-15T09:00:00+00:00",
            }
        ).execute()

    print("Seed completed:")
    print(f"  Admin:      admin@medistory-demo.org / {DEMO_PASSWORD}")
    print(f"  Doctor 1:   dr.meera@medistory-demo.org / {DEMO_PASSWORD} (Active access)")
    print(f"  Doctor 2:   dr.vikram@medistory-demo.org / {DEMO_PASSWORD} (Unassigned - 403 check)")
    print(f"  Patient:    raghavendra@medistory-demo.org / {DEMO_PASSWORD} (Patient ID: {patient_id})")
    return {"patient_id": patient_id, "uids": uids}


if __name__ == "__main__":
    run_seed()
