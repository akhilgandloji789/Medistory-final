from collections import defaultdict, deque
import threading
import time

from app.core.config import get_settings
from app.core.security import AppError


class SlidingWindowLimiter:
    """Thread-safe in-memory per-key sliding window rate limiter."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._events: dict[str, deque[float]] = defaultdict(deque)

    def check(self, key: str, max_requests: int, window_seconds: int) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        with self._lock:
            q = self._events[key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= max_requests:
                raise AppError(
                    429,
                    "RATE_LIMITED",
                    "Too many requests in this time window. Please wait and try again.",
                )
            q.append(now)


ai_rate_limiter = SlidingWindowLimiter()
share_rate_limiter = SlidingWindowLimiter()


def enforce_ai_user_limit(user_id: str) -> None:
    settings = get_settings()
    ai_rate_limiter.check(f"ai:{user_id}", settings.AI_USER_HOURLY_LIMIT, 3600)


def enforce_share_rate_limit(client_ip: str, token_prefix: str) -> None:
    share_rate_limiter.check(f"share:{client_ip}:{token_prefix}", 30, 300)
