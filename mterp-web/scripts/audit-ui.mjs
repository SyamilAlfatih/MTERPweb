import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.cwd());
const srcDir = path.join(root, 'src');

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = walk(srcDir);
const errors = [];

const tinyTextRe = /(?<![\w-])text-\[(?:8|9|10|11)px\]/g;
const alertRe = /(?<![\w.$])(?:window\.)?alert\(/g;

for (const file of files) {
  const rel = path.relative(root, file);
  const content = fs.readFileSync(file, 'utf8');

  const tinyMatches = content.match(tinyTextRe);
  if (tinyMatches) {
    errors.push(`${rel}: ${tinyMatches.length} text-size floor violation(s) (${[...new Set(tinyMatches)].join(', ')})`);
  }

  if (!rel.endsWith('utils/feedback.ts')) {
    const alertMatches = content.match(alertRe);
    if (alertMatches) {
      errors.push(`${rel}: ${alertMatches.length} blocking alert() call(s) — use notify() from utils/feedback`);
    }
  }
}

const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
if (!html.includes('viewport-fit=cover')) {
  errors.push('index.html: missing viewport-fit=cover for safe-area support');
}
if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?/i.test(html)) {
  errors.push('index.html: viewport blocks pinch-to-zoom / Dynamic Type scaling');
}

const css = fs.readFileSync(path.join(srcDir, 'index.css'), 'utf8');
if (!css.includes('prefers-color-scheme: dark')) {
  errors.push('src/index.css: missing @media (prefers-color-scheme: dark) token override');
}
if (!css.includes('prefers-reduced-motion')) {
  errors.push('src/index.css: missing @media (prefers-reduced-motion: reduce)');
}

if (errors.length > 0) {
  console.error('❌ UI HIG Audit Failed:\n' + errors.map((e) => `  - ${e}`).join('\n'));
  process.exit(1);
}

console.log(`✅ UI HIG Audit Passed (${files.length} files checked: 0 sub-12px text, 0 blocking alert(), safe-area + dark mode + reduced motion verified)`);
