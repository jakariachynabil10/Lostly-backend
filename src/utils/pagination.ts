export interface PaginationInput {
  page?: number;
  pageSize?: number;
}

export interface PaginationResult {
  page: number;
  pageSize: number;
  skip: number;
  take: number;
}

export function getPagination(
  input: PaginationInput,
  defaultPageSize = 25,
): PaginationResult {
  const safeDefaultPageSize = Math.max(1, Math.min(100, Math.floor(defaultPageSize)));
  const requestedPage = input.page ?? 1;
  const requestedPageSize = input.pageSize ?? safeDefaultPageSize;
  const page = Number.isFinite(requestedPage)
    ? Math.max(1, Math.floor(requestedPage))
    : 1;
  const pageSize = Number.isFinite(requestedPageSize)
    ? Math.max(1, Math.min(100, Math.floor(requestedPageSize)))
    : safeDefaultPageSize;
  return { page, pageSize, skip: (page - 1) * pageSize, take: pageSize };
}

export function getTotalPages(total: number, pageSize: number): number {
  return Math.ceil(total / pageSize);
}
