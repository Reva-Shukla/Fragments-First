from collections import OrderedDict, deque
from math import ceil
from threading import Lock
from time import monotonic

from fastapi import Depends, HTTPException, Request

from app.core.security import get_current_user
from app.models.user import User


class WindowLimit:
    """Bounded per-worker sliding window. The proxy provides distributed limits."""

    def __init__(self, maximum: int, seconds: int = 60, capacity: int = 4096):
        self.maximum = maximum
        self.seconds = seconds
        self.capacity = capacity
        self.buckets = OrderedDict()
        self.lock = Lock()

    def check(self, key: str) -> None:
        with self.lock:
            now = monotonic()
            while self.buckets:
                oldest = next(iter(self.buckets.values()))
                if oldest[-1] > now - self.seconds:
                    break
                self.buckets.popitem(last=False)

            hits = self.buckets.get(key)
            if hits is None:
                if len(self.buckets) >= self.capacity:
                    raise HTTPException(429, "Too many requests. Try again shortly.", headers={"Retry-After": str(self.seconds)})
                hits = self.buckets[key] = deque()
            while hits and hits[0] <= now - self.seconds:
                hits.popleft()
            if len(hits) >= self.maximum:
                retry_after = ceil(hits[0] + self.seconds - now)
                raise HTTPException(429, "Too many requests. Try again shortly.", headers={"Retry-After": str(retry_after)})
            hits.append(now)
            self.buckets.move_to_end(key)


auth_limit = WindowLimit(60)
processing_limit = WindowLimit(20)
public_demo_start_limit = WindowLimit(4)
public_demo_request_limit = WindowLimit(120)


def limit_auth(request: Request) -> None:
    auth_limit.check(request.client.host if request.client else "unknown")


def limit_processing(current_user: User = Depends(get_current_user)) -> User:
    processing_limit.check(str(current_user.id))
    return current_user
