// Keep result order even if network requests or native calls finish out of order.
// Once any job fails, let in-flight work settle without starting more jobs.
export async function mapLimited<T, R>(
  values: readonly T[],
  limit: number,
  visit: (value: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (!Number.isInteger(limit) || limit < 1) throw new RangeError("Invalid concurrency limit");
  const results = new Array<R>(values.length);
  let next = 0;
  let failed = false;
  async function worker() {
    while (!failed && next < values.length) {
      const index = next++;
      try {
        results[index] = await visit(values[index], index);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, worker));
  return results;
}
