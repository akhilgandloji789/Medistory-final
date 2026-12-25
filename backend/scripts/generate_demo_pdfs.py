"""Generate 10 watermarked synthetic medical PDFs (2016-2026) for MEDISTORY AI demo."""
import io
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

OUT_DIR = Path(__file__).resolve().parent.parent / "demo_pdfs"

WATERMARK = "SYNTHETIC - NOT REAL PATIENT DATA"
PATIENT_HEADER = "Patient: Raghavendra Rao | Code: SYN-2026-001 | DOB: 1958-04-18 | Sex: Male"


def _draw_watermark_and_header(c: canvas.Canvas, title: str, hospital: str, doc_date: str) -> int:
    w, h = letter
    c.saveState()
    c.setFont("Helvetica-Bold", 26)
    c.setFillColorRGB(0.88, 0.88, 0.90)
    c.translate(w / 2, h / 2)
    c.rotate(35)
    c.drawCentredString(0, 0, WATERMARK)
    c.restoreState()

    c.setFillColorRGB(0.10, 0.14, 0.26)
    c.setFont("Helvetica-Bold", 14)
    c.drawString(54, h - 54, f"{hospital} — {title}")
    c.setFont("Helvetica", 10)
    c.drawString(54, h - 72, f"{PATIENT_HEADER} | Document Date: {doc_date}")
    c.line(54, h - 82, w - 54, h - 82)

    c.setFont("Helvetica-Oblique", 8)
    c.setFillColorRGB(0.45, 0.45, 0.50)
    c.drawString(54, 34, f"{WATERMARK} · For MEDISTORY AI hackathon demonstration only.")
    return int(h - 108)


def _write_text_pdf(filename: str, pages: list[dict]) -> Path:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUT_DIR / filename
    c = canvas.Canvas(str(path), pagesize=letter)
    for page in pages:
        y = _draw_watermark_and_header(c, page["title"], page["hospital"], page["date"])
        c.setFillColorRGB(0.12, 0.14, 0.22)
        c.setFont("Helvetica", 11)
        for line in page["lines"]:
            if y < 64:
                c.showPage()
                y = _draw_watermark_and_header(c, page["title"], page["hospital"], page["date"])
                c.setFillColorRGB(0.12, 0.14, 0.22)
                c.setFont("Helvetica", 11)
            c.drawString(54, y, line)
            y -= 18
        c.showPage()
    c.save()
    return path


def _write_scanned_pdf(filename: str, lines: list[str]) -> Path:
    """Create a rasterized image-only PDF page (<50 extractable text chars) to exercise Gemini Vision."""
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    path = OUT_DIR / filename
    img = Image.new("RGB", (1240, 1600), color=(250, 248, 245))
    draw = ImageDraw.Draw(img)
    font = ImageFont.load_default(size=24)
    y = 70
    draw.text((70, y), WATERMARK, fill=(180, 120, 120), font=font)
    y += 50
    for line in lines:
        draw.text((70, y), line, fill=(24, 35, 67), font=font)
        y += 42

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)

    c = canvas.Canvas(str(path), pagesize=letter)
    w, h = letter
    c.drawImage(ImageReader(buf), 20, 20, width=w - 40, height=h - 40, preserveAspectRatio=True)
    c.showPage()
    c.save()
    return path


def generate_all_demo_pdfs() -> list[Path]:
    docs = [
        # 1. Outpatient History (2016 year-only date - Planted Issue #5)
        (
            "01_outpatient_history_2016_hospital_a.pdf",
            [
                {
                    "title": "Outpatient Initial History",
                    "hospital": "Aurora Valley Medical Center (Hospital A)",
                    "date": "2016",
                    "lines": [
                        "Visit Type: Outpatient Consultation",
                        "Assessment Date: 2016",
                        "Diagnosis: Type 2 Diabetes Mellitus, newly documented in 2016.",
                        "Condition: Essential Hypertension, noted in 2016.",
                        "Observation: Fasting Glucose was 148 mg/dL during 2016 screening.",
                    ],
                }
            ],
        ),
        # 2. Prescription 1 (Hospital A - Metformin 500 mg + Penicillin Allergy)
        (
            "02_prescription_2023_hospital_a.pdf",
            [
                {
                    "title": "Outpatient Prescription",
                    "hospital": "Aurora Valley Medical Center (Hospital A)",
                    "date": "2023-05-10",
                    "lines": [
                        "Visit Type: Outpatient Prescription",
                        "Date: 2023-05-10",
                        "Allergy: Severe rash reaction to Penicillin documented on 2023-05-10.",
                        "Medication: Metformin 500 mg twice daily with meals (2023-05-10).",
                        "Medication: Atorvastatin 20 mg once nightly (2023-05-10).",
                    ],
                }
            ],
        ),
        # 3. Prescription 2 (Hospital B - Glucophage/Metformin 1000 mg overlapping period - Planted Issue #1 & #7 exact duplicate pair)
        (
            "03_prescription_2023_hospital_b.pdf",
            [
                {
                    "title": "Cardiology & Endocrine Prescription",
                    "hospital": "Beacon Heart Institute (Hospital B)",
                    "date": "2023-05-18",
                    "lines": [
                        "Visit Type: Outpatient Prescription",
                        "Date: 2023-05-18",
                        "Condition: Coronary Artery Disease (stable angina), 2023-05-18.",
                        "Medication: Glucophage 1000 mg twice daily (overlapping Metformin regimen, 2023-05-18).",
                        "Medication: Aspirin 75 mg once daily after breakfast (2023-05-18).",
                    ],
                }
            ],
        ),
        # 4. Lab Report 1 (Hospital C - HbA1c 8.1% on 2024-03-14 - Planted Issue #3)
        (
            "04_lab_report_2024_03_hospital_c.pdf",
            [
                {
                    "title": "Biochemistry Lab Report",
                    "hospital": "Crestview Diagnostics (Hospital C)",
                    "date": "2024-03-14",
                    "lines": [
                        "Visit Type: Laboratory Evaluation",
                        "Collection Date: 2024-03-14",
                        "Lab Result: HbA1c = 8.1 % (2024-03-14).",
                        "Lab Result: Fasting Glucose = 162 mg/dL (2024-03-14).",
                        "Lab Result: Serum Creatinine = 1.1 mg/dL (2024-03-14).",
                    ],
                }
            ],
        ),
        # 5. Lab Report 2 (Hospital D - HbA1c 7.4% on SAME date 2024-03-14 - Planted Issue #3)
        (
            "05_lab_report_2024_03_hospital_d.pdf",
            [
                {
                    "title": "Endocrinology Lab Report",
                    "hospital": "Delta General Hospital (Hospital D)",
                    "date": "2024-03-14",
                    "lines": [
                        "Visit Type: Laboratory Evaluation",
                        "Collection Date: 2024-03-14",
                        "Lab Result: Hemoglobin A1c = 7.4 % (2024-03-14).",
                        "Lab Result: LDL Cholesterol = 94 mg/dL (2024-03-14).",
                    ],
                }
            ],
        ),
        # 6. Admission Record (Hospital D - Admission without Discharge Summary - Planted Issue #4 + NKDA vs Penicillin - Planted Issue #2)
        (
            "06_admission_record_2024_08_hospital_d.pdf",
            [
                {
                    "title": "Inpatient Admission Record",
                    "hospital": "Delta General Hospital (Hospital D)",
                    "date": "2024-08-10",
                    "lines": [
                        "Visit Type: Inpatient Admission",
                        "Admission Date: 2024-08-10",
                        "Chief Reason: Exertional chest discomfort admitted for cardiac telemetry on 2024-08-10.",
                        "Allergies: No known drug allergies (NKDA) recorded at admission triage on 2024-08-10.",
                        "Procedure: Transthoracic Echocardiogram performed on 2024-08-10.",
                    ],
                }
            ],
        ),
        # 7. Discharge Summary 1 (Hospital E - References unuploaded Lipid & Troponin lab report - Planted Issue #6 + Follow-up)
        (
            "07_discharge_summary_2025_01_hospital_e.pdf",
            [
                {
                    "title": "Cardiology Discharge Summary",
                    "hospital": "Evergreen Cardiac Care (Hospital E)",
                    "date": "2025-01-12",
                    "lines": [
                        "Visit Type: Inpatient Discharge",
                        "Admission Date: 2025-01-09 | Discharge Date: 2025-01-12",
                        "Diagnosis: Non-ST-elevation myocardial ischemia managed conservatively (2025-01-12).",
                        "Procedure: Coronary Angiogram completed on 2025-01-10.",
                        "Medication: Clopidogrel 75 mg once daily started 2025-01-12.",
                    ],
                },
                {
                    "title": "Cardiology Discharge Summary (Page 2)",
                    "hospital": "Evergreen Cardiac Care (Hospital E)",
                    "date": "2025-01-12",
                    "lines": [
                        "Referenced Lab Report: See external Troponin-I and Renal Panel Lab Report dated 2025-01-11 (not attached).",
                        "Follow-up: Cardiology repeat stress test recommended within 6 weeks of 2025-01-12.",
                        "Medication: Lisinopril (dose and frequency not documented in summary).",
                    ],
                },
            ],
        ),
        # 8. Discharge Summary 2 (Hospital B - Month-only date November 2025 - Planted Issue #5)
        (
            "08_discharge_summary_2025_11_hospital_b.pdf",
            [
                {
                    "title": "Diabetes & Cardiac Review Discharge Summary",
                    "hospital": "Beacon Heart Institute (Hospital B)",
                    "date": "2025-11",
                    "lines": [
                        "Visit Type: Inpatient Discharge",
                        "Discharge Period: November 2025",
                        "Condition: Type 2 Diabetes Mellitus with microalbuminuria noted in November 2025.",
                        "Medication: Bisoprolol 5 mg once daily (November 2025).",
                        "Observation: Echocardiogram LVEF 52 percent documented in November 2025.",
                    ],
                }
            ],
        ),
        # 9. Lab Report 3 + Duplicate Prescription check (Planted Issue #7 exact duplicate prescription)
        (
            "09_prescription_duplicate_2026_hospital_a.pdf",
            [
                {
                    "title": "Repeat Outpatient Prescription",
                    "hospital": "Aurora Valley Medical Center (Hospital A)",
                    "date": "2023-05-10",
                    "lines": [
                        "Visit Type: Outpatient Prescription",
                        "Date: 2023-05-10",
                        "Medication: Atorvastatin 20 mg once nightly (2023-05-10).",
                        "Medication: Metformin 500 mg twice daily with meals (2023-05-10).",
                    ],
                }
            ],
        ),
    ]

    paths: list[Path] = []
    for fname, pages in docs:
        paths.append(_write_text_pdf(fname, pages))

    # 10. Scanned-style follow-up note (rasterized image page for Gemini Vision OCR)
    scanned_lines = [
        "Evergreen Cardiac Care (Hospital E) - Follow-Up Note",
        "Patient: Raghavendra Rao | Code: SYN-2026-001 | DOB: 1958-04-18",
        "Date: 2026-02-04 | Visit Type: Outpatient Follow-up",
        "Lab Result: HbA1c = 7.2 % (2026-02-04)",
        "Lab Result: Fasting Glucose = 132 mg/dL (2026-02-04)",
        "Medication: Atorvastatin 20 mg once nightly (2026-02-04)",
        "Follow-up: Next HbA1c check scheduled in 3 months (2026-02-04).",
    ]
    paths.append(_write_scanned_pdf("10_followup_scanned_2026_hospital_e.pdf", scanned_lines))
    return paths


if __name__ == "__main__":
    created = generate_all_demo_pdfs()
    print(f"Generated {len(created)} synthetic demo PDFs in {OUT_DIR}:")
    for p in created:
        print(f" - {p.name}")
