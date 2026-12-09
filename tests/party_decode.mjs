import { build } from 'esbuild';
import { strict as assert } from 'node:assert';

// Party lists come from the file's own index pages: one family keyed by party id
// (30-byte slots) and one keyed by name (52-byte slots), joined on the record
// number. Slots are tiled by width because a few pages zero the terminator.
const PAGE = 2048;
const u32 = v => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };

function header(kind, count) {
  const blk = Buffer.alloc(PAGE);
  u32(1).copy(blk, 0);
  blk[4] = kind;
  blk.writeUInt16LE(count, 6);
  return blk;
}

function idPage(rows) {
  const blk = header(0x00, rows.length);
  let off = 18;
  for (const [key, num] of rows) {
    blk[off] = 0;
    Buffer.from(key).copy(blk, off + 1, 0, 20);
    u32(num).copy(blk, off + 22);
    blk.fill(0xff, off + 26, off + 30);
    off += 30;
  }
  return blk;
}

function namePage(rows) {
  const blk = header(0x01, rows.length);
  let off = 18;
  rows.forEach(([name, num], index) => {
    blk[off] = 0;
    Buffer.from(name).copy(blk, off + 1, 0, 39);
    u32(num).copy(blk, off + 40);
    u32(num).copy(blk, off + 44);
    // A few real slots zero the terminator instead of writing it.
    blk.fill(index === rows.length - 1 ? 0x00 : 0xff, off + 48, off + 52);
    off += 52;
  });
  return blk;
}

function partyFile(ids, names) {
  const head = Buffer.alloc(PAGE);
  head.write('FC', 0, 'latin1');
  u32(PAGE).copy(head, 42);
  return Buffer.concat([head, idPage(ids), namePage(names)]);
}

const result = await build({
  stdin: { contents: `export { decodeParties } from './src/btrieve';`, resolveDir: process.cwd(), loader: 'ts' },
  bundle: true, platform: 'node', format: 'cjs', write: false,
});
const module = { exports: {} };
new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, (await import('node:module')).createRequire(import.meta.url));
const { decodeParties } = module.exports;

const ids = [['ACME', 101], ['BETA', 102], ['GAMMA', 103]];
const names = [['Acme Trading Pte Ltd', 101], ['Beta Supplies', 102], ['Gamma Works', 103]];
const want = [
  { id: 'ACME', name: 'Acme Trading Pte Ltd' },
  { id: 'BETA', name: 'Beta Supplies' },
  { id: 'GAMMA', name: 'Gamma Works' },
];
assert.deepEqual(decodeParties(new Uint8Array(partyFile(ids, names)), 0), want);
assert.deepEqual(decodeParties(new Uint8Array(Buffer.alloc(PAGE * 2)), 0), [], 'no index pages must decode nothing, not guess');
console.log('Party decode: id and name indexes join on record number; terminator variants read.');
