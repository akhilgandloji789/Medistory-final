#!/usr/bin/env python3
"""
Synthetic Indian Handwritten Prescription Generator (2,000 images + strict JSON ground truth).
Generates realistic Indian OPD prescriptions with:
  - Authentic Indian clinic letterheads, doctor credentials, vitals, and Rx symbol
  - 12+ messy cursive/handwriting fonts in ballpoint blue/black ink
  - Real Indian brands + salts from the 253k Indian Medicine Catalog
  - Indian frequency/duration patterns (1-0-1, BD, TDS, OD, AC, PC, HS, x 5d, x 1 month)
  - ~15% intentional missing doses (strength: null) so models learn NEVER to guess
  - Paper tint, grain noise, shadows, camera skew/rotation, and JPEG compression
"""
import json
import math
import os
import random
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
import pandas as pd
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT_DIR = Path("/workspace/medistory-ml/data/synthetic_rx")
IMG_DIR = OUT_DIR / "images"
LBL_DIR = OUT_DIR / "labels"
CATALOG_CSV = Path("/workspace/medistory-ml/data/indian_medicine_catalog/updated_indian_medicine_data.csv")

HANDWRITING_FONTS = [
    "/usr/share/fonts/truetype/sand-box/google/Homemade Apple/HomemadeApple-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Caveat/Caveat-VariableFont_wght.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Kalam/Kalam-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Kalam/Kalam-Light.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Shadows Into Light/ShadowsIntoLight-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Shadows Into Light Two/ShadowsIntoLightTwo-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Bad Script/BadScript-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Over the Rainbow/OvertheRainbow-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Covered By Your Grace/CoveredByYourGrace-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Just Another Hand/JustAnotherHand-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Marck Script/MarckScript-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Gochi Hand/GochiHand-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Handlee/Handlee-Regular.ttf",
    "/usr/share/fonts/truetype/sand-box/google/Patrick Hand/PatrickHand-Regular.ttf",
]
HANDWRITING_FONTS = [f for f in HANDWRITING_FONTS if Path(f).exists()]

HEADER_FONTS = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
]
HEADER_FONTS = [f for f in HEADER_FONTS if Path(f).exists()]

CLINICS = [
    ("SRI SAI MULTI-SPECIALTY CLINIC", "Dr. Ramesh Kulkarni, MBBS, MD (Gen. Med)", "Reg. No: TS/48219 | Jubilee Hills, Hyderabad - 500033", "Ph: +91 98490 21456"),
    ("AROGYA CARE POLYCLINIC", "Dr. Ananya Deshmukh, MBBS, DNB (Internal Med)", "Reg. No: MMC/2014/09312 | Kothrud, Pune - 411038", "Ph: +91 98220 77341"),
    ("SHANTHI DIABETES & HEART CENTRE", "Dr. S. Venkataraman, MBBS, MD, DM (Cardiology)", "Reg. No: TNMC/67104 | Adyar, Chennai - 600020", "Ph: +91 94440 88219"),
    ("LIFELINE FAMILY CLINIC", "Dr. Priya Nair, MBBS, DFM", "Reg. No: KMC/55210 | Indiranagar, Bengaluru - 560038", "Ph: +91 99001 44512"),
    ("NAVJEEVAN HEALTH CLINIC", "Dr. Rajeshwar Gupta, MBBS, MD (Medicine)", "Reg. No: DMC/39104 | Lajpat Nagar, New Delhi - 110024", "Ph: +91 98110 63209"),
    ("SEVA HOSPITAL & OPD", "Dr. Amitabh Chatterjee, MBBS, MD (Chest)", "Reg. No: WBMC/71230 | Salt Lake, Kolkata - 700091", "Ph: +91 98300 51920"),
    ("ASHIRWAD MEDICAL CENTRE", "Dr. Meenakshi Patel, MBBS, DGO", "Reg. No: GMC/41982 | Navrangpura, Ahmedabad - 380009", "Ph: +91 98250 30184"),
    ("DECCAN CARE CLINIC", "Dr. Mohammed Irfan, MBBS, MD", "Reg. No: APMC/60411 | Banjara Hills, Hyderabad - 500034", "Ph: +91 97010 92411"),
]

PATIENTS = [
    ("Ramesh Rao", "58/M"), ("Lakshmi Devi", "64/F"), ("Suresh Kumar", "47/M"), ("Priya Sharma", "32/F"),
    ("Venkatesh Naidu", "61/M"), ("Anitha Reddy", "53/F"), ("Arjun Mehta", "29/M"), ("Kavitha Iyer", "44/F"),
    ("Mohammed Salim", "56/M"), ("Deepa Joshi", "38/F"), ("Raghavendra Prasad", "68/M"), ("Sunita Verma", "51/F"),
    ("Karthik Subramanian", "35/M"), ("Meera Krishnan", "49/F"), ("Vikram Singh", "42/M"), ("Padma Latha", "62/F"),
]

TOP_INDIAN_DRUGS = [
    # (form_prefix, brand_name, generic_salt, strength, is_high_risk)
    ("Tab.", "Dolo", "Paracetamol", "650mg", False),
    ("Tab.", "Telma", "Telmisartan", "40mg", False),
    ("Tab.", "Telma", "Telmisartan", "20mg", False),
    ("Tab.", "Glycomet GP2", "Glimepiride + Metformin", "2mg + 500mg", True),
    ("Tab.", "Glycomet GP1", "Glimepiride + Metformin", "1mg + 500mg", True),
    ("Cap.", "Pan DSR", "Pantoprazole + Domperidone", "40mg + 30mg", False),
    ("Tab.", "Pan", "Pantoprazole", "40mg", False),
    ("Tab.", "Azithral", "Azithromycin", "500mg", False),
    ("Tab.", "Augmentin 625 Duo", "Amoxycillin + Clavulanic Acid", "500mg + 125mg", False),
    ("Tab.", "Montair LC", "Montelukast + Levocetirizine", "10mg + 5mg", False),
    ("Tab.", "Montair FX", "Montelukast + Fexofenadine", "10mg + 120mg", False),
    ("Tab.", "Ecosprin", "Aspirin", "75mg", False),
    ("Tab.", "Atorva", "Atorvastatin", "10mg", False),
    ("Tab.", "Atorva", "Atorvastatin", "20mg", False),
    ("Tab.", "Rosuvas", "Rosuvastatin", "10mg", False),
    ("Tab.", "Thyronorm", "Levothyroxine", "50mcg", True),
    ("Tab.", "Thyronorm", "Levothyroxine", "25mcg", True),
    ("Tab.", "Glimy", "Glimepiride", "2mg", True),
    ("Tab.", "Glimy", "Glimepiride", "1mg", True),
    ("Inj.", "Lantus Solostar", "Insulin Glargine", "100IU/ml", True),
    ("Tab.", "Janumet", "Sitagliptin + Metformin", "50mg + 1000mg", False),
    ("Tab.", "Forxiga", "Dapagliflozin", "10mg", False),
    ("Tab.", "Stamlo", "Amlodipine", "5mg", False),
    ("Tab.", "Met XL", "Metoprolol Succinate", "25mg", False),
    ("Tab.", "Clopilet", "Clopidogrel", "75mg", False),
    ("Tab.", "Shelcal", "Calcium + Vitamin D3", "500mg", False),
    ("Tab.", "Allegra", "Fexofenadine", "120mg", False),
    ("Tab.", "Zerodol SP", "Aceclofenac + Paracetamol + Serratiopeptidase", "100mg + 325mg + 15mg", False),
    ("Tab.", "Combiflam", "Ibuprofen + Paracetamol", "400mg + 325mg", False),
    ("Tab.", "Cepodem XP", "Cefpodoxime + Clavulanic Acid", "325mg", False),
    ("Tab.", "Moxikind CV", "Amoxycillin + Clavulanic Acid", "625mg", False),
    ("Cap.", "Pantocid D", "Pantoprazole + Domperidone", "40mg + 30mg", False),
    ("Cap.", "Razo D", "Rabeprazole + Domperidone", "20mg + 30mg", False),
    ("Tab.", "Nexito", "Escitalopram", "5mg", False),
    ("Tab.", "Warf", "Warfarin", "5mg", True),
    ("Tab.", "Acitrom", "Acenocoumarol", "2mg", True),
    ("Syp.", "Ascoril LS", "Ambroxol + Levosalbutamol + Guaifenesin", "100ml", False),
    ("Inh.", "Levolin", "Levosalbutamol", "50mcg", False),
    ("Tab.", "Zincovit", "Multivitamin + Zinc", "1 tab", False),
    ("Tab.", "Orofer XT", "Ferrous Ascorbate + Folic Acid", "100mg + 1.5mg", False),
    ("Tab.", "Volix", "Voglibose", "0.3mg", False),
    ("Tab.", "Crocin", "Paracetamol", "500mg", False),
    ("Tab.", "Ciplox", "Ciprofloxacin", "500mg", False),
    ("Tab.", "Taxim O", "Cefixime", "200mg", False),
    ("Tab.", "Concor", "Bisoprolol", "5mg", False),
]

FREQUENCIES = [
    ("1-0-1", "1-0-1"),
    ("1-0-0 AC", "1-0-0 AC"),
    ("1-0-0", "1-0-0"),
    ("0-0-1 HS", "0-0-1 HS"),
    ("0-0-1 PC", "0-0-1 PC"),
    ("1-1-1 PC", "1-1-1 PC"),
    ("BD", "BD"),
    ("OD", "OD"),
    ("TDS", "TDS"),
    ("HS", "HS"),
    ("SOS", "SOS"),
    ("BD PC", "BD PC"),
    ("OD AC", "OD AC"),
]

DURATIONS = [
    ("x 3d", "3 days"),
    ("x 5d", "5 days"),
    ("x 5 days", "5 days"),
    ("x 7d", "7 days"),
    ("x 10 days", "10 days"),
    ("x 14d", "14 days"),
    ("x 15 days", "15 days"),
    ("x 1 month", "30 days"),
    ("x 30d", "30 days"),
    ("for 1 wk", "7 days"),
    ("continue", "continue"),
]

INK_COLORS = [
    (18, 36, 118),   # classic blue ballpoint
    (25, 48, 135),   # bright blue pen
    (22, 24, 32),    # dark black ink
    (36, 38, 46),    # faded black pen
    (14, 28, 92),    # navy ink
]

PAPER_COLORS = [
    (250, 248, 242), # warm cream
    (246, 247, 250), # cool white
    (253, 250, 240), # slightly yellowed paper
    (242, 244, 246), # light grey scan
]


def load_extra_indian_drugs(max_n: int = 300) -> List[Tuple[str, str, str, str, bool]]:
    """Sample extra real Indian brands from the 253k catalog for long-tail diversity."""
    if not CATALOG_CSV.exists():
        return []
    df = pd.read_csv(CATALOG_CSV, usecols=["name", "salt_composition"], low_memory=False).dropna()
    df = df[df["name"].str.len().between(6, 28)]
    sample = df.sample(n=min(max_n, len(df)), random_state=42)
    extra = []
    import re
    for r in sample.itertuples(index=False):
        name = str(r.name).strip()
        salt = str(r.salt_composition).strip()
        m = re.search(r"(\d+(?:\.\d+)?\s*(?:mg|mcg|ml|g|iu))", name, re.IGNORECASE)
        if not m:
            m = re.search(r"\(([^)]+)\)", salt)
        strength = m.group(1).strip() if m else "1 tab"
        clean_brand = re.sub(r"\b(Tablet|Capsule|Syrup|Injection|Oral|Suspension)\b", "", name, flags=re.IGNORECASE).strip()
        clean_brand = re.sub(r"\s+", " ", clean_brand)
        prefix = "Tab."
        if "capsule" in name.lower():
            prefix = "Cap."
        elif "syrup" in name.lower():
            prefix = "Syp."
        elif "injection" in name.lower():
            prefix = "Inj."
        clean_salt = re.sub(r"\([^)]*\)", "", salt).strip()
        clean_salt = re.sub(r"\s+", " ", clean_salt)
        if clean_brand and clean_salt:
            extra.append((prefix, clean_brand, clean_salt, strength, False))
    return extra


EXTRA_DRUGS: List[Tuple[str, str, str, str, bool]] = []


def _init_worker(extra_drugs):
    global EXTRA_DRUGS
    EXTRA_DRUGS = extra_drugs


def _load_font(path: str, size: int):
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()


def generate_one(idx: int) -> Dict[str, Any]:
    rng = random.Random(10000 + idx)
    W, H = rng.choice([(900, 1200), (960, 1280), (850, 1150)])
    paper_rgb = rng.choice(PAPER_COLORS)
    img = Image.new("RGB", (W, H), paper_rgb)
    draw = ImageDraw.Draw(img)

    # Optional faint ruled lines
    if rng.random() < 0.35:
        for y in range(260, H - 100, rng.choice([46, 52, 58])):
            draw.line([(45, y), (W - 45, y)], fill=(224, 230, 238), width=1)

    # Clinic Letterhead
    clinic = rng.choice(CLINICS)
    hdr_font_b = _load_font(HEADER_FONTS[0], rng.randint(24, 29))
    hdr_font_m = _load_font(HEADER_FONTS[-1], rng.randint(15, 18))
    hdr_font_s = _load_font(HEADER_FONTS[-1], rng.randint(13, 15))
    hdr_color = rng.choice([(16, 54, 108), (110, 24, 34), (20, 78, 62), (30, 35, 45)])

    draw.text((55, 32), clinic[0], fill=hdr_color, font=hdr_font_b)
    draw.text((55, 68), clinic[1], fill=(35, 35, 40), font=hdr_font_m)
    draw.text((55, 92), clinic[2], fill=(75, 75, 82), font=hdr_font_s)
    draw.text((55, 112), clinic[3], fill=(75, 75, 82), font=hdr_font_s)
    draw.line([(45, 142), (W - 45, 142)], fill=hdr_color, width=3)
    draw.line([(45, 148), (W - 45, 148)], fill=hdr_color, width=1)

    # Pick doctor's handwriting font & ink color
    hw_font_path = rng.choice(HANDWRITING_FONTS)
    hw_size = rng.randint(24, 31)
    hw_font = _load_font(hw_font_path, hw_size)
    hw_font_sm = _load_font(hw_font_path, max(19, hw_size - 5))
    rx_font = _load_font(hw_font_path, rng.randint(44, 56))
    ink = rng.choice(INK_COLORS)

    # Patient Info + Date + Vitals
    pat_name, pat_age = rng.choice(PATIENTS)
    day = rng.randint(1, 28)
    month = rng.randint(1, 12)
    year = rng.choice([2024, 2025, 2026])
    date_str = f"{day:02d}/{month:02d}/{year}"

    draw.text((55, 162), f"Name: {pat_name}", fill=ink, font=hw_font_sm)
    draw.text((W - 310, 162), f"Age/Sex: {pat_age}", fill=ink, font=hw_font_sm)
    draw.text((W - 310, 198), f"Date: {date_str}", fill=ink, font=hw_font_sm)

    bp_sys = rng.randint(112, 158)
    bp_dia = rng.randint(72, 96)
    spo2 = rng.randint(95, 99)
    draw.text((55, 200), f"Vitals: BP {bp_sys}/{bp_dia} mmHg   SpO2 {spo2}%", fill=ink, font=hw_font_sm)
    draw.line([(45, 240), (W - 45, 240)], fill=(170, 175, 185), width=1)

    # Big Rx symbol
    draw.text((62, 255), "Rx", fill=ink, font=rx_font)

    # Pick 2 to 5 medications (80% from top OPD list, 20% from 253k catalog)
    n_meds = rng.randint(2, 5)
    pool = TOP_INDIAN_DRUGS.copy()
    rng.shuffle(pool)
    chosen = []
    for k in range(n_meds):
        if EXTRA_DRUGS and rng.random() < 0.22:
            chosen.append(rng.choice(EXTRA_DRUGS))
        else:
            chosen.append(pool[k % len(pool)])

    meds_gt = []
    y = 335
    for idx_m, (prefix, brand, salt, strength, is_high_risk) in enumerate(chosen, 1):
        freq_disp, freq_norm = rng.choice(FREQUENCIES)
        dur_disp, dur_norm = rng.choice(DURATIONS)

        # ~15% intentional missing dose so model learns NEVER to guess!
        omit_strength = rng.random() < 0.16
        # Avoid duplicating strength if brand already contains numbers like "625" or "GP2"
        brand_has_num = any(ch.isdigit() for ch in brand)

        if omit_strength and not brand_has_num:
            shown_drug = f"{prefix} {brand}"
            gt_strength = None
        else:
            if brand_has_num:
                shown_drug = f"{prefix} {brand}"
            else:
                shown_drug = f"{prefix} {brand} {strength}"
            gt_strength = strength

        # Slight messy spacing/jitter per line
        x_jitter = rng.randint(68, 92)
        line1 = f"{idx_m}) {shown_drug}"
        line2 = f"      {freq_disp}   {dur_disp}"

        draw.text((x_jitter, y), line1, fill=ink, font=hw_font)
        # Optional sloppy underline under brand name
        if rng.random() < 0.35:
            draw.line([(x_jitter + 35, y + hw_size + 4), (x_jitter + 230, y + hw_size + rng.randint(2, 6))], fill=ink, width=1)
        draw.text((x_jitter + rng.randint(15, 40), y + hw_size + 10), line2, fill=ink, font=hw_font_sm)

        meds_gt.append({
            "drug_name": brand,
            "generic_salt": salt,
            "strength": gt_strength,
            "frequency": freq_norm,
            "duration": dur_norm,
            "confidence": 1.0,
        })
        y += rng.randint(105, 130)
        if y > H - 230:
            break

    # Follow-up note & squiggly signature
    fu_days = rng.choice([5, 7, 14, 30])
    draw.text((68, H - 185), f"Review after {fu_days} days with reports.", fill=ink, font=hw_font_sm)

    # Squiggly doctor signature
    sig_x, sig_y = W - 260, H - 125
    pts = []
    for t in range(18):
        px = sig_x + t * rng.randint(7, 11)
        py = sig_y + int(math.sin(t * 1.1) * rng.randint(8, 22)) + rng.randint(-6, 6)
        pts.append((px, py))
    draw.line(pts, fill=ink, width=2)
    draw.text((W - 250, H - 82), clinic[1].split(",")[0], fill=(70, 70, 78), font=hdr_font_s)

    # Realistic camera/scan augmentations using NumPy
    arr = np.array(img, dtype=np.float32)

    # 1. Subtle lighting gradient / phone shadow
    if rng.random() < 0.75:
        gx = np.linspace(rng.uniform(0.86, 1.0), rng.uniform(0.86, 1.0), W)
        gy = np.linspace(rng.uniform(0.88, 1.0), rng.uniform(0.84, 1.0), H)
        grad = np.outer(gy, gx)[:, :, None]
        arr = np.clip(arr * grad, 0, 255)

    # 2. Paper grain / sensor noise
    noise_sigma = rng.uniform(2.0, 6.5)
    np_rng = np.random.default_rng(10000 + idx)
    noise = np_rng.normal(0, noise_sigma, arr.shape)
    arr = np.clip(arr + noise, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr)

    # 3. Slight camera skew/rotation
    angle = rng.uniform(-3.2, 3.2)
    img = img.rotate(angle, resample=Image.BICUBIC, fillcolor=paper_rgb)

    # 4. Occasional mild focus blur
    if rng.random() < 0.25:
        img = img.filter(ImageFilter.GaussianBlur(radius=rng.uniform(0.4, 0.9)))

    img_path = IMG_DIR / f"syn_rx_{idx:04d}.jpg"
    lbl_path = LBL_DIR / f"syn_rx_{idx:04d}.json"
    img.save(img_path, format="JPEG", quality=rng.randint(68, 90))

    gt = {
        "id": f"syn_rx_{idx:04d}",
        "image_path": str(img_path),
        "source": "synthetic_indian_rx",
        "medications": meds_gt,
    }
    lbl_path.write_text(json.dumps(gt, indent=2))
    return gt


def main(count: int = 2000, start: int = 0):
    IMG_DIR.mkdir(parents=True, exist_ok=True)
    LBL_DIR.mkdir(parents=True, exist_ok=True)
    extra = load_extra_indian_drugs(300)
    print(f"Generating {count} synthetic Indian handwritten prescriptions using {len(HANDWRITING_FONTS)} fonts & {len(TOP_INDIAN_DRUGS)+len(extra)} Indian drugs...")
    workers = min(8, os.cpu_count() or 4)
    all_meta = []
    with ProcessPoolExecutor(max_workers=workers, initializer=_init_worker, initargs=(extra,)) as ex:
        for i, rec in enumerate(ex.map(generate_one, range(start, count)), 1):
            all_meta.append(rec)
            if i % 500 == 0 or i == count:
                print(f"  Generated {i}/{count} images...")
    (OUT_DIR / "manifest.jsonl").write_text("\n".join(json.dumps(r) for r in all_meta) + "\n")
    null_doses = sum(1 for r in all_meta for m in r["medications"] if m["strength"] is None)
    total_meds = sum(len(r["medications"]) for r in all_meta)
    print(f"DONE! {len(all_meta)} images in {IMG_DIR}")
    print(f"Total medication lines: {total_meds:,} | Intentional missing doses (strength=null): {null_doses:,} ({null_doses/total_meds*100:.1f}%)")


if __name__ == "__main__":
    main(2000)
