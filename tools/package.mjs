// Builds dist/popup-ad-blocker-<version>.zip for the Chrome Web Store.
// Usage: node tools/package.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url)));
const out = `dist/popup-ad-blocker-${version}.zip`;
const files = ['manifest.json', 'NOTICE.txt', 'src', 'generated', 'icons'];

mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
rmSync(new URL(`../${out}`, import.meta.url), { force: true });
// Windows includes a tar that can write zip files; elsewhere use zip.
if (process.platform === 'win32') {
  execFileSync(`${process.env.SystemRoot}\\System32\\tar.exe`, ['-a', '-cf', out, ...files], { cwd: root });
} else execFileSync('zip', ['-qr', out, ...files], { cwd: root });
console.log(`${out}, ${(statSync(new URL(`../${out}`, import.meta.url)).size / 1e6).toFixed(1)} MB`);
