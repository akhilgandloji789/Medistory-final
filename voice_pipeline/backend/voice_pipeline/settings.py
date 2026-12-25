from functools import lru_cache
import os


class VoicePipelineSettings:
    def __init__(self) -> None:
        self.ELEVENLABS_API_KEY = os.getenv("ELEVENLABS_API_KEY", "")
        self.ELEVENLABS_VOICE_ID = os.getenv("ELEVENLABS_VOICE_ID", "21m00Tcm4TlvDq8ikWAM")
        self.GEMINI_API_KEY = os.getenv("GEMINI_API_KEY", "")


@lru_cache(maxsize=1)
def get_settings() -> VoicePipelineSettings:
    return VoicePipelineSettings()
