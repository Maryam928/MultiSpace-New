/** The API returns at most 1000 rows per request, without saying that more exist. */
export const PAGE_SIZE = 1000;

/**
 * Reads every page of a query. `build(from, to)` returns the query for one range and must
 * have a stable order (a unique last column). An error on any page fails the whole read:
 * a partial list must never look complete.
 */
export async function fetchAllPages(build, pageSize = PAGE_SIZE) {
  const rows = [];
  const seen = new Set();
  for (let from = 0; ; from += pageSize) {
    const res = await build(from, from + pageSize - 1);
    if (res.error || !res.data) return res;
    res.data.forEach((row) => {
      // A row added while reading can push another one onto the next page.
      if (row.id !== undefined && seen.has(row.id)) return;
      seen.add(row.id);
      rows.push(row);
    });
    if (res.data.length < pageSize) return { ...res, data: rows };
  }
}
