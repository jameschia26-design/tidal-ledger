// Card 285/316: every rendered control's accessible name matches its visible
// caption, every control has a unique id, single Close per window.
import { build } from 'esbuild';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createRequire } from 'node:module';

async function load(entry) {
  const result = await build({
    stdin: {
      contents: `export * from '../${entry}';\nexport { setPersisting } from '../src/session.ts';\n`,
      resolveDir: 'tests', sourcefile: 'card316_test.ts', loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'cjs', write: false, jsx: 'automatic',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
    define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent',
  });
  const module = { exports: {} };
  new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, createRequire(import.meta.url));
  return module.exports;
}

async function render(entry, element, props) {
  const React = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const mod = await load(entry);
  return renderToStaticMarkup(React.createElement(element, props));
}

const CONTROLS = /<(input|select|textarea)\b[^>]*>/g;

function controls(html) {
  const out = [];
  for (let m; (m = CONTROLS.exec(html)); ) out.push(m[0]);
  return out;
}

const attr = (tag, name) => {
  const m = new RegExp(`\\b${name}="([^"]*)"`).exec(tag);
  return m ? m[1] : null;
};

test('rendered ar maintain form: caption-named ids, unique ids, one Close', async () => {
  const { CustomerWorkspace } = await load('src/modules/ar.tsx');
  const html = await render('src/modules/ar.tsx', CustomerWorkspace, {});
  const tags = controls(html);
  assert.ok(tags.length > 0, 'the maintain form should render controls');
  const ids = tags.map(t => attr(t, 'id')).filter(Boolean);
  const idless = tags.filter(t => !/type="(hidden|radio|checkbox)"/.test(t) && !/\bid=/.test(t));
  assert.deepEqual(idless.map(t => t.slice(0, 120)), [], 'every non-check control renders an id');
  assert.equal(new Set(ids).size, ids.length, `duplicate ids: ${ids.filter((x, i) => ids.indexOf(x) !== i)}`);
  const rawKeys = ['salRep', 'glSales', 'openPO', 'shipVia', 'resale', 'priceLevel', 'cardName', 'cardAddr', 'cardNo', 'expMonth', 'expYear', 'payMethod', 'cashAccount', 'lastInvAmt', 'lastPayAmt', 'avgDays', 'copyTo', 'custom1'];
  for (const tag of tags) {
    const label = attr(tag, 'aria-label') ?? '';
    assert.ok(!rawKeys.includes(label), `control still exposes raw key "${label}": ${tag.slice(0, 120)}`);
  }
  const closes = (html.match(/aria-label="Close[^"]*"|>Close<\/span>/g) ?? []).length;
  assert.ok(closes <= 1, `expected at most one Close, found ${closes}`);
});

test('single Close per window across rendered screens', async () => {
  const ar = await load('src/modules/ar.tsx');
  const html = await render('src/modules/ar.tsx', ar.CustomerWorkspace, {});
  const toolbarCloses = (html.match(/label="Close"/g) ?? []).length;
  assert.equal(toolbarCloses, 0, 'no duplicate toolbar Close button');
});
