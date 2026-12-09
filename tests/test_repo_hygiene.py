"""Repository hygiene guards for publication.

Synthetic checks only: the test looks for the patterns that must never be tracked,
and never prints file contents. Skipped outside a git checkout.
"""
import os
import shutil
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

FORBIDDEN_TRACKED = ('public/seed', 'seed.local.json', '.ptb')


def git(*args: str) -> str:
    result = subprocess.run(('git', *args), cwd=ROOT, capture_output=True, text=True)
    if result.returncode != 0:
        raise unittest.SkipTest(f'git {args[0]} unavailable: {result.stderr.strip()[:80]}')
    return result.stdout


@unittest.skipUnless(shutil.which('git') and os.path.isdir(os.path.join(ROOT, '.git')), 'not a git checkout')
class RepoHygiene(unittest.TestCase):
    def test_no_seed_or_backup_files_are_tracked(self):
        tracked = git('ls-files').splitlines()
        offenders = [path for path in tracked if any(bad in path for bad in FORBIDDEN_TRACKED)]
        self.assertEqual(offenders, [], 'seed or backup files are tracked; remove them before publishing')

    def test_seed_paths_are_gitignored(self):
        for path in ('public/seed.local.json', 'public/seed-anything.json'):
            # check-ignore exits 1 when the path is not ignored; capture that as a failure.
            result = subprocess.run(('git', 'check-ignore', '-q', path), cwd=ROOT)
            self.assertEqual(result.returncode, 0, f'{path} is not ignored')

    def test_no_company_name_in_tracked_text(self):
        # Split so this file does not trip its own check; the importer writes the real
        # company name only into the ignored seed file.
        # The real company name stays out of the repository; it is supplied from an
        # ignored file when the check runs on a machine that holds the backup.
        marker = os.path.join(os.path.dirname(__file__), 'company-name.local')
        if not os.path.exists(marker):
            self.skipTest('company-name.local is not present on this machine')
        with open(marker, encoding='utf-8') as f:
            needle = f.read().strip()
        result = subprocess.run(
            ('git', 'grep', '-I', '-i', '-l', '-e', needle, '--', '.'),
            cwd=ROOT, capture_output=True, text=True,
        )
        self.assertEqual(result.stdout.strip(), '', 'a tracked file names the real company')


if __name__ == '__main__':
    unittest.main()
