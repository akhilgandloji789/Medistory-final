#!/usr/bin/env python3
"""Download the Medistory model weights from the GitHub Release and unpack them.

  python scripts/setup_weights.py

Fetches from release v1.0.0 of akhilgandloji789/medistory-rx-model:
  medistory_qwen25_vl_lora_step457.zip       -> adapters/step457/adapter_model.safetensors (+ configs)
  medistory_qwen25_vl_lora_run2_ckpt300.zip  -> adapters/run2_ckpt300/adapter_model.safetensors (+ configs)
  formulary_index.pkl                        -> formulary/formulary_index.pkl

The repository is private, so a GitHub token with read access is needed. The script uses, in order:
  1. --local-dir DIR   (assets already downloaded by hand; no network)
  2. GITHUB_TOKEN or GH_TOKEN environment variable
  3. the GitHub CLI, if installed and logged in (gh auth token)
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

REPO = "akhilgandloji789/medistory-rx-model"
TAG = "v1.0.0"
ROOT = Path(__file__).resolve().parent.parent

ADAPTER_ZIPS = {
    "medistory_qwen25_vl_lora_step457.zip": ROOT / "adapters" / "step457",
    "medistory_qwen25_vl_lora_run2_ckpt300.zip": ROOT / "adapters" / "run2_ckpt300",
}
FORMULARY_ASSET = "formulary_index.pkl"
FORMULARY_DEST = ROOT / "formulary" / "formulary_index.pkl"
SKIP_IN_ZIP = {"optimizer.pt", "rng_state.pth", "scheduler.pt", "scaler.pt", "training_args.bin"}


def get_token() -> str | None:
    for var in ("GITHUB_TOKEN", "GH_TOKEN"):
        if os.environ.get(var):
            return os.environ[var].strip()
    if shutil.which("gh"):
        try:
            out = subprocess.run(["gh", "auth", "token"], capture_output=True, text=True, timeout=20)
            if out.returncode == 0 and out.stdout.strip():
                return out.stdout.strip()
        except Exception:
            pass
    return None


def api_get(url: str, token: str | None, accept: str) -> bytes:
    req = urllib.request.Request(url, headers={"Accept": accept, "User-Agent": "medistory-setup"})
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    with urllib.request.urlopen(req, timeout=600) as resp:
        return resp.read()


def list_assets(token: str | None) -> dict[str, dict]:
    url = f"https://api.github.com/repos/{REPO}/releases/tags/{TAG}"
    try:
        rel = json.loads(api_get(url, token, "application/vnd.github+json"))
    except urllib.error.HTTPError as e:
        if e.code in (401, 403, 404):
            raise SystemExit(
                f"Could not read release {TAG} of {REPO} (HTTP {e.code}).\n"
                "The repo is private: set GITHUB_TOKEN to a token with read access, "
                "or run 'gh auth login', then retry. You can also download the assets in a browser "
                "and run: python scripts/setup_weights.py --local-dir <folder-with-assets>"
            ) from e
        raise
    return {a["name"]: a for a in rel.get("assets", [])}


def download_asset(asset: dict, token: str | None, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    data = api_get(asset["url"], token, "application/octet-stream")
    dest.write_bytes(data)
    expected = asset.get("size")
    if expected is not None and dest.stat().st_size != expected:
        raise SystemExit(f"Size mismatch for {asset['name']}: got {dest.stat().st_size}, expected {expected}")
    print(f"  downloaded {asset['name']} ({dest.stat().st_size:,} bytes)")


def unpack_adapter(zip_path: Path, target: Path) -> None:
    target.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(zip_path) as zf:
        for info in zf.infolist():
            if info.is_dir():
                continue
            name = Path(info.filename).name
            if name in SKIP_IN_ZIP or name.startswith("."):
                continue
            with zf.open(info) as src, open(target / name, "wb") as dst:
                shutil.copyfileobj(src, dst)
    weights = target / "adapter_model.safetensors"
    if not weights.exists():
        raise SystemExit(f"{zip_path.name} did not contain adapter_model.safetensors")
    print(f"  unpacked -> {target} (weights {weights.stat().st_size:,} bytes)")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--local-dir", default=None, help="Folder that already contains the release assets")
    ap.add_argument("--force", action="store_true", help="Re-download even if files already exist")
    ap.add_argument("--skip-formulary", action="store_true")
    ap.add_argument("--only", choices=["step457", "run2_ckpt300"], default=None, help="Fetch only one adapter")
    ap.add_argument("--check", action="store_true", help="Only report which weight files are present; no download")
    args = ap.parse_args()

    if args.check:
        missing = []
        for zip_name, target in ADAPTER_ZIPS.items():
            weights = target / "adapter_model.safetensors"
            ok = weights.exists()
            print(f"{'present' if ok else 'missing'}: {weights}")
            if not ok:
                missing.append(str(weights))
        ok = FORMULARY_DEST.exists()
        print(f"{'present' if ok else 'missing'}: {FORMULARY_DEST}")
        if not ok:
            missing.append(str(FORMULARY_DEST))
        if missing:
            print("Run: python model/scripts/setup_weights.py  (from the repository root)")
            return 1
        print("All model weights are present.")
        return 0

    cache = ROOT / ".download_cache"
    token = None if args.local_dir else get_token()
    assets = {} if args.local_dir else list_assets(token)

    def obtain(name: str) -> Path:
        if args.local_dir:
            p = Path(args.local_dir) / name
            if not p.exists():
                raise SystemExit(f"Missing {p}")
            return p
        if name not in assets:
            raise SystemExit(f"Release {TAG} has no asset named {name}. Found: {sorted(assets)}")
        p = cache / name
        if args.force or not p.exists() or p.stat().st_size != assets[name].get("size"):
            download_asset(assets[name], token, p)
        return p

    for zip_name, target in ADAPTER_ZIPS.items():
        if args.only and not zip_name.endswith(f"{args.only}.zip"):
            continue
        weights = target / "adapter_model.safetensors"
        if weights.exists() and not args.force:
            print(f"Already present: {weights}")
            continue
        print(f"{zip_name}:")
        unpack_adapter(obtain(zip_name), target)

    if not args.skip_formulary:
        if FORMULARY_DEST.exists() and not args.force:
            print(f"Already present: {FORMULARY_DEST}")
        else:
            print(f"{FORMULARY_ASSET}:")
            src = obtain(FORMULARY_ASSET)
            FORMULARY_DEST.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, FORMULARY_DEST)
            print(f"  saved -> {FORMULARY_DEST} ({FORMULARY_DEST.stat().st_size:,} bytes)")

    print("Setup complete.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
