import os
import sys
from pathlib import Path

PIPELINE_BACKEND = Path(__file__).resolve().parents[1] / "backend"
if str(PIPELINE_BACKEND) not in sys.path:
    sys.path.insert(0, str(PIPELINE_BACKEND))

os.environ.setdefault("ELEVENLABS_API_KEY", "")
os.environ.setdefault("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")
