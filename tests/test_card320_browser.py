"""Card 320: every field on a customer and a vendor maintenance window is saved,
comes back on reopen, and new invoices read the stored terms, address and credit
limit. Uses the in-memory company API stand-in from test_persistence, so the saved
document is what the screen actually sends. Synthetic data only; skipped without
dist/ or Playwright.
"""
import os
import unittest

import test_persistence as persistence
from test_persistence import DIST, seed_doc

try:
    from playwright.sync_api import sync_playwright  # noqa: F401
except ImportError:  # pragma: no cover
    sync_playwright = None


def company():
    doc = seed_doc(persistence.ACCOUNTS)
    doc['customers'] = [{'id': 'C1', 'name': 'Synthetic Customer', 'balance': 0}]
    doc['vendors'] = [{'id': 'V1', 'name': 'Synthetic Vendor', 'balance': 0}]
    return doc


@unittest.skipUnless(os.path.isdir(DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class Card320PartyDetails(unittest.TestCase):
    setUpClass = classmethod(persistence.Persistence.setUpClass.__func__)
    tearDownClass = classmethod(persistence.Persistence.tearDownClass.__func__)
    signed_in_page = persistence.Persistence.signed_in_page
    open_saved = persistence.Persistence.open_saved
    close_and_reopen = persistence.Persistence.close_and_reopen

    def module(self, page, module, tile):
        page.get_by_role('button', name=module).first.click()
        page.wait_for_timeout(250)
        page.locator('.tile', has_text=tile).first.click()
        page.wait_for_timeout(300)

    def open_party(self, page, kind, party_id):
        page.locator(f'section[aria-label="{kind} List"]').get_by_role('button', name=party_id).click()
        page.wait_for_timeout(250)
        return page.locator(f'section[aria-label="Maintain {kind}s"]')

    def save(self, page, win):
        win.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(1100)

    def fill_customer(self, page, win):
        # General
        win.get_by_label('Name', exact=True).fill('Persist Customer')
        win.get_by_label('Prospect', exact=True).check()
        win.get_by_label('Bill to contact').fill('Ada Lovelace')
        win.get_by_label('Customer type').select_option('Commercial')
        win.get_by_label('Account number').fill('ACCT-7')
        win.get_by_label('Telephone 1').fill('(555) 111-2222')
        win.get_by_label('Billing address', exact=True).fill('9 Main Street')
        win.get_by_label('Billing address line 2').fill('Suite 4')
        win.get_by_label('City').fill('Springfield')
        win.get_by_label('ST', exact=True).fill('IL')
        win.get_by_label('Zip').fill('62704')
        win.get_by_label('Country').fill('USA')
        win.get_by_label('Telephone 2').fill('(555) 333-4444')
        win.get_by_label('Fax').fill('(555) 555-6666')
        win.get_by_label('E-mail').fill('ada@example.invalid')
        win.get_by_label('Sales tax').select_option('Tax code 1')
        win.get_by_label('Web site').fill('https://example.invalid')

        # Contacts
        win.get_by_role('tab', name='Contacts', exact=True).click()
        win.get_by_label('Title', exact=True).select_option('Ms.')
        win.get_by_label('First name').fill('Grace')
        win.get_by_label('MI', exact=True).fill('B')
        win.get_by_label('Last name').fill('Hopper')
        win.get_by_label('Suffix').fill('Jr.')
        win.get_by_label('Company name').fill('Contact Co')
        win.get_by_label('Job title').fill('Buyer')
        win.get_by_label('Telephone 1').fill('(555) 777-8888')
        win.get_by_label('Gender').select_option('Female')
        win.get_by_label('Address', exact=True).select_option('Ship To')
        win.get_by_label('Notes').fill('Prefers e-mail')
        win.get_by_label('This is the default ship-to contact for this customer.').check()

        # Addresses (copy target only; the grid mirrors the general address)
        win.get_by_role('tab', name='Addresses', exact=True).click()
        win.get_by_label('Copy billing address to', exact=True).select_option('Ship to Address 1')

        # History
        win.get_by_role('tab', name='History', exact=True).click()
        win.get_by_label('Customer since', exact=True).select_option('Nov 30, 2026')
        win.get_by_label('Last invoice date', exact=True).select_option('Dec 1, 2026')
        win.get_by_label('Last payment date', exact=True).select_option('Dec 3, 2026')
        win.get_by_label('Last statement date', exact=True).select_option('Nov 30, 2026')

        # Sales Info
        win.get_by_role('tab', name='Sales Info', exact=True).click()
        win.get_by_label('Sales rep', exact=True).select_option('Sales Rep A')
        win.get_by_label('GL sales account', exact=True).select_option('4000 · Synthetic Sales')
        win.get_by_label('Open PO number', exact=True).fill('PO-9')
        win.get_by_label('Ship via', exact=True).select_option('UPS')
        win.get_by_label('Resale number', exact=True).fill('R-9')
        win.get_by_label('Pricing level', exact=True).select_option('Price Level 2')
        win.get_by_label('E-mail sales rep when using batch processing to send forms').check()

        # Payment & Credit
        win.get_by_role('tab', name='Payment & Credit', exact=True).click()
        win.get_by_label("Cardholder's name", exact=True).fill('Ada Lovelace')
        win.get_by_label('Address', exact=True).fill('9 Main Street')
        win.get_by_label('City', exact=True).fill('Springfield')
        win.get_by_label('ST', exact=True).fill('IL')
        win.get_by_label('Zip', exact=True).fill('62704')
        win.get_by_label('Country', exact=True).fill('USA')
        win.get_by_label('Credit card number', exact=True).fill('4111 1111 1111 1111')
        win.get_by_label('Expiration month', exact=True).fill('12')
        win.get_by_label('Expiration year', exact=True).fill('29')
        win.get_by_label('Terms', exact=True).select_option('Net 15')
        win.get_by_label('Credit Limit', exact=True).fill('10.00')
        win.get_by_label('Payment method', exact=True).select_option('Cash')
        win.get_by_label('Cash account', exact=True).select_option('10100 · Checking')

    def check_customer(self, win):
        win.get_by_role('tab', name='General', exact=True).click()
        self.assertEqual(win.get_by_label('Name', exact=True).input_value(), 'Persist Customer')
        self.assertTrue(win.get_by_label('Prospect', exact=True).is_checked())
        self.assertEqual(win.get_by_label('Bill to contact').input_value(), 'Ada Lovelace')
        self.assertEqual(win.get_by_label('Customer type').input_value(), 'Commercial')
        self.assertEqual(win.get_by_label('Account number').input_value(), 'ACCT-7')
        self.assertEqual(win.get_by_label('Telephone 1').input_value(), '(555) 111-2222')
        self.assertEqual(win.get_by_label('Billing address', exact=True).input_value(), '9 Main Street')
        self.assertEqual(win.get_by_label('Billing address line 2').input_value(), 'Suite 4')
        self.assertEqual(win.get_by_label('City').input_value(), 'Springfield')
        self.assertEqual(win.get_by_label('ST', exact=True).input_value(), 'IL')
        self.assertEqual(win.get_by_label('Zip').input_value(), '62704')
        self.assertEqual(win.get_by_label('Country').input_value(), 'USA')
        self.assertEqual(win.get_by_label('Telephone 2').input_value(), '(555) 333-4444')
        self.assertEqual(win.get_by_label('Fax').input_value(), '(555) 555-6666')
        self.assertEqual(win.get_by_label('E-mail').input_value(), 'ada@example.invalid')
        self.assertEqual(win.get_by_label('Sales tax').input_value(), 'Tax code 1')
        self.assertEqual(win.get_by_label('Web site').input_value(), 'https://example.invalid')

        win.get_by_role('tab', name='Contacts', exact=True).click()
        self.assertEqual(win.get_by_label('Title', exact=True).input_value(), 'Ms.')
        self.assertEqual(win.get_by_label('First name').input_value(), 'Grace')
        self.assertEqual(win.get_by_label('MI', exact=True).input_value(), 'B')
        self.assertEqual(win.get_by_label('Last name').input_value(), 'Hopper')
        self.assertEqual(win.get_by_label('Suffix').input_value(), 'Jr.')
        self.assertEqual(win.get_by_label('Company name').input_value(), 'Contact Co')
        self.assertEqual(win.get_by_label('Job title').input_value(), 'Buyer')
        self.assertEqual(win.get_by_label('Telephone 1').input_value(), '(555) 777-8888')
        self.assertEqual(win.get_by_label('Gender').input_value(), 'Female')
        self.assertEqual(win.get_by_label('Address', exact=True).input_value(), 'Ship To')
        self.assertEqual(win.get_by_label('Notes').input_value(), 'Prefers e-mail')
        self.assertTrue(win.get_by_label('This is the default ship-to contact for this customer.').is_checked())

        win.get_by_role('tab', name='Addresses', exact=True).click()
        self.assertEqual(win.get_by_label('Copy billing address to', exact=True).input_value(), 'Ship to Address 1')
        self.assertIn('9 Main Street', win.inner_text())

        win.get_by_role('tab', name='History', exact=True).click()
        self.assertEqual(win.get_by_label('Customer since', exact=True).input_value(), 'Nov 30, 2026')
        self.assertEqual(win.get_by_label('Last invoice date', exact=True).input_value(), 'Dec 1, 2026')
        self.assertEqual(win.get_by_label('Last payment date', exact=True).input_value(), 'Dec 3, 2026')
        self.assertEqual(win.get_by_label('Last statement date', exact=True).input_value(), 'Nov 30, 2026')

        win.get_by_role('tab', name='Sales Info', exact=True).click()
        self.assertEqual(win.get_by_label('Sales rep', exact=True).input_value(), 'Sales Rep A')
        self.assertEqual(win.get_by_label('GL sales account', exact=True).input_value(), '4000 · Synthetic Sales')
        self.assertEqual(win.get_by_label('Open PO number', exact=True).input_value(), 'PO-9')
        self.assertEqual(win.get_by_label('Ship via', exact=True).input_value(), 'UPS')
        self.assertEqual(win.get_by_label('Resale number', exact=True).input_value(), 'R-9')
        self.assertEqual(win.get_by_label('Pricing level', exact=True).input_value(), 'Price Level 2')
        self.assertTrue(win.get_by_label('E-mail sales rep when using batch processing to send forms').is_checked())

        win.get_by_role('tab', name='Payment & Credit', exact=True).click()
        self.assertEqual(win.get_by_label("Cardholder's name", exact=True).input_value(), 'Ada Lovelace')
        self.assertEqual(win.get_by_label('Credit card number', exact=True).input_value(), '•••• 1111')
        self.assertEqual(win.get_by_label('Expiration month', exact=True).input_value(), '12')
        self.assertEqual(win.get_by_label('Expiration year', exact=True).input_value(), '29')
        self.assertEqual(win.get_by_label('Terms', exact=True).input_value(), 'Net 15')
        self.assertEqual(win.get_by_label('Credit Limit', exact=True).input_value(), '10.00')
        self.assertEqual(win.get_by_label('Payment method', exact=True).input_value(), 'Cash')
        self.assertEqual(win.get_by_label('Cash account', exact=True).input_value(), '10100 · Checking')

    def fill_vendor(self, win):
        win.get_by_label('Name', exact=True).fill('Persist Vendor')
        win.get_by_label('Inactive', exact=True).check()
        win.get_by_label('Contact', exact=True).fill('Buyer One')
        win.get_by_label('Vendor Type').select_option('Supplier')
        win.get_by_label('Account Number').fill('V-77')
        win.get_by_label('1099 Type').select_option('NEC')
        win.get_by_label('Mailing Address').fill('7 Vendor Road')
        win.get_by_label('Expense Account').select_option('5000 · Synthetic Purchases')
        win.get_by_label('City').fill('Shelbyville')
        win.get_by_label('ST', exact=True).fill('MO')
        win.get_by_label('Zip').fill('63101')
        win.get_by_label('Telephone 1').fill('(555) 222-3333')
        win.get_by_label('Country').fill('USA')
        win.get_by_label('Telephone 2').fill('(555) 444-5555')
        win.get_by_label('Fax').fill('(555) 666-7777')
        win.get_by_label('E-mail').fill('buyer@example.invalid')
        win.get_by_label('Web Site').fill('https://vendor.example.invalid')
        win.get_by_label('1. Office Manager', exact=True).fill('Route 7')

        win.get_by_role('tab', name='Addresses', exact=True).click()
        win.get_by_label('Payments address', exact=True).select_option('Remit to Address 1')
        win.get_by_label('Purchase Orders address', exact=True).select_option('Remit to Address 1')
        win.get_by_label('Shipments address', exact=True).select_option('Remit to Address 1')
        win.get_by_label('Copy Mailing Address to', exact=True).select_option('Remit to Address 1')

        win.get_by_role('tab', name='History', exact=True).click()
        win.get_by_label('Vendor since', exact=True).select_option('Nov 30, 2026')
        win.get_by_label('Last invoice date', exact=True).select_option('Dec 1, 2026')
        win.get_by_label('Last payment date', exact=True).select_option('Dec 3, 2026')

        win.get_by_role('tab', name='Purchase Info', exact=True).click()
        win.get_by_label('Purchase Rep', exact=True).select_option('Buyer A')
        win.get_by_label('Tax ID Number', exact=True).fill('99-9999999')
        win.get_by_label('Ship Via', exact=True).select_option('FedEx')
        win.get_by_label('Terms', exact=True).select_option('Net 30')
        win.get_by_label('Credit Limit', exact=True).fill('2,500.00')

    def check_vendor(self, win):
        win.get_by_role('tab', name='General', exact=True).click()
        self.assertEqual(win.get_by_label('Name', exact=True).input_value(), 'Persist Vendor')
        self.assertTrue(win.get_by_label('Inactive', exact=True).is_checked())
        self.assertEqual(win.get_by_label('Contact', exact=True).input_value(), 'Buyer One')
        self.assertEqual(win.get_by_label('Vendor Type').input_value(), 'Supplier')
        self.assertEqual(win.get_by_label('Account Number').input_value(), 'V-77')
        self.assertEqual(win.get_by_label('1099 Type').input_value(), 'NEC')
        self.assertEqual(win.get_by_label('Mailing Address').input_value(), '7 Vendor Road')
        self.assertEqual(win.get_by_label('City').input_value(), 'Shelbyville')
        self.assertEqual(win.get_by_label('ST', exact=True).input_value(), 'MO')
        self.assertEqual(win.get_by_label('Zip').input_value(), '63101')
        self.assertEqual(win.get_by_label('Telephone 1').input_value(), '(555) 222-3333')
        self.assertEqual(win.get_by_label('Telephone 2').input_value(), '(555) 444-5555')
        self.assertEqual(win.get_by_label('Fax').input_value(), '(555) 666-7777')
        self.assertEqual(win.get_by_label('E-mail').input_value(), 'buyer@example.invalid')
        self.assertEqual(win.get_by_label('Web Site').input_value(), 'https://vendor.example.invalid')
        self.assertEqual(win.get_by_label('1. Office Manager', exact=True).input_value(), 'Route 7')

        win.get_by_role('tab', name='Addresses', exact=True).click()
        self.assertEqual(win.get_by_label('Payments address', exact=True).input_value(), 'Remit to Address 1')
        self.assertEqual(win.get_by_label('Purchase Orders address', exact=True).input_value(), 'Remit to Address 1')
        self.assertEqual(win.get_by_label('Shipments address', exact=True).input_value(), 'Remit to Address 1')
        self.assertEqual(win.get_by_label('Copy Mailing Address to', exact=True).input_value(), 'Remit to Address 1')

        win.get_by_role('tab', name='History', exact=True).click()
        self.assertEqual(win.get_by_label('Vendor since', exact=True).input_value(), 'Nov 30, 2026')
        self.assertEqual(win.get_by_label('Last invoice date', exact=True).input_value(), 'Dec 1, 2026')
        self.assertEqual(win.get_by_label('Last payment date', exact=True).input_value(), 'Dec 3, 2026')

        win.get_by_role('tab', name='Purchase Info', exact=True).click()
        self.assertEqual(win.get_by_label('Purchase Rep', exact=True).input_value(), 'Buyer A')
        self.assertEqual(win.get_by_label('Tax ID Number', exact=True).input_value(), '99-9999999')
        self.assertEqual(win.get_by_label('Ship Via', exact=True).input_value(), 'FedEx')
        self.assertEqual(win.get_by_label('Terms', exact=True).input_value(), 'Net 30')
        self.assertEqual(win.get_by_label('Credit Limit', exact=True).input_value(), '2500.00')

    def test_customer_and_vendor_details_survive_reopen(self):
        page, errors, store = self.signed_in_page(company())
        self.open_saved(page)
        self.module(page, 'Customers & Sales', 'Customers')
        win = self.open_party(page, 'Customer', 'C1')

        self.fill_customer(page, win)
        self.save(page, win)
        saved = store['doc']['customers'][0]
        self.assertEqual(saved['name'], 'Persist Customer')
        self.assertEqual(saved['details']['addr1'], '9 Main Street')
        self.assertEqual(saved['details']['contact_last'], 'Hopper')
        self.assertEqual(saved['details']['cardNo'], '•••• 1111')
        self.assertEqual(saved['details']['terms'], 'Net 15')
        self.assertEqual(saved['details']['openPO'], 'PO-9')
        self.assertEqual(saved['creditLimitCents'], 1000)
        self.assertTrue(saved['flags']['prospect'])
        self.assertTrue(saved['flags']['defaultShipContact'])
        self.assertTrue(saved['flags']['emailRep'])
        self.assertIn('Updated C1.', win.inner_text())

        # Reopen: every tab shows the stored values.
        self.close_and_reopen(page)
        self.module(page, 'Customers & Sales', 'Customers')
        win = self.open_party(page, 'Customer', 'C1')
        self.check_customer(win)
        # Saving the same record again changes nothing and says so.
        self.save(page, win)
        self.assertIn('was not changed', win.inner_text())
        self.assertNotIn('Updated C1.', win.inner_text())

        # A refused save keeps the typed value and leaves the stored record alone.
        win.get_by_role('tab', name='Payment & Credit', exact=True).click()
        win.get_by_label('Credit Limit', exact=True).fill('-5')
        self.save(page, win)
        self.assertIn('non-negative', win.inner_text())
        self.assertEqual(win.get_by_label('Credit Limit', exact=True).input_value(), '-5')
        self.assertEqual(store['doc']['customers'][0]['creditLimitCents'], 1000)

        # A new invoice starts from the stored terms and address, and warns over the
        # stored credit limit.
        page.get_by_role('button', name='Tasks', exact=True).click()
        page.get_by_role('menuitem', name='Sales/Invoicing…', exact=True).click()
        page.wait_for_timeout(250)
        page.get_by_role('tab', name='Sales Invoices', exact=True).click()
        page.wait_for_timeout(250)
        entry = page.locator('.entry-card').first
        entry.get_by_label('Customer ID').select_option('C1')
        page.wait_for_timeout(200)
        self.assertEqual(entry.get_by_label('Terms').input_value(), 'Net 15')
        self.assertEqual(entry.get_by_label('Ship to').input_value(), '9 Main Street')
        entry.get_by_label('Line 1 quantity').fill('1')
        entry.get_by_label('Line 1 price').fill('25')
        page.wait_for_timeout(200)
        self.assertIn('over its stored credit limit', entry.inner_text())

        # Vendor side: same store, every tab.
        self.module(page, 'Vendors & Purchases', 'Vendors')
        win = self.open_party(page, 'Vendor', 'V1')
        self.fill_vendor(win)
        self.save(page, win)
        saved = store['doc']['vendors'][0]
        self.assertEqual(saved['name'], 'Persist Vendor')
        self.assertEqual(saved['details']['addr1'], '7 Vendor Road')
        self.assertEqual(saved['details']['custom1'], 'Route 7')
        self.assertEqual(saved['details']['taxId'], '99-9999999')
        self.assertEqual(saved['creditLimitCents'], 250000)
        self.assertTrue(saved['flags']['inactive'])

        self.close_and_reopen(page)
        self.module(page, 'Vendors & Purchases', 'Vendors')
        win = self.open_party(page, 'Vendor', 'V1')
        self.check_vendor(win)

        self.assertEqual(errors, [])
        page.close()

    def test_new_does_not_store_blank_and_empty_name_refused(self):
        page, errors, store = self.signed_in_page(company())
        self.open_saved(page)
        self.module(page, 'Customers & Sales', 'Customers')
        before = list(store['doc']['customers'])
        page.locator('section[aria-label="Customer List"]').get_by_role('button', name='New', exact=True).click()
        page.wait_for_timeout(900)
        # New opens an unsaved draft: nothing stored, no revision bump.
        self.assertEqual(store['doc']['customers'], before, 'New stored a blank party')
        win = page.locator('section[aria-label="Maintain Customers"]')
        win.get_by_label('Name', exact=True).fill('')
        self.save(page, win)
        self.assertIn('Enter a name before saving', win.inner_text())
        self.assertEqual(store['doc']['customers'], before)
        # Valid Save inserts the row once.
        win.get_by_label('Name', exact=True).fill('Draft Customer')
        self.save(page, win)
        added = [p for p in store['doc']['customers'] if p['name'] == 'Draft Customer']
        self.assertEqual(len(added), 1, f'valid Save did not insert once: {store["doc"]["customers"]}')

    def test_luhn_number_in_any_detail_refused(self):
        page, errors, store = self.signed_in_page(company())
        self.open_saved(page)
        self.module(page, 'Customers & Sales', 'Customers')
        before = list(store['doc']['customers'])
        win = self.open_party(page, 'Customer', 'C1')
        win.get_by_label('Billing address', exact=True).fill('4111 1111 1111 1111')
        self.save(page, win)
        self.assertIn('card numbers are not stored', win.inner_text())
        self.assertEqual(store['doc']['customers'], before, 'Luhn PAN was stored')
