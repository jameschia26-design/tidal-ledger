# Removed features — live record

Live app: <https://fig-tree.goodsoil.cc> (demo: **Enter demo only** → **Explore a
sample company**). Board app `figtree_web`, cards below are all in `review`.
Captured reference screens and the shipped state are recorded separately in
[CAPTURE_MATRIX.md](CAPTURE_MATRIX.md).

| Card | Removed | Live check | Commit |
| --- | --- | --- | --- |
| 217 | Red error styling on the informational seed/import banner (now neutral; real errors stay red) | Open the app — no red text | e916e9f |
| 218 | Services ▸ Check for Updates… | Services menu | 4cd4546 |
| 219 | Options ▸ Define Internet Connection… | Options menu | 4cd4546 |
| 220 | Services ▸ Remote Access… | Services menu | 4cd4546 |
| 221 | Services ▸ Web Site Creation & Storefront… | Services menu | 4cd4546 |
| 222 | Services ▸ Obsolescence Information… | Services menu | 4cd4546 |
| 223 | Services ▸ Fig Tree Web Transaction Center… | Services menu | 4cd4546 |
| 224 | Services ▸ PeachSync Wizard… | Services menu | 4cd4546 |
| 225 | Services ▸ Fig Tree Resource Center… and the sidebar Resource Center button | Services menu, left pane | 4cd4546 |
| 226 | Services ▸ My Fig Tree Account… | Services menu | 4cd4546 |
| 227 | Services ▸ Credit Card Processing… | Services menu | 4cd4546 |
| 228 | Services ▸ Bill Pay… | Services menu | 4cd4546 |
| 229 | Tasks ▸ Select for Payment submenu (Paper Checks, Electronic Payments) and Transmit Electronic Payments…; now a direct entry to pay bills | Tasks menu | 4cd4546 |
| 230 | Tasks ▸ Shipments submenu (Shipments, Track A Package, UPS.com, Shipping Registration Wizard) | Tasks menu | 4cd4546 |
| 231 | Reports & Forms ▸ Crystal Report Designer… | Reports & Forms menu | 4cd4546 |
| 232 | Window menu (Cascade, Tile Horizontally, Tile Vertically, open-window entry) | Menu bar | 4cd4546 |
| 233 | File ▸ Open a Company as of Date… | File menu | 4cd4546 |
| 234 | Options ▸ Change System Date…, demo-date status text, remaining fixed-demo-date copy | Options menu, status bar, Business Status | 4cd4546, 1c475fc |
| 235 | Browse… in the Open an Existing Company dialog | File ▸ Open an Existing Company | e916e9f |
| 236 | Company Information web-site and e-mail launchers, folder chooser, Directory field and sidebar row | Maintain ▸ Company Information | e916e9f |
| 237 | Payroll Setup ▸ Register Now | Maintain ▸ Payroll ▸ Payroll Setup… ▸ Next | e916e9f |
| 238 | Budgets ▸ Calc | Maintain ▸ Budgets | e916e9f |
| 239 | Calendar ▦ placement stubs (deposit ticket, reconciliation, interest and service charges, inventory dates, Finance Charge, Void Check, PO filter) | Those windows | e916e9f, d8dccc2 |
| 240 | Disabled look-up buttons (banking, inventory, purchases, PO filter, finance dialogs, AR GL accounts, jobs, payroll, AR list) | Those windows | e916e9f, d8dccc2 |
| 241 | Outlook / e-mail / Send To targets; both list Send To menus replaced by a direct Export CSV button | Customer List, Account List, General Journal List | e916e9f, d8dccc2 |
| 260 | Disabled E-mail buttons (purchases, action items, report toolbar, employee e-mail arrows) | Those toolbars | e916e9f |
| 262 | Attachments/Attach, Events/Event, activity-log Log, Letters, Note, Layout, Recur buttons; Tasks ▸ Write Letters submenu; Budgets File ▸ Add Attachments; inert e-mail/web glyphs beside record address fields | All module toolbars and menus | e916e9f, c0dc0a1, d8dccc2, 9991bfb |
| 254 | Proposals menu entries (Lists and Tasks), Proposal form type, Proposal inventory/PO-filter labels; parent/submenu and report group renamed to Quotes & Sales Orders / Sales Orders and Quotes | Tasks and Lists menus, Forms tab | eb1b171 |
| 256 | Collection Manager, Payment Manager, Financial Manager and Business Analytics hidden until after parity; Cash Flow Manager stays available | Analysis menu, Company home | eb1b171, cd5df54 |
| 249 | Options ▸ Default Information duplicate submenu; Default Information now has one home under Maintain, where every child opens a saved window | Options and Maintain menus | 9a7581d |
| 253 | Maintain ▸ Users ▸ Change My Password and its stale emailed-code hint; Settings is now the one security home | Maintain menu, Settings | c2da9ca |
| 257 | Internal Accounting Review, Daily Register and Report Styles hidden until built; Report Groups remains. Company home rows (disabled View, misleading Print) and the Account List / General Journal List placement shortcuts removed too | Reports & Forms menu, Company home, Account List, General Journal List | eb1b171, 04c1b24 |
| 338 | Floating "Which accounts are affected?" coach tip on the Business, Customers & Sales and Vendors & Purchases homes; it reopened after reload. Its sentence moved to the General Journal Entry help topic | Business, Customers & Sales and Vendors & Purchases homes; Help > Help Topics > General Journal Entry | Card 338 (`git log --grep="Card 338"`) |

Verified: full check chain green (`python3 -m unittest discover -s tests`,
`node --test tests/auth-client.mjs tests/auth-preview.mjs
tests/frontend-safety.mjs`, `npm run build`, `cd server && go test -count=1
./...`), source and built output greps clean, and a headless walk of every
module and menu on the live site shows none of the removed items.

Sales Taxes and Sales Tax Agencies are no longer placeholder Lists entries: both open the Set Up Sales Taxes window, which saves taxes and agencies with a signed-in company and keeps them for the session only in the sample company (card 244). No feature was removed for that change.

Credit Memos and Vendor Credit Memos are no longer "not modelled" List/Task entries: both open their captured forms in the sales and purchase workspaces, where a saved credit is applied to an open invoice or bill and any excess stays unapplied (cards 242/243). No feature was removed for that change.
