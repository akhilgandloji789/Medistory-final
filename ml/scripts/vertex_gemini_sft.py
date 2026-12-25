#!/usr/bin/env python3
"""
Vertex AI Gemini Flash Supervised Fine-Tuning (SFT) Launcher for Medistory.

Uploads prepared prescription images and rewritten vertex_train.jsonl / vertex_val.jsonl
to Google Cloud Storage (GCS), launches a Gemini 2.5 Flash SFT job on Vertex AI,
polls until completion, and saves the tuned model endpoint resource name.

Prerequisites:
  pip install google-cloud-storage google-cloud-aiplatform
  gcloud auth application-default login   # or export GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json

Usage:
  python vertex_gemini_sft.py --project YOUR_GCP_PROJECT --bucket YOUR_GCS_BUCKET --location us-central1
  python vertex_gemini_sft.py --project demo --bucket demo --dry-run
"""
import argparse
import json
import time
from pathlib import Path

BASE_DIR = Path("/workspace/medistory-ml")
PREP_DIR = BASE_DIR / "prepared"


def rewrite_jsonl_for_bucket(src_jsonl: Path, dst_jsonl: Path, bucket: str, prefix: str = "medistory_rx/images") -> int:
    """Rewrite placeholder gs://YOUR_MEDISTORY_BUCKET/... URIs to the target GCS bucket."""
    lines = []
    with open(src_jsonl, encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            lines.append(line.replace("gs://YOUR_MEDISTORY_BUCKET/rx_images", f"gs://{bucket}/{prefix}"))
    dst_jsonl.write_text("".join(lines), encoding="utf-8")
    return len(lines)


def collect_referenced_images() -> list[Path]:
    paths = set()
    for split in ("train.jsonl", "val.jsonl"):
        p = PREP_DIR / split
        if not p.exists():
            continue
        with open(p, encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    rec = json.loads(line)
                    ip = Path(rec["image_path"])
                    if ip.exists():
                        paths.add(ip)
    return sorted(paths)


def upload_to_gcs(bucket_name: str, images: list[Path], train_jsonl: Path, val_jsonl: Path, prefix: str = "medistory_rx"):
    from google.cloud import storage

    client = storage.Client()
    bucket = client.bucket(bucket_name)

    print(f"Uploading {len(images)} prescription images to gs://{bucket_name}/{prefix}/images/ ...")
    for idx, img_path in enumerate(images, 1):
        blob = bucket.blob(f"{prefix}/images/{img_path.name}")
        if not blob.exists():
            blob.upload_from_filename(str(img_path), content_type="image/jpeg")
        if idx % 250 == 0 or idx == len(images):
            print(f"  Uploaded {idx}/{len(images)} images...")

    train_uri = f"gs://{bucket_name}/{prefix}/vertex_train.jsonl"
    val_uri = f"gs://{bucket_name}/{prefix}/vertex_val.jsonl"
    bucket.blob(f"{prefix}/vertex_train.jsonl").upload_from_filename(str(train_jsonl), content_type="application/jsonl")
    bucket.blob(f"{prefix}/vertex_val.jsonl").upload_from_filename(str(val_jsonl), content_type="application/jsonl")
    print(f"Uploaded JSONLs: {train_uri} | {val_uri}")
    return train_uri, val_uri


def launch_vertex_sft(project: str, location: str, train_uri: str, val_uri: str, source_model: str, epochs: int):
    import vertexai
    from vertexai.tuning import sft

    vertexai.init(project=project, location=location)
    print(f"Launching Vertex AI SFT job on {source_model} (epochs={epochs})...")
    sft_job = sft.train(
        source_model=source_model,
        train_dataset=train_uri,
        validation_dataset=val_uri,
        epochs=epochs,
        adapter_size=4,
        learning_rate_multiplier=1.0,
        tuned_model_display_name="medistory-indian-rx-v1",
    )
    print("Job resource:", sft_job.resource_name)

    while not sft_job.has_ended:
        time.sleep(60)
        sft_job.refresh()
        print("  Status:", sft_job.state)

    if sft_job.has_succeeded:
        result = {
            "tuned_model_name": sft_job.tuned_model_name,
            "tuned_model_endpoint_name": sft_job.tuned_model_endpoint_name,
            "experiment": sft_job.experiment,
        }
        out = PREP_DIR / "vertex_sft_result.json"
        out.write_text(json.dumps(result, indent=2))
        print("SFT SUCCEEDED! Saved endpoint info to", out)
        print(json.dumps(result, indent=2))
    else:
        raise RuntimeError(f"Vertex AI SFT job failed: {sft_job.error}")


def main():
    ap = argparse.ArgumentParser(description="Launch Vertex AI Gemini Flash SFT for Medistory")
    ap.add_argument("--project", required=True, help="GCP Project ID")
    ap.add_argument("--bucket", required=True, help="GCS Bucket name (without gs://)")
    ap.add_argument("--location", default="us-central1", help="Vertex AI region")
    ap.add_argument("--model", default="gemini-2.5-flash", help="Base Gemini model for SFT")
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--dry-run", action="store_true", help="Validate local files & rewrite JSONLs without uploading")
    args = ap.parse_args()

    images = collect_referenced_images()
    tmp_train = PREP_DIR / "vertex_train_ready.jsonl"
    tmp_val = PREP_DIR / "vertex_val_ready.jsonl"
    n_train = rewrite_jsonl_for_bucket(PREP_DIR / "vertex_train.jsonl", tmp_train, args.bucket)
    n_val = rewrite_jsonl_for_bucket(PREP_DIR / "vertex_val.jsonl", tmp_val, args.bucket)

    print(f"Prepared Vertex SFT payload: {len(images)} images | {n_train} train rows | {n_val} val rows")
    if args.dry_run:
        print("DRY RUN OK — no cloud calls made. Pass real --project and --bucket without --dry-run to launch.")
        return

    train_uri, val_uri = upload_to_gcs(args.bucket, images, tmp_train, tmp_val)
    launch_vertex_sft(args.project, args.location, train_uri, val_uri, args.model, args.epochs)


if __name__ == "__main__":
    main()
