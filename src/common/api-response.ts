export interface ApiMeta {
  page: number;
  limit: number;
  total: number;
}

export type ApiData = object | string;
export type ApiError = object | string | null;

export interface ApiResponse<TData extends ApiData = ApiData> {
  success: boolean;
  data: TData;
  meta: ApiMeta | null;
  error: ApiError;
}

export class PaginatedResult<TData extends unknown[]> {
  constructor(
    readonly data: TData,
    readonly meta: ApiMeta,
  ) {}
}
