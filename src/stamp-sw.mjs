/* Écrit dans sw.js une empreinte du contenu de l'app : le navigateur détecte ainsi chaque nouvelle version. */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const h = createHash('sha256');
for (const f of ['index.html', 'sync.js', 'manifest.webmanifest']) h.update(readFileSync(new URL(f, root)));
const build = h.digest('hex').slice(0, 10);
const sw = new URL('sw.js', root);
const before = readFileSync(sw, 'utf8');
const after = before.replace(/const BUILD\s*=\s*'[^']*'/, `const BUILD = '${build}'`);
if (!after.includes(`'${build}'`)) throw new Error('Ligne « const BUILD » introuvable dans sw.js');
writeFileSync(sw, after);
console.log('sw.js : version ' + build);
