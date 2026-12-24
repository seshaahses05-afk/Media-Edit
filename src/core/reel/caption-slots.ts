// Caption jobs keep their places (audit fix, 16 Nov 2026). The window sends one job per part and matches the
// answers to its parts by position. The main process used to leave out the jobs it could not do (a missing file, a
// part of 0.05 s or less, a mix whose sounds are all gone, any past 200), so every later part got the captions of
// the part after it. Now the jobs that can be done are run, and the answers are put back in their own places, with
// an empty answer for each job left out. Pure; tested.

/** The jobs to run (at most `max`) and, for each, its place in the list sent. */
export function pickJobs<J>(raw: unknown, ok: (j: unknown) => J | null, max: number): { jobs: J[]; places: number[]; total: number } {
  const list = Array.isArray(raw) ? raw : [];
  const jobs: J[] = [], places: number[] = [];
  list.forEach((j, i) => {
    if (jobs.length >= max) return;
    const c = ok(j);
    if (c) { jobs.push(c); places.push(i); }
  });
  return { jobs, places, total: list.length };
}

/** The answers back in the places of the list sent; `empty()` for each job that was not run. */
export function inPlaces<T>(answers: readonly T[], places: readonly number[], total: number, empty: () => T): T[] {
  const out = Array.from({ length: total }, empty);
  places.forEach((p, k) => { if (k < answers.length) out[p] = answers[k]; });
  return out;
}
