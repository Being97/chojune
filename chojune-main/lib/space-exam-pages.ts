interface PageResult<T> {
  data: T[] | null;
  error: { code?: string; message: string } | null;
  count?: number | null;
}

// Advance by the rows actually returned, even if the DB has a smaller row cap.
export async function readAllExamPages<T>(load: (from: number, to: number) => PromiseLike<PageResult<T>>, pageSize = 500) {
  const rows: T[] = [];
  for (;;) {
    const page = await load(rows.length, rows.length + pageSize - 1);
    if (page.error) return { data: null, error: page.error };
    if (!page.data?.length) return { data: rows, error: null };
    rows.push(...page.data);
    if (page.count !== undefined && page.count !== null && rows.length >= page.count) {
      return { data: rows, error: null };
    }
  }
}
