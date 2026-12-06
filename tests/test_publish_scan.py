"""Publication scan: tracked files must not carry credentials.

Patterns are described, not printed, so this file does not contain a secret shape
that would then match itself.
"""
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# Env placeholders are fine; a value assigned next to a secret name is not.
PATTERNS = {
    'private key block': re.compile(r'-{5}BEGIN [A-Z ]*PRIVATE KEY-{5}'),
    'cloud access key id': re.compile(r'AKIA[0-9A-Z]{16}'),
    'google oauth client secret': re.compile(r'GOCSPX-[A-Za-z0-9_-]{10,}'),
    'secret assigned a literal': re.compile(
        r'(PASSWORD|API_KEY|SECRET|TOKEN)\s*[:=]\s*["\']?(?!\$\{?)[A-Za-z0-9/+_-]{16,}'),
}
ALLOWED = {'.env.example'}


def tracked() -> list[str]:
    result = subprocess.run(('git', 'ls-files'), cwd=ROOT, capture_output=True, text=True)
    if result.returncode != 0:
        raise unittest.SkipTest('not a git checkout')
    return result.stdout.splitlines()


@unittest.skipUnless(os.path.isdir(os.path.join(ROOT, '.git')), 'not a git checkout')
class PublishScan(unittest.TestCase):
    def test_no_credential_shapes_in_tracked_files(self):
        hits: list[str] = []
        for path in tracked():
            if path in ALLOWED:
                continue
            try:
                with open(os.path.join(ROOT, path), encoding='utf-8', errors='ignore') as handle:
                    text = handle.read()
            except OSError:
                continue
            for label, pattern in PATTERNS.items():
                if pattern.search(text):
                    hits.append(f'{path}: {label}')
        self.assertEqual(hits, [], 'credential-shaped text in tracked files')

    def test_env_file_is_not_tracked(self):
        self.assertNotIn('.env', tracked())


if __name__ == '__main__':
    unittest.main()
