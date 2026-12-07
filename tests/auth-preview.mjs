import { build } from 'esbuild';
import { strict as assert } from 'node:assert';

// Render offline; importing this component must not initiate any auth or Google request.
const result = await build({
  stdin: { contents: `import React from 'react'; import {renderToStaticMarkup} from 'react-dom/server'; import SignIn from './src/SignIn'; export default renderToStaticMarkup(React.createElement(SignIn, {onEnter(){}, onDemo(){}, onRecheck(){}, onOperation(){}, message:''}));`, resolveDir: process.cwd(), loader: 'jsx' },
  bundle: true, platform: 'node', format: 'cjs', write: false,
});
const module = { exports: {} };
new Function('module', 'exports', 'require', result.outputFiles[0].text)(module, module.exports, (await import('node:module')).createRequire(import.meta.url));
const html = module.exports.default;
for (const text of ['Sign in', 'Email', 'Password', 'Continue with Google', 'Demo only', 'Recheck session', 'Saved companies belong to the signed-in account']) assert.ok(html.includes(text), text);
assert.ok(!html.includes('action='));
console.log('Auth preview renders offline.');
