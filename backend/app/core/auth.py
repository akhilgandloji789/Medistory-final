from dataclasses import dataclass
from functools import lru_cache
from typing import Optional

import jwt
from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import PyJWKClient
from supabase import Client, create_client

from app.core.config import Settings, get_settings
from app.core.security import AppError

bearer_scheme = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class AuthenticatedUser:
    id: str
    email: str
    role: str
    full_name: str
    specialty: Optional[str]
    is_active: bool


@lru_cache(maxsize=1)
def get_supabase_admin() -> Client:
    settings = get_settings()
    return create_client(settings.SUPABASE_URL, settings.SUPABASE_SERVICE_ROLE_KEY)


@lru_cache(maxsize=1)
def _get_jwks_client() -> PyJWKClient:
    settings = get_settings()
    return PyJWKClient(settings.jwks_url, cache_keys=True, lifespan=3600)


@lru_cache(maxsize=1)
def _get_firebase_jwks_client() -> PyJWKClient:
    return PyJWKClient(
        "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com",
        cache_keys=True,
        lifespan=3600,
    )


def verify_firebase_token(token: str, settings: Settings) -> dict:
    """Verify Firebase Authentication ID Token (Google Sign-In / Email) via Google RS256 JWKS."""
    project_id = settings.FIREBASE_PROJECT_ID
    issuer = f"https://securetoken.google.com/{project_id}"
    try:
        signing_key = _get_firebase_jwks_client().get_signing_key_from_jwt(token)
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],
            audience=project_id,
            issuer=issuer,
        )
        claims["provider"] = "firebase"
        return claims
    except jwt.ExpiredSignatureError as exc:
        raise AppError(401, "TOKEN_EXPIRED", "Session expired. Please sign in again.") from exc
    except jwt.PyJWTError as exc:
        raise AppError(401, "UNAUTHORIZED", "Invalid Firebase authentication token") from exc


def verify_supabase_token(token: str, settings: Settings) -> dict:
    """Verify Supabase JWT using JWKS (ES256/RS256), legacy HS256 secret, or auth.get_user fallback."""
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise AppError(401, "UNAUTHORIZED", "Invalid authentication token") from exc

    alg = header.get("alg", "")
    issuer = f"{settings.SUPABASE_URL.rstrip('/')}/auth/v1"

    try:
        if alg in ("ES256", "RS256"):
            signing_key = _get_jwks_client().get_signing_key_from_jwt(token)
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=[alg],
                audience="authenticated",
                issuer=issuer,
            )
            claims["provider"] = "supabase"
            return claims
        if alg == "HS256" and settings.SUPABASE_JWT_SECRET:
            claims = jwt.decode(
                token,
                settings.SUPABASE_JWT_SECRET,
                algorithms=["HS256"],
                audience="authenticated",
                issuer=issuer,
            )
            claims["provider"] = "supabase"
            return claims
    except jwt.ExpiredSignatureError as exc:
        raise AppError(401, "TOKEN_EXPIRED", "Session expired. Please sign in again.") from exc
    except jwt.PyJWTError:
        pass

    # Authoritative fallback when token uses another signing setup
    sb = get_supabase_admin()
    try:
        user_resp = sb.auth.get_user(token)
        if not user_resp or not user_resp.user:
            raise AppError(401, "UNAUTHORIZED", "Invalid authentication token")
        return {"sub": user_resp.user.id, "email": user_resp.user.email or "", "provider": "supabase"}
    except AppError:
        raise
    except Exception as exc:
        raise AppError(401, "UNAUTHORIZED", "Authentication verification failed") from exc


def verify_auth_token(token: str, settings: Settings) -> dict:
    """Verify either a Firebase ID token (medistory-1) or a Supabase JWT."""
    try:
        unverified = jwt.decode(token, options={"verify_signature": False})
    except jwt.PyJWTError as exc:
        raise AppError(401, "UNAUTHORIZED", "Invalid authentication token") from exc

    firebase_issuer = f"https://securetoken.google.com/{settings.FIREBASE_PROJECT_ID}"
    if unverified.get("iss") == firebase_issuer:
        return verify_firebase_token(token, settings)
    return verify_supabase_token(token, settings)


def ensure_supabase_auth_uuid(email: str, full_name: str = "") -> str:
    """Find or provision a Supabase auth.users UUID matching an authenticated Firebase email."""
    sb = get_supabase_admin()
    clean_email = email.strip().lower()
    existing_prof = sb.table("profiles").select("id").ilike("email", clean_email).limit(1).execute()
    if existing_prof.data:
        return existing_prof.data[0]["id"]

    # Check auth.users in case profile wasn't synced yet
    for u in sb.auth.admin.list_users():
        if (getattr(u, "email", None) or "").strip().lower() == clean_email:
            return u.id

    created = sb.auth.admin.create_user(
        {
            "email": clean_email,
            "email_confirm": True,
            "user_metadata": {"full_name": full_name or clean_email.split("@")[0]},
        }
    )
    return created.user.id


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    settings: Settings = Depends(get_settings),
) -> AuthenticatedUser:
    """Authenticate caller (Firebase or Supabase JWT) and load authoritative role from Supabase profiles."""
    if not credentials or not credentials.credentials:
        raise AppError(401, "UNAUTHORIZED", "Authentication credentials required")

    claims = verify_auth_token(credentials.credentials, settings)
    sb = get_supabase_admin()

    if claims.get("provider") == "firebase":
        email = (claims.get("email") or "").strip().lower()
        if not email:
            raise AppError(401, "UNAUTHORIZED", "Firebase token missing verified email")
        resp = (
            sb.table("profiles")
            .select("id, role, full_name, email, specialty, is_active")
            .ilike("email", email)
            .limit(1)
            .execute()
        )
    else:
        user_id = claims.get("sub")
        if not user_id:
            raise AppError(401, "UNAUTHORIZED", "Invalid authentication subject")
        resp = (
            sb.table("profiles")
            .select("id, role, full_name, email, specialty, is_active")
            .eq("id", user_id)
            .limit(1)
            .execute()
        )

    rows = resp.data or []
    if not rows:
        raise AppError(403, "PROFILE_NOT_FOUND", "User profile is not provisioned")

    profile = rows[0]
    if not profile.get("is_active", False):
        raise AppError(403, "ACCOUNT_DISABLED", "Account is disabled")

    return AuthenticatedUser(
        id=profile["id"],
        email=profile.get("email") or claims.get("email") or "",
        role=profile["role"],
        full_name=profile.get("full_name") or "",
        specialty=profile.get("specialty"),
        is_active=bool(profile.get("is_active")),
    )


def require_role(*allowed_roles: str):
    """Dependency factory ensuring caller holds one of the allowed backend roles."""

    def _checker(user: AuthenticatedUser = Depends(get_current_user)) -> AuthenticatedUser:
        if user.role not in allowed_roles:
            raise AppError(403, "FORBIDDEN", "You do not have permission for this action")
        return user

    return _checker
