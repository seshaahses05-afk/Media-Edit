// Keyframed values as FFmpeg expressions without deep nesting (audit fix, 16 Nov 2026).
// FFmpeg stops reading an expression nested deeper than about 100 levels, so a chain of one if() per keyframe
// failed above about 95 keyframes (an Auto Reframe of 1½ minutes). The same pieces are put in a balanced tree:
// 1,000 keyframes need about 10 levels, and each frame does about 10 comparisons instead of up to 1,000.

/**
 * Picks piece i for the first i with `x` < bounds[i] (bounds in order), or the last piece when there is none —
 * the same answer as `if(lt(x,b0),p0,if(lt(x,b1),p1,… pN))`, as a tree. `pieces` has bounds.length + 1 entries.
 */
export function pieceTree(x: string, bounds: readonly string[], pieces: readonly string[]): string {
  if (pieces.length !== bounds.length + 1) throw new Error('pieceTree: one more piece than bounds is needed');
  const build = (lo: number, hi: number): string => {
    if (lo === hi) return pieces[lo];
    const mid = (lo + hi) >> 1;
    return `if(lt(${x},${bounds[mid]}),${build(lo, mid)},${build(mid + 1, hi)})`;
  };
  return build(0, pieces.length - 1);
}

/** How deep the if()s of an expression go (for tests). */
export function ifDepth(expr: string): number {
  let depth = 0, max = 0;
  const stack: boolean[] = [];
  for (let i = 0; i < expr.length; i++) {
    if (expr.startsWith('if(', i)) { stack.push(true); depth++; max = Math.max(max, depth); i += 2; continue; }
    if (expr[i] === '(') stack.push(false);
    else if (expr[i] === ')' && stack.pop()) depth--;
  }
  return max;
}
