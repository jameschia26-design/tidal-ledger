import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from auth_primitives import new_session_token, session_token_hash, session_valid


class SessionTests(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 1, 1, tzinfo=timezone.utc)
        self.token, self.digest = new_session_token()

    def valid(self, token=None, digest=None, issued=None, expires=None, now=None, **kwargs):
        return session_valid(
            self.token if token is None else token,
            self.digest if digest is None else digest,
            self.now if issued is None else issued,
            self.now + timedelta(hours=12) if expires is None else expires,
            self.now if now is None else now,
            revoked=kwargs.get('revoked', False), user_enabled=kwargs.get('user_enabled', True))

    def test_random_tokens_and_hash(self):
        token2, digest2 = new_session_token()
        self.assertNotEqual(self.token, token2)
        self.assertNotEqual(self.digest, digest2)
        self.assertEqual(len(self.digest), 32)
        self.assertNotIn(self.token.encode(), self.digest)
        self.assertEqual(session_token_hash(self.token), self.digest)
        with patch('auth_primitives.secrets.token_bytes', side_effect=OSError('no entropy')):
            with self.assertRaises(OSError):
                new_session_token()

    def test_invalid_tokens(self):
        for token in ('', self.token + '=', '!' * 43, 'A' * 42 + 'B', 'é' * 43, None):
            with self.subTest(token=token), self.assertRaises(ValueError):
                session_token_hash(token)
        self.assertFalse(self.valid(token='x'))
        self.assertFalse(self.valid(digest=b'x' * 32))
        self.assertFalse(self.valid(digest=b''))

    def test_expiry_and_revocation(self):
        self.assertTrue(self.valid())
        self.assertTrue(self.valid(now=self.now + timedelta(hours=12, microseconds=-1)))
        self.assertFalse(self.valid(now=self.now + timedelta(hours=12)))
        self.assertFalse(self.valid(now=self.now - timedelta(microseconds=1)))
        self.assertFalse(self.valid(expires=self.now + timedelta(hours=12, microseconds=1)))
        self.assertFalse(self.valid(expires=self.now))
        self.assertFalse(self.valid(revoked=True))
        self.assertFalse(self.valid(user_enabled=False))
        self.assertFalse(self.valid(revoked=None))
        self.assertFalse(self.valid(issued=self.now.replace(tzinfo=None)))


if __name__ == '__main__':
    unittest.main()
