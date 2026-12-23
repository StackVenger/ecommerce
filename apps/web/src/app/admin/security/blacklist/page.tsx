'use client';

import { Plus } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { BlockDialog } from '@/components/admin/security/block-dialog';
import { ListTable } from '@/components/admin/security/list-table';
import {
  BLACKLIST_LABELS,
  PAGE_SIZE,
  useSecurityData,
  when,
} from '@/components/admin/security/shared';
import { useConfirm } from '@/components/admin/ui/confirm-dialog';
import { StatusPill } from '@/components/ui/bento';
import { useAuth } from '@/hooks/use-auth';
import { hasPermission } from '@/lib/admin/access';
import { getApiErrorMessage } from '@/lib/api/errors';
import {
  getBlacklist,
  getBlacklistHistory,
  removeFromBlacklist,
  type BlacklistEntry,
} from '@/lib/api/security';

const CHANGE = {
  ADDED: { tone: 'danger', label: 'Blocked' },
  UPDATED: { tone: 'info', label: 'Changed' },
  REMOVED: { tone: 'success', label: 'Unblocked' },
} as const;

export default function BlacklistPage() {
  const { user } = useAuth();
  const canEdit = hasPermission(user, 'security:edit');
  const { confirm, dialog } = useConfirm();
  const [view, setView] = useState<'active' | 'ended' | 'history'>('active');
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<BlacklistEntry | 'new' | null>(null);

  const show = (next: typeof view) => {
    setView(next);
    setPage(1);
  };

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="flex gap-1">
          {(
            [
              ['active', 'Blocked now'],
              ['ended', 'Ended'],
              ['history', 'Change history'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => show(key)}
              className={`chip ${view === key ? 'chip-active' : ''}`}
            >
              {label}
            </button>
          ))}
        </div>
        {view !== 'history' && (
          <form
            className="flex flex-1 flex-wrap gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              setSearch(typed);
              setPage(1);
            }}
          >
            <select
              aria-label="Type"
              value={type}
              onChange={(e) => {
                setType(e.target.value);
                setPage(1);
              }}
              className="field-input w-40"
            >
              <option value="">All types</option>
              {Object.entries(BLACKLIST_LABELS).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <input
              aria-label="Search the blacklist"
              value={typed}
              placeholder="Search and press Enter"
              onChange={(e) => setTyped(e.target.value)}
              className="field-input min-w-[12rem] flex-1"
            />
          </form>
        )}
        {canEdit && (
          <button type="button" onClick={() => setEditing('new')} className="btn btn-primary">
            <Plus className="h-4 w-4" />
            Block someone
          </button>
        )}
      </div>
      {view === 'history' ? (
        <History page={page} onPageChange={setPage} />
      ) : (
        <Entries
          query={{ status: view, type, search, page, limit: PAGE_SIZE }}
          onPageChange={setPage}
          canEdit={canEdit}
          editing={editing}
          setEditing={setEditing}
          confirmRemove={(entry) =>
            confirm({
              title: `Unblock ${entry.value}?`,
              description: 'They can order again at once.',
              confirmLabel: 'Unblock',
              tone: 'neutral',
            })
          }
        />
      )}
      {view === 'history' && editing === 'new' && (
        <BlockDialog onClose={() => setEditing(null)} onSaved={() => show('active')} />
      )}
      {dialog}
    </>
  );
}

function Entries({
  query,
  onPageChange,
  canEdit,
  editing,
  setEditing,
  confirmRemove,
}: {
  query: Record<string, string | number>;
  onPageChange: (page: number) => void;
  canEdit: boolean;
  editing: BlacklistEntry | 'new' | null;
  setEditing: (next: BlacklistEntry | null) => void;
  confirmRemove: (entry: BlacklistEntry) => Promise<boolean>;
}) {
  const result = useSecurityData(getBlacklist, query);

  const remove = async (entry: BlacklistEntry) => {
    if (!(await confirmRemove(entry))) {
      return;
    }
    try {
      await removeFromBlacklist(entry.id);
      toast.success(`${entry.value} can order again`);
      await result.reload();
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Could not unblock'));
    }
  };

  return (
    <>
      <ListTable
        result={result}
        columns={['Blocked', 'Reason', 'Until', 'Added by', '']}
        noun="restrictions"
        empty={query.status === 'active' ? 'Nobody is blocked' : 'No ended restrictions'}
        onPageChange={onPageChange}
        row={(e) => (
          <tr key={e.id}>
            <td>
              <p className="text-xs text-gray-500">{BLACKLIST_LABELS[e.type]}</p>
              <p className="font-mono text-gray-900">{e.value}</p>
            </td>
            <td className="max-w-xs break-words text-gray-600">{e.reason}</td>
            <td className="whitespace-nowrap text-gray-600">
              {!e.isActive ? 'Unblocked' : e.expiresAt ? when(e.expiresAt) : 'Permanent'}
            </td>
            <td className="text-gray-600">
              {e.automatic ? <StatusPill>Automatic</StatusPill> : (e.createdByName ?? 'Staff')}
              <p className="text-xs text-gray-500">{when(e.updatedAt)}</p>
            </td>
            <td className="whitespace-nowrap text-right">
              {canEdit && e.inForce && (
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(e)}
                    className="btn btn-soft btn-sm"
                  >
                    Change
                  </button>
                  <button type="button" onClick={() => remove(e)} className="btn btn-soft btn-sm">
                    Unblock
                  </button>
                </div>
              )}
            </td>
          </tr>
        )}
      />
      {editing && (
        <BlockDialog
          entry={editing === 'new' ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={result.reload}
        />
      )}
    </>
  );
}

function History({ page, onPageChange }: { page: number; onPageChange: (page: number) => void }) {
  const result = useSecurityData(getBlacklistHistory, { page, limit: PAGE_SIZE });
  return (
    <ListTable
      result={result}
      columns={['Time', 'Change', 'Value', 'Reason', 'Until', 'By']}
      noun="changes"
      empty="No changes yet"
      onPageChange={onPageChange}
      row={(h) => (
        <tr key={h.id}>
          <td className="whitespace-nowrap text-xs text-gray-500">{when(h.createdAt)}</td>
          <td>
            <StatusPill tone={CHANGE[h.action].tone}>{CHANGE[h.action].label}</StatusPill>
          </td>
          <td>
            <p className="text-xs text-gray-500">{BLACKLIST_LABELS[h.type]}</p>
            <p className="font-mono text-gray-900">{h.value}</p>
          </td>
          <td className="max-w-xs break-words text-gray-600">{h.reason}</td>
          <td className="whitespace-nowrap text-gray-600">
            {h.action === 'REMOVED' ? 'Ended' : h.expiresAt ? when(h.expiresAt) : 'Permanent'}
          </td>
          <td className="text-gray-600">{h.actorName ?? 'Automatic'}</td>
        </tr>
      )}
    />
  );
}
