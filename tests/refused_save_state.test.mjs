import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

// Card 315 follow-up: a save the app refuses must keep the typed input and must
// not advance any state as if it had succeeded. The journal form already did
// this; these checks cover the other screens that consume the same save path.
//
// The screens are stateful React forms and this suite has no browser, so each
// check reads the shipped TSX and asserts the refusal guard sits between the
// save call and every state advance. That is a source-level assertion on the
// real call site, not a claim that the screen was driven.

const payroll = readFileSync('src/modules/payroll.tsx', 'utf8');
const fixedAssets = readFileSync('src/modules/fixed-assets.tsx', 'utf8');
const memorized = readFileSync('src/modules/memorized.tsx', 'utf8');
const sales = readFileSync('src/modules/sales.tsx', 'utf8');
const purchases = readFileSync('src/modules/purchases.tsx', 'utf8');
const main = readFileSync('src/main.tsx', 'utf8');

function bodyOf(source, signature) {
  const at = source.indexOf(signature);
  assert.ok(at >= 0, `${signature} not found`);
  const open = source.indexOf('{', at + signature.length);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(open, i + 1);
  }
  throw new Error(`unclosed body for ${signature}`);
}

function sliceOf(source, from, to) {
  const a = source.indexOf(from);
  assert.ok(a >= 0, `${from} not found`);
  const b = source.indexOf(to, a + from.length);
  assert.ok(b > a, `${to} not found after ${from}`);
  return source.slice(a, b);
}

test('a refused payroll post records no check and clears nothing', () => {
  const record = bodyOf(payroll, 'function record()');
  const call = record.indexOf('onPost(out.entry)');
  const guard = record.indexOf('accepted === false');
  const add = record.indexOf('onAdd(preview)');
  const clear = record.indexOf('setPreview(null)', guard);
  assert.ok(call >= 0 && guard > call && add > guard && clear > guard,
    'record() must read onPost\'s false return before adding the check or clearing the preview');
  assert.match(payroll, /onPost\?: \(entry: Omit<JEntry, 'id'>\) => boolean/, 'PayEntry onPost reports whether the entry was accepted');
});

test('a refused depreciation row stops the run before accumulated depreciation moves', () => {
  const run = bodyOf(fixedAssets, 'function run()');
  const call = run.indexOf('onJournal({');
  const guard = run.indexOf('accepted === false');
  const move = run.indexOf('setAssets(');
  assert.ok(call >= 0 && guard > call && move > guard,
    'run() must read onJournal\'s false return before changing accumulated depreciation');
  assert.match(fixedAssets, /onJournal: \(e: \{ key\?: string;[\s\S]{0,300}?lines: JLine\[\] \}\) => boolean;/, 'FixedAssets onJournal reports whether the entry was accepted');
});

test('a refused memorized journal neither says Posted nor advances next date', () => {
  const run = bodyOf(memorized, 'function run(m: Memorized)');
  const call = run.indexOf('onJournal({');
  const guard = run.indexOf('accepted === false');
  const said = run.indexOf("setMsg(`Posted journal");
  const advance = run.indexOf('nextDate: next');
  assert.ok(call >= 0 && guard > call && said > guard && advance > guard,
    'run() must read onJournal\'s false return before saying Posted or advancing nextDate');
  assert.match(memorized, /onJournal\?: \([^)]*\) => boolean;/, 'MemorizedList onJournal reports whether the entry was accepted');
});

test('a posting refusal cannot come back as a successful document post', () => {
  const post = bodyOf(main, 'function postDocument(');
  const call = post.indexOf('addEntry(out.entry)');
  const guard = post.indexOf('if (!accepted)');
  const ok = post.indexOf('ok: true');
  assert.ok(call >= 0 && guard > call && ok > guard,
    'postDocument must relay addEntry\'s refusal instead of reporting ok');
});

test('sales invoices and receipts post before they are recorded and clear', () => {
  const workspace = sliceOf(sales, 'export function SalesWorkspace', 'function QuoteList');
  const invoice = workspace.indexOf("onPost?.('invoice', i)");
  const invoiceGuard = workspace.indexOf('if (r && !r.ok)');
  const invoiceAdd = workspace.indexOf('setInvoices(ls => [...ls, i])');
  assert.ok(invoice >= 0 && invoiceGuard > invoice && invoiceAdd > invoiceGuard,
    'the invoice row is added only after the journal accepts the post');
  assert.match(sales, /onAdd: \(i: InvoiceX\) => boolean;/, 'InvoiceList save reports whether the row was accepted');
  assert.match(sliceOf(sales, 'function InvoiceList', 'function memorize()'), /if \(!onAdd\(/, 'InvoiceList keeps its lines when onAdd refuses');

  const receive = workspace.indexOf("onPost?.('receipt', r, cash)");
  const receiveGuard = workspace.indexOf('if (out && !out.ok)', receive);
  const receiveAdd = workspace.indexOf('setReceipts(ls => [...ls, r])');
  assert.ok(receive >= 0 && receiveGuard > receive && receiveAdd > receiveGuard,
    'the receipt row is added only after the journal accepts the post');
  assert.match(sliceOf(sales, 'function ReceiveMoneyPane', 'const shown = receipts'),
    /if \(failures\.length\) \{[\s\S]*?return;[\s\S]*?setAmounts\(\{\}\)/, 'a refused receipt keeps the amounts typed');
  assert.match(sliceOf(sales, 'function ApplyReceiptPane', 'return ('),
    /if \(failures\.length\)[\s\S]*?return;[\s\S]*?setAmounts\(\{\}\)/, 'a refused split receipt keeps the amounts typed');
});

test('purchase bills and payments post before they are recorded and clear', () => {
  const workspace = sliceOf(purchases, 'export function PurchaseWorkspace', 'function PurchaseOrderList');
  const bill = workspace.indexOf("onPost?.('bill', b)");
  const billGuard = workspace.indexOf('if (out && !out.ok)', bill);
  const billAdd = workspace.indexOf('setBills(ls => [...ls, b])');
  assert.ok(bill >= 0 && billGuard > bill && billAdd > billGuard,
    'the bill row is added only after the journal accepts the post');
  assert.match(purchases, /onAdd: \(b: VendorBill\) => boolean/, 'VendorBillList save reports whether the row was accepted');

  const pay = workspace.indexOf("onPost?.('payment', p)");
  const payGuard = workspace.indexOf('if (out && !out.ok)', pay);
  const payAdd = workspace.indexOf('setPayments(ls => [...ls, p])');
  assert.ok(pay >= 0 && payGuard > pay && payAdd > payGuard,
    'the payment row is added only after the journal accepts the post');
  assert.match(sliceOf(purchases, 'function PayBillList', 'const shown = payments'),
    /if \(failures\.length\) \{[\s\S]*?return;[\s\S]*?setAmounts\(\{\}\)/, 'a refused payment keeps the amounts typed');
  assert.match(sliceOf(purchases, 'function ApplyPaymentPane', 'return <div>'),
    /if \(failures\.length\)[\s\S]*?return;[\s\S]*?setAmounts\(\{\}\)/, 'a refused applied payment keeps the amounts typed');
});
