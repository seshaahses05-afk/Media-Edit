// Finds sharp, sudden sounds (claps, slates) in a loudness envelope.
// A spike must (1) stand out from the second around it and (2) fade fast —
// a clap dies away within about 0.1 s, a word or music note does not.

/**
 * @param sensitivity 0 (only the clearest claps) … 1 (many small spikes)
 * @returns spike times in seconds, in order
 */
export function findSpikes(env: Float32Array, rate: number, sensitivity = 0.5): number[] {
  const sens = Math.min(1, Math.max(0, sensitivity));
  const around = Math.max(2, Math.round(rate * 1));
  const skip = Math.max(1, Math.round(rate * 0.1));
  const near = Math.max(1, Math.round(rate * 0.1));
  const ratio = 1.3 + 2.4 * (1 - sens);
  const floor = 0.3 - 0.25 * sens;

  // Prefix sums make each "average of the surrounding second" cheap.
  const sum = new Float64Array(env.length + 1);
  for (let i = 0; i < env.length; i++) sum[i + 1] = sum[i] + env[i];
  const avg = (from: number, to: number) => {
    const a = Math.max(0, from), b = Math.min(env.length, to);
    return b > a ? (sum[b] - sum[a]) / (b - a) : 0;
  };

  const out: number[] = [];
  for (let i = 0; i < env.length; i++) {
    const v = env[i];
    if (v < floor) continue;
    let isPeak = true;
    for (let j = Math.max(0, i - near); j <= Math.min(env.length - 1, i + near); j++) {
      if (env[j] > v) { isPeak = false; break; }
    }
    if (!isPeak) continue;
    const before = avg(i - around, i - skip), after = avg(i + skip, i + around);
    const background = Math.max(1e-4, (before + after) / 2);
    if (v < background * ratio) continue;
    // Must have faded to under half within 0.1 s.
    const later = env[Math.min(env.length - 1, i + skip)];
    if (later > v * 0.5) continue;
    if (out.length === 0 || i / rate - out[out.length - 1] > 0.25) out.push(i / rate);
  }
  return out;
}
