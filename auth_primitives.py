"""Offline session primitives only; this module does not authenticate users.

Callers must persist records securely and atomically, check current user status,
revoke sessions on logout and credential changes, and enforce the auth contract.
"""

import base64
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta

SESSION_TTL = timedelta(hours=12)
_TOKEN = re.compile(r"[A-Za-z0-9_-]{43}\Z", re.ASCII)


def new_session_token():
    """Return a 256-bit bearer token and its SHA-256 digest for storage."""
    token = base64.urlsafe_b64encode(secrets.token_bytes(32)).rstrip(b"=").decode("ascii")
    return token, session_token_hash(token)


def session_token_hash(token):
    """Hash a canonical token; reject malformed or non-canonical encodings."""
    if not isinstance(token, str) or not _TOKEN.fullmatch(token):
        raise ValueError("invalid session token")
    raw = base64.urlsafe_b64decode(token + "=")
    if base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii") != token:
        raise ValueError("invalid session token")
    return hashlib.sha256(token.encode("ascii")).digest()


def session_valid(token, stored_hash, issued_at, expires_at, now, *, revoked, user_enabled):
    """Check one already-loaded record. Storage failures must be handled as denial."""
    try:
        digest = session_token_hash(token)
        if not isinstance(stored_hash, bytes) or len(stored_hash) != 32:
            return False
        if revoked is not False or user_enabled is not True:
            return False
        dates = (issued_at, expires_at, now)
        if not all(isinstance(d, datetime) and d.utcoffset() == timedelta(0) for d in dates):
            return False
        return (issued_at <= now < expires_at <= issued_at + SESSION_TTL
                and hmac.compare_digest(digest, stored_hash))
    except (ValueError, TypeError, OverflowError):
        return False
