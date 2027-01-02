import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webAdminRoot = path.resolve(__dirname, '..');

const TARGET_DIRS = [
  path.join(webAdminRoot, 'src', 'pages'),
  path.join(webAdminRoot, 'src', 'components'),
];

const IGNORE_FILES = new Set(['StatusDot.tsx']);

const ROUNDED_BORDER_RE = /rounded-full[^"'\n`]*\bborder-|\bborder-[^"'\n`]*\brounded-full/;
const TINTED_BG_BORDER_RE = /(?<!hover:|focus:|active:)\bbg-(emerald|amber|rose|blue|sky|orange|red|green)-50(?:\/\d+)?[^"'\n`]*\bborder-\1-(100|200|300)\b|\bborder-(emerald|amber|rose|blue|sky|orange|red|green)-(100|200|300)[^"'\n`]*(?<!hover:|focus:|active:)\bbg-\3-50(?:\/\d+)?\b/;

function walkTsxFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsxFiles(full));
    } else if (entry.isFile() && entry.name.endsWith('.tsx') && !IGNORE_FILES.has(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

const violations = [];

for (const dir of TARGET_DIRS) {
  for (const filePath of walkTsxFiles(dir)) {
    const content = fs.readFileSync(filePath, 'utf8');
    if (content.includes('// allow-badge-border-file')) continue;
    const lines = content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const hasAllowNearby = lines
        .slice(Math.max(0, i - 12), i + 1)
        .some((l) => l.includes('allow-badge-border'));
      if (hasAllowNearby) {
        continue;
      }

      if (ROUNDED_BORDER_RE.test(line) || TINTED_BG_BORDER_RE.test(line)) {
        const rel = path.relative(webAdminRoot, filePath).replace(/\\/g, '/');
        violations.push(`${rel}:${i + 1}: ${line.trim()}`);
      }
    }
  }
}

if (violations.length > 0) {
  console.error(`Found ${violations.length} badge border/tinted-pill violation(s):`);
  for (const v of violations) {
    console.error(`  ${v}`);
  }
  process.exit(1);
} else {
  console.log('check-no-badge-border: 0 violations found.');
}
