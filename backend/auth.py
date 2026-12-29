"""
Production authentication & RBAC helpers for Clinic OS v2.0.
Uses pwdlib (Argon2id) for password hashing and PyJWT (HS256) for access/refresh tokens.
"""

import json
import os
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Optional

import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from psycopg2.extras import RealDictCursor
from pwdlib import PasswordHash
from pwdlib.exceptions import UnknownHashError

from backend.db import get_conn

load_dotenv()

JWT_ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = int(os.getenv("ACCESS_TOKEN_MINUTES", "480"))  # 8 hours
REFRESH_TOKEN_DAYS = int(os.getenv("REFRESH_TOKEN_DAYS", "7"))

password_hasher = PasswordHash.recommended()
bearer_scheme = HTTPBearer(auto_error=False)

_USER_CACHE = {}
_USER_CACHE_TTL = int(os.getenv("USER_CACHE_TTL_SECONDS", "30"))


def _get_jwt_secret() -> str:
    secret = os.getenv("JWT_SECRET", "").strip()
    if not secret:
        raise RuntimeError(
            "JWT_SECRET environment variable is missing. Set it in .env and Vercel Environment Variables."
        )
    return secret


def hash_password(plain_password: str) -> str:
    return password_hasher.hash(plain_password)


def verify_password(plain_password: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash or not plain_password:
        return False
    try:
        return password_hasher.verify(plain_password, stored_hash)
    except (UnknownHashError, ValueError, TypeError):
        return False


def is_argon2_hash(stored_hash: Optional[str]) -> bool:
    return bool(stored_hash) and stored_hash.startswith("$argon2")


def _create_token(payload: dict[str, Any], expires_delta: timedelta, token_type: str) -> str:
    now = datetime.now(timezone.utc)
    claims = {
        **payload,
        "type": token_type,
        "iat": int(now.timestamp()),
        "exp": int((now + expires_delta).timestamp()),
    }
    return jwt.encode(claims, _get_jwt_secret(), algorithm=JWT_ALGORITHM)


def create_access_token(user: dict[str, Any]) -> str:
    return _create_token(
        {
            "sub": str(user["user_id"]),
            "role": user["role"],
            "email": user["email"],
            "name": user["full_name"],
        },
        timedelta(minutes=ACCESS_TOKEN_MINUTES),
        token_type="access",
    )


def create_refresh_token(user: dict[str, Any]) -> str:
    return _create_token(
        {"sub": str(user["user_id"]), "role": user["role"]},
        timedelta(days=REFRESH_TOKEN_DAYS),
        token_type="refresh",
    )


def decode_token(token: str, expected_type: str = "access") -> dict[str, Any]:
    try:
        claims = jwt.decode(token, _get_jwt_secret(), algorithms=[JWT_ALGORITHM])
    except jwt.ExpiredSignatureError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please sign in again.",
        )
    except jwt.InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        )

    if claims.get("type") != expected_type or not claims.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token type.",
        )
    return claims


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
) -> dict[str, Any]:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    claims = decode_token(credentials.credentials, expected_type="access")
    try:
        user_id = int(claims["sub"])
    except (ValueError, TypeError):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid user identifier in token.",
        )

    now_mono = time.monotonic()
    cached = _USER_CACHE.get(user_id)
    if cached and (now_mono - cached[0]) < _USER_CACHE_TTL:
        return cached[1]

    with get_conn() as conn:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            cur.execute(
                """
                SELECT user_id, full_name, email, role, is_active
                FROM users
                WHERE user_id = %s
                """,
                (user_id,),
            )
            user = cur.fetchone()

    if not user or not user["is_active"]:
        _USER_CACHE.pop(user_id, None)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Account not found or deactivated.",
        )
    user_dict = dict(user)
    _USER_CACHE[user_id] = (now_mono, user_dict)
    return user_dict


def require_roles(*allowed_roles: str) -> Callable:
    def _checker(user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
        if user["role"] not in allowed_roles:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied. Allowed roles: {', '.join(allowed_roles)}.",
            )
        return user

    return _checker


def write_audit_log(
    cur,
    actor_user_id: Optional[int],
    entity_type: str,
    entity_id: Any,
    action: str,
    old_data: Optional[dict[str, Any]] = None,
    new_data: Optional[dict[str, Any]] = None,
) -> None:
    cur.execute(
        """
        INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, old_data, new_data)
        VALUES (%s, %s, %s, %s, %s::jsonb, %s::jsonb)
        """,
        (
            actor_user_id,
            entity_type,
            str(entity_id) if entity_id is not None else None,
            action,
            json.dumps(old_data, default=str) if old_data is not None else None,
            json.dumps(new_data, default=str) if new_data is not None else None,
        ),
    )
