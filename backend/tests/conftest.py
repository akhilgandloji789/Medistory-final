import os
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
PIPELINE_BACKEND = REPO_ROOT / "voice_pipeline" / "backend"
if str(PIPELINE_BACKEND) not in sys.path:
    sys.path.insert(0, str(PIPELINE_BACKEND))

# Allow unit/TestClient collection when live Supabase/Gemini secrets are absent.
os.environ.setdefault("SUPABASE_URL", "https://example.supabase.co")
os.environ.setdefault("SUPABASE_ANON_KEY", "test-anon-key")
os.environ.setdefault("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key")
os.environ.setdefault("GEMINI_API_KEY", "test-gemini-key")
os.environ.setdefault("FIREBASE_PROJECT_ID", "medistory-1")
