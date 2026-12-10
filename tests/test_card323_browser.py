"""Card 323: set up an assembly's bill of materials on a saved company, then
build and unbuild it in the real browser. The mock company API is the one from
test_persistence, so the saved document is what the screen actually sends.

Synthetic data only. Skipped without dist/ or playwright, like the other browser
suites.
"""
import os
import unittest

import test_persistence as persistence

try:
    from playwright.sync_api import sync_playwright  # noqa: F401
except ImportError:  # pragma: no cover
    sync_playwright = None


def assembly_doc():
    doc = persistence.seed_doc(persistence.ACCOUNTS)
    doc['items'] = [
        {'id': 'A1', 'desc': 'Synthetic Assembly', 'cls': 'Assembly', 'price': 100, 'cost': 50, 'onHand': 0, 'reorder': 0},
        {'id': 'C1', 'desc': 'Synthetic Component', 'cls': 'Stock', 'price': 10, 'cost': 5, 'onHand': 10, 'reorder': 0},
    ]
    return doc


@unittest.skipUnless(os.path.isdir(persistence.DIST), 'dist/ not built')
@unittest.skipUnless(sync_playwright, 'playwright not installed')
class Card323Assemblies(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        persistence.Persistence.setUpClass.__func__(cls)

    @classmethod
    def tearDownClass(cls):
        persistence.Persistence.tearDownClass.__func__(cls)

    def setUp(self):
        self.helper = persistence.Persistence(methodName='runTest')
        self.helper.browser = self.browser
        self.helper.url = self.url

    def go_items(self, page):
        page.get_by_role('button', name='Inventory & Services').first.click()
        page.wait_for_timeout(250)
        page.locator('.tile', has_text='Inventory Items').first.click()
        page.wait_for_timeout(350)

    def open_item(self, page, item_id):
        page.locator('table.grid tbody tr', has_text=item_id).first.get_by_role('button', name='Open').click()
        page.wait_for_timeout(250)
        return page.locator('section[aria-label="Maintain Inventory Items"]')

    def item(self, store, item_id):
        return next(i for i in store['doc']['items'] if i['id'] == item_id)

    def test_bill_of_materials_build_unbuild_and_component_delete(self):
        page, errors, store = self.helper.signed_in_page(assembly_doc())
        self.helper.open_saved(page)
        self.go_items(page)

        # 1. The Bill of Materials tab is available on an Assembly item and saves.
        iwin = self.open_item(page, 'A1')
        iwin.get_by_role('tab', name='Bill of Materials', exact=True).click()
        iwin.get_by_role('button', name='Add Component', exact=True).click()
        iwin.get_by_label('Component Item ID', exact=True).select_option('C1')
        iwin.get_by_label('Quantity per Assembly', exact=True).fill('2')
        iwin.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(1000)
        self.assertEqual(self.item(store, 'A1').get('components'), [{'item': 'C1', 'qty': 2}],
                         'the bill of materials reached the saved company')
        self.assertIn('Synthetic Component', iwin.inner_text())

        # 2. A build relieves the component and adds the assembly, once.
        page.get_by_role('tab', name='Build Assemblies', exact=True).click()
        page.wait_for_timeout(250)
        bwin = page.locator('section[aria-label="Build/Unbuild Assemblies"]')
        bwin.get_by_label('Item ID', exact=True).select_option('A1')
        bwin.get_by_label('Quantity', exact=True).fill('2')
        bwin.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(1000)
        self.assertEqual(self.item(store, 'A1')['onHand'], 2, 'the assembly gained the built quantity')
        self.assertEqual(self.item(store, 'C1')['onHand'], 6, 'the component was relieved')
        self.assertEqual([b['id'] for b in store['doc']['records']['inventory.builds']], ['BLD-001'])

        # 3. Reload: the quantities and the build row are the saved ones, not applied twice.
        self.helper.close_and_reopen(page)
        self.go_items(page)
        self.assertEqual(self.item(store, 'A1')['onHand'], 2, 'the build survives the reload once')
        self.assertEqual(self.item(store, 'C1')['onHand'], 6, 'the relief survives the reload once')
        page.get_by_role('tab', name='Build Assemblies', exact=True).click()
        page.wait_for_timeout(250)
        self.assertIn('BLD-001', page.locator('table.grid').last.inner_text(), 'the build row is listed after reopen')

        # 4. A short component is refused with the component named and no row added.
        page.get_by_role('tab', name='Build Assemblies', exact=True).click()
        page.wait_for_timeout(250)
        bwin = page.locator('section[aria-label="Build/Unbuild Assemblies"]')
        bwin.get_by_label('Item ID', exact=True).select_option('A1')
        bwin.get_by_label('Quantity', exact=True).fill('100')
        bwin.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(400)
        self.assertIn('C1', bwin.inner_text())
        self.assertIn('required', bwin.inner_text())
        self.assertEqual(len(store['doc']['records']['inventory.builds']), 1, 'a refused build adds no row')
        self.assertEqual(self.item(store, 'C1')['onHand'], 6, 'a refused build changes no quantity')

        # 5. Unbuild reverses it.
        bwin.get_by_role('radio', name='Unbuild', exact=True).check()
        bwin.get_by_label('Quantity', exact=True).fill('2')
        bwin.get_by_role('button', name='Save', exact=True).click()
        page.wait_for_timeout(1000)
        self.assertEqual(self.item(store, 'A1')['onHand'], 0, 'the unbuild consumes the assembly')
        self.assertEqual(self.item(store, 'C1')['onHand'], 10, 'the unbuild returns the components')
        self.assertEqual(store['doc']['records']['inventory.builds'][-1].get('action'), 'unbuild', 'the direction is recorded')

        # 6. Deleting an item a bill uses is refused with the reason.
        self.go_items(page)
        iwin = self.open_item(page, 'C1')
        iwin.get_by_role('button', name='Delete', exact=True).click()
        page.get_by_role('dialog', name='Delete Item').get_by_role('button', name='Delete', exact=True).click()
        page.wait_for_timeout(300)
        self.assertIn('cannot be deleted', iwin.inner_text())
        self.assertIn('assembly A1', iwin.inner_text())
        self.assertIn('bill of materials', iwin.inner_text())
        self.assertTrue(any(i['id'] == 'C1' for i in store['doc']['items']), 'the used component is still in the company')

        self.assertEqual(errors, [])
        page.close()


if __name__ == '__main__':
    unittest.main()
