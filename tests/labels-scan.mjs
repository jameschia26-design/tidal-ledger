// Scanner for tests/labels.test.mjs. Kept separate so a Playwright pass can
// import it without registering node:test cases.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'src');
const CONTROL_TAGS = new Set(['input', 'select', 'textarea']);
const SEARCH_DIRS = [path.join(SRC, 'modules'), SRC, path.join(SRC, 'ui')];

const tagName = node => {
  if (ts.isIdentifier(node)) return node.text.toLowerCase();
  if (ts.isJsxNamespacedName(node)) return node.getText().toLowerCase();
  return node.getText().toLowerCase();
};

// Literal values are indexed by value; expressions by their source text, so a
// label htmlFor={pick} matches id={pick} as well as htmlFor="fixed".
const attrValue = (attrs, name) => {
  for (const prop of attrs.properties) {
    if (!ts.isJsxAttribute(prop) || prop.name.getText() !== name) continue;
    const init = prop.initializer;
    if (!init) return { present: true, literal: null, key: null };
    if (ts.isStringLiteral(init)) return { present: true, literal: init.text, key: `lit:${init.text}` };
    if (ts.isJsxExpression(init) && init.expression) {
      const expr = init.expression;
      if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
        return { present: true, literal: expr.text, key: `lit:${expr.text}` };
      }
      return { present: true, literal: null, key: `expr:${expr.getText().replace(/\s+/g, '')}` };
    }
    return { present: true, literal: null, key: null };
  }
  return null;
};

const hasSpread = attrs => attrs.properties.some(ts.isJsxSpreadAttribute);

const hasText = attr => Boolean(attr) && (attr.literal === null || attr.literal.trim() !== '');

export function scanSource(source, fileName = 'inline.tsx') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const labelTargets = new Set();
  const controls = [];

  const visit = (node, ancestors) => {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      const tag = tagName(opening.tagName);
      if (tag === 'label') {
        const htmlFor = attrValue(opening.attributes, 'htmlFor');
        if (htmlFor?.key) labelTargets.add(htmlFor.key);
      }
      if (CONTROL_TAGS.has(tag)) controls.push({ opening, tag, ancestors: ancestors.slice() });
      if (ts.isJsxElement(node)) {
        ancestors.push(node);
        for (const child of node.children) visit(child, ancestors);
        ancestors.pop();
      }
      return;
    }
    ts.forEachChild(node, child => visit(child, ancestors));
  };
  visit(sf, []);

  const bare = [];
  for (const { opening, tag, ancestors } of controls) {
    const attrs = opening.attributes;
    const ariaLabel = attrValue(attrs, 'aria-label');
    const ariaBy = attrValue(attrs, 'aria-labelledby');
    const id = attrValue(attrs, 'id');
    const name = attrValue(attrs, 'name');
    const typeAttr = attrValue(attrs, 'type');
    const type = typeAttr?.literal ? typeAttr.literal.toLowerCase() : null;
    const hidden = type === 'hidden' || Boolean(attrValue(attrs, 'hidden'));
    const file = type === 'file';
    const check = type === 'checkbox' || type === 'radio';
    const wrapped = ancestors.some(a => tagName(a.openingElement.tagName) === 'label');
    const named = hasText(ariaLabel) || hasText(ariaBy) || wrapped
      || Boolean(id?.key && labelTargets.has(id.key));

    const reasons = [];
    if (hidden || file) {
      // Exempt from id/name, but a hidden/file input still needs a name an AT
      // user can reach; the card accepts aria-label for that case.
      if (!hasText(ariaLabel) && !hasText(ariaBy)) reasons.push(`${file ? 'file' : 'hidden'} input needs aria-label`);
    } else {
      if (!named) reasons.push('no accessible name');
      if (check) {
        if (!name) reasons.push('checkbox/radio needs name');
      } else if (!id && !name) {
        reasons.push('no id/name');
      }
    }
    if (reasons.length === 0) continue;
    const snippet = source.slice(opening.getStart(sf), opening.end).replace(/\s+/g, ' ').slice(0, 160);
    bare.push({
      line: sf.getLineAndCharacterOfPosition(opening.getStart(sf)).line + 1,
      tag,
      reasons,
      spread: hasSpread(attrs),
      snippet,
    });
  }
  return { file: fileName, total: controls.length, bare };
}

export function resolveFile(file) {
  const base = file.endsWith('.tsx') || file.includes('/') ? file : `${file}.tsx`;
  for (const dir of SEARCH_DIRS) {
    const full = path.resolve(dir, base);
    try {
      readFileSync(full);
      return full;
    } catch {
      // try the next search root
    }
  }
  throw new Error(`labels.test: no such screen "${file}" under src/`);
}

export function scanFile(file) {
  const full = resolveFile(file);
  return scanSource(readFileSync(full, 'utf8'), path.relative(ROOT, full));
}
