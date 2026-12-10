"""Card 322: written checks, the register and reconciliations survive reopen.

Drives the built app against the same in-memory company API stand-in used by
test_persistence.py. The harness is borrowed so the two files cannot drift.
Synthetic data only; skipped without dist/ or Playwright.
"""
import json
import os
import time
import unittest

import test_persistence as persistence
from test_persistence import DIST, seed_doc

try:
    from playwright.sync_api import sync_playwright
except ImportError:  # pragma: no cover
    sync_playwright = None


def company():
    doc = seed_doc([
        {'id': '1000', 'desc': 'Synthetic Cash', 'type': 'Cash'},
        {'id': '6500', 'desc': 'Synthetic Expense', 'type': 'Expense'},
        {'id': '4000', 'desc': 'Synthetic Sales', 'type': 'Income'},
    ])
    doc['entries'] = [{
        'key': 'funding', 'date': '2026-12-05', 'ref': 'JE-1', 'memo': 'Synthetic funding', 'posted': True,
        'lines': [
            {'account': '1000', 'desc': 'Synthetic funding', 'debit': 250, 'credit': 0},
            {'account': '4000', 'desc': 'Synthetic funding', 'debit': 0, 'credit': 250},
        ],
    }]
    return doc


def add_check(doc):
    doc.setdefault('records', {})['bank.checks'] = [{
        'id': 'check:1000:103', 'account': '1000', 'number': '103', 'date': '2026-12-05',
        'payee': 'Synthetic Vendor A', 'amount': 150.5, 'expense': '6500', 'memo': 'Synthetic memo',
    }]
    doc['entries'].append({
        'key': 'check:1000:103', 'date': '2026-12-05', 'ref': '103', 'memo': 'Check 103, Synthetic Vendor A',
        'posted': True, 'lines': [
            {'account': '6500', 'desc': 'Synthetic memo', 'debit': 150.5, 'credit': 0},
            {'account': '1000', 'desc': 'Check 103', 'debit': 0, 'credit': 150.5},
        ],
    })
    return doc


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class Card322Banking(unittest.TestCase):
    setUpClass = classmethod(persistence.Persistence.setUpClass.__func__)
    tearDownClass = classmethod(persistence.Persistence.tearDownClass.__func__)
    signed_in_page = persistence.Persistence.signed_in_page
    open_saved = persistence.Persistence.open_saved
    close_and_reopen = persistence.Persistence.close_and_reopen

    def wait_for(self, page, check, why, timeout=6):
        end = time.time() + timeout
        while time.time() < end:
            if check():
                return
            page.wait_for_timeout(50)
        self.fail(f'timed out waiting for {why}')

    def banking(self, page, tab):
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Write Checks…', exact=True).click()
        page.get_by_role('tab', name=tab, exact=True).click()
        page.wait_for_timeout(200)

    def test_check_posts_once_advances_and_survives_reopen(self):
        page, errors, store = self.signed_in_page(company())
        self.open_saved(page)
        self.banking(page, 'Write Checks')
        entry = page.locator('.entry-card').first
        self.assertEqual(entry.get_by_label('Check Number').input_value(), '103')
        entry.get_by_label('Pay to the Order of').fill('Synthetic Vendor A')
        entry.get_by_label('Check Amount').fill('150.50')
        entry.get_by_label('Memo').fill('Synthetic memo')
        entry.get_by_role('button', name='Save', exact=True).click()
        self.wait_for(page, lambda: store['doc'].get('records', {}).get('bank.checks'), 'the check to save')

        check = store['doc']['records']['bank.checks'][0]
        self.assertEqual(check['number'], '103')
        self.assertEqual(check['amount'], 150.5)
        rows = [e for e in store['doc']['entries'] if e.get('key') == 'check:1000:103']
        self.assertEqual(len(rows), 1, 'the check posts exactly once')
        self.assertEqual(rows[0]['lines'], [
            {'account': '6500', 'desc': 'Synthetic memo', 'debit': 150.5, 'credit': 0},
            {'account': '1000', 'desc': 'Check 103', 'debit': 0, 'credit': 150.5},
        ])
        self.assertEqual(errors, [])

        self.close_and_reopen(page)
        self.banking(page, 'Write Checks')
        self.assertEqual(page.locator('.entry-card').first.get_by_label('Check Number').input_value(), '104',
                         'the next number advances after reload, never reusing 103')
        self.assertEqual(len([e for e in store['doc']['entries'] if e.get('key') == 'check:1000:103']), 1,
                         'reopening did not post the check again')
        page.get_by_role('tab', name='Account Register', exact=True).click()
        page.wait_for_timeout(200)
        grid = page.locator('section[aria-label="Account Register"]').inner_text()
        self.assertIn('JE-1', grid, 'the posted cash line is in the register after reload')
        self.assertIn('103', grid)
        self.assertIn('150.50', grid)
        self.assertNotIn('No bank transactions', grid)

        page.close()

    def test_cleared_marks_and_statement_balance_survive_reopen(self):
        page, errors, store = self.signed_in_page(add_check(company()))
        self.open_saved(page)
        self.banking(page, 'Account Reconciliation')
        page.get_by_label('Statement Ending Balance').fill('1000')
        page.get_by_label('Clear 103', exact=True).check()
        page.get_by_role('button', name='OK', exact=True).click()
        self.wait_for(page, lambda: store['doc'].get('records', {}).get('bank.reconciliations'), 'the reconciliation to save')
        rec = store['doc']['records']['bank.reconciliations'][0]
        self.assertEqual(rec['account'], '1000')
        self.assertEqual(rec['endingCents'], 100000)
        self.assertIn('check:1000:103', rec['cleared'])

        self.close_and_reopen(page)
        self.banking(page, 'Account Reconciliation')
        self.assertEqual(page.get_by_label('Statement Ending Balance').input_value(), '1000.00')
        self.assertTrue(page.get_by_label('Unclear 103', exact=True).is_checked(), 'the clear mark survives reload')
        page.get_by_role('tab', name='Account Register', exact=True).click()
        page.wait_for_timeout(200)
        self.assertTrue(page.get_by_role('button', name='Unclear 103', exact=True).is_visible(),
                        'the register reads the stored clear mark')
        self.assertEqual(errors, [])
        page.close()

    def test_void_posts_a_reversal_and_keeps_the_check(self):
        page, errors, store = self.signed_in_page(add_check(company()))
        store['doc']['rev'] = 2
        self.open_saved(page)
        self.banking(page, 'Account Register')
        page.get_by_role('button', name='Void 103', exact=True).click()
        self.wait_for(page, lambda: any(e.get('key') == 'void-check:1000:103' for e in store['doc']['entries']),
                      'the void reversal to post')
        reversal = next(e for e in store['doc']['entries'] if e.get('key') == 'void-check:1000:103')
        self.assertEqual(reversal['lines'], [
            {'account': '6500', 'desc': 'Void Synthetic memo', 'debit': 0, 'credit': 150.5},
            {'account': '1000', 'desc': 'Void Check 103', 'debit': 150.5, 'credit': 0},
        ])
        checks = store['doc']['records']['bank.checks']
        self.assertEqual(len(checks), 1, 'the check is kept, not deleted')
        self.assertTrue(checks[0]['void'])
        grid = page.locator('section[aria-label="Account Register"]').inner_text()
        self.assertIn('Void', grid)
        self.assertEqual(errors, [])
        page.close()

    def test_opening_the_banking_screens_does_not_change_the_revision(self):
        page, errors, store = self.signed_in_page(company())
        self.open_saved(page)
        page.wait_for_timeout(700)
        rev = store['doc']['rev']
        puts = store['puts']
        self.banking(page, 'Account Register')
        page.get_by_role('tab', name='Account Reconciliation', exact=True).click()
        page.get_by_role('tab', name='Write Checks', exact=True).click()
        page.wait_for_timeout(900)
        self.assertEqual(store['doc']['rev'], rev, 'opening the screens must not save')
        self.assertEqual(store['puts'], puts, 'opening the screens must not PUT')
        self.assertEqual(errors, [])
        page.close()
