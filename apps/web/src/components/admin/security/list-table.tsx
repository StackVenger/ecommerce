'use client';

import { ShieldCheck } from 'lucide-react';

import { ListPagination } from '@/components/admin/list-pagination';
import { EmptyState, LoadingState } from '@/components/ui/bento';

import { LoadError, PAGE_SIZE, type PagedResult } from './shared';

/** A paged table with its loading, empty and error states. */
export function ListTable<T>({
  result: { data, error, loading, reload },
  columns,
  row,
  noun,
  empty,
  onPageChange,
}: {
  result: PagedResult<T>;
  columns: string[];
  row: (item: T) => React.ReactNode;
  noun: string;
  empty: string;
  onPageChange: (page: number) => void;
}) {
  if (error) {
    return <LoadError message={error} onRetry={reload} />;
  }
  return (
    <div className="bento-card overflow-hidden p-2 sm:p-4">
      {!data ? (
        <LoadingState label="Loading" />
      ) : data.items.length === 0 ? (
        <EmptyState bare icon={ShieldCheck} title={empty} />
      ) : (
        <div className={`overflow-x-auto transition-opacity ${loading ? 'opacity-60' : ''}`}>
          <table className="bento-table min-w-[860px]">
            <thead>
              <tr>
                {columns.map((c) => (
                  <th key={c}>{c}</th>
                ))}
              </tr>
            </thead>
            <tbody>{data.items.map(row)}</tbody>
          </table>
        </div>
      )}
      {data && (
        <ListPagination
          page={data.pagination.page}
          totalPages={data.pagination.pages}
          total={data.pagination.total}
          limit={PAGE_SIZE}
          noun={noun}
          onPageChange={onPageChange}
        />
      )}
    </div>
  );
}
