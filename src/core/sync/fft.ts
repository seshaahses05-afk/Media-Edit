// A plain radix-2 FFT (own code): in place on separate real and imaginary arrays whose length is a power
// of two. Used by Auto sync's wave matching (wave-match.ts). Pure.

const tables = new Map<number, { cos: Float64Array; sin: Float64Array }>();

/** cos / sin of −2πk/n for k < n/2, made once per size. */
function twiddles(n: number): { cos: Float64Array; sin: Float64Array } {
  let t = tables.get(n);
  if (!t) {
    const h = n >> 1, cos = new Float64Array(h), sin = new Float64Array(h);
    for (let k = 0; k < h; k++) { cos[k] = Math.cos((-2 * Math.PI * k) / n); sin[k] = Math.sin((-2 * Math.PI * k) / n); }
    t = { cos, sin };
    // Only the latest few sizes are kept (they can be large).
    if (tables.size > 3) tables.clear();
    tables.set(n, t);
  }
  return t;
}

/** The FFT of re + i·im, in place (`inverse`: the inverse, divided by n). */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (n < 2) return;
  if ((n & (n - 1)) !== 0 || im.length !== n) throw new Error('fft: the length must be a power of two');
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  const { cos, sin } = twiddles(n), sign = inverse ? -1 : 1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * step], wi = sign * sin[k * step], a = i + k, b = a + half;
        const tr = re[b] * wr - im[b] * wi, ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/** The smallest power of two ≥ v. */
export function pow2(v: number): number {
  let n = 1;
  while (n < v) n <<= 1;
  return n;
}
