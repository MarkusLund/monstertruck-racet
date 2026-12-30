// Sammenligner ios/TV/Motor/SimMath.h med src/sim/math.js bit for bit. Er de ulike, bygger Apple TV andre baner enn de andre.
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as M from '../../../../src/sim/math.js';

const here = import.meta.dirname, exe = join(mkdtempSync(join(tmpdir(), 'matte-')), 'matte');
execFileSync('xcrun', ['clang++', '-std=c++20', '-O2', join(here, 'matte.cpp'), '-o', exe]);
const N = 200000, input = new Float64Array(N * 2);
let s = 1;
const rand = () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let i = 0; i < N; i++) { const span = [0.02, 2, 20, 4000][i % 4]; input[i * 2] = (rand() - 0.5) * span; input[i * 2 + 1] = (rand() - 0.5) * 12; }
const out = execFileSync(exe, { input: Buffer.from(input.buffer), maxBuffer: 1 << 28 });
const got = new Float64Array(out.buffer.slice(out.byteOffset, out.byteOffset + out.length)), names = ['sin', 'cos', 'exp', 'tanh', 'hypot', 'pow'];
const bad = Object.fromEntries(names.map((n) => [n, 0]));
for (let i = 0; i < N; i++) {
  const x = input[i * 2], y = input[i * 2 + 1];
  names.forEach((n, k) => { if (!Object.is(M[n](n === 'pow' ? Math.abs(x) : x, y), got[i * 6 + k])) bad[n]++; });
}
console.log('ulike svar av', N, bad);
process.exit(Object.values(bad).some(Boolean) ? 1 : 0);
