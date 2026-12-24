'use client';

import { ArrowLeft, KeyRound, Pencil, ShoppingBag, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { OrderStatusPill } from '@/components/admin/orders/order-status';
import { useConfirm } from '@/components/admin/ui/confirm-dialog';
import { AccountStatusPill, RolePill } from '@/components/admin/users/user-pills';
import { EmptyState, LoadingState, PageHeader, SectionHeader } from '@/components/ui/bento';
import { PasswordInput } from '@/components/ui/password-input';
import { UserAvatar } from '@/components/ui/user-avatar';
import { useAuth } from '@/hooks/use-auth';
import { accountActions, deleteAccountDescription } from '@/lib/admin/account-actions';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';
import { signInAgainAfterPasswordChange } from '@/lib/auth-redirect';

interface UserDetail {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
  avatar: string | null;
  phone: string | null;
  role: string;
  status: string;
  /** Custom staff role (Admin > Roles), for admins. */
  staffRole?: { id: string; name: string } | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
  addresses: Array<{
    id: string;
    street: string;
    city: string;
    division: string;
    postalCode: string;
  }>;
  orders: Array<{
    id: string;
    orderNumber: string;
    totalAmount: number | string;
    status: string;
    createdAt: string;
  }>;
  _count: { orders: number; reviews: number };
}

const ROLES = ['CUSTOMER', 'VENDOR', 'ADMIN', 'SUPER_ADMIN'];

export default function AdminUserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [user, setUser] = useState<UserDetail | null>(null);
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    role: '',
    staffRoleId: '',
  });
  // Custom staff roles: only a super admin may give them (the API checks too).
  const { user: viewer } = useAuth();
  const isSuperAdmin = (viewer as { role?: string } | null)?.role === 'SUPER_ADMIN';
  const [staffRoles, setStaffRoles] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  // Reset password: a new password for the user (signs them out everywhere).
  const [resetting, setResetting] = useState(false);
  const [resetForm, setResetForm] = useState({ password: '', confirm: '' });
  const [resetErrors, setResetErrors] = useState<{ password?: string; confirm?: string }>({});
  const [resetSaving, setResetSaving] = useState(false);
  const { confirm, dialog: confirmDialog } = useConfirm();

  useEffect(() => {
    apiClient
      .get(`/admin/users/${id}`)
      .then(({ data }) => {
        const u = data.data ?? data;
        setUser(u);
        setForm({
          firstName: u.firstName,
          lastName: u.lastName,
          email: u.email,
          phone: u.phone ?? '',
          role: u.role,
          staffRoleId: u.staffRole?.id ?? '',
        });
      })
      .catch((err) => toast.error(getApiErrorMessage(err, 'Failed to load user')))
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    apiClient
      .get('/admin/roles')
      .then(({ data }) => {
        const all = (data.data ?? data ?? []) as Array<{
          id: string;
          name: string;
          builtIn?: boolean;
        }>;
        setStaffRoles(all.filter((r) => !r.builtIn));
      })
      .catch(() => setStaffRoles([]));
  }, []);

  const handleSave = async () => {
    setSaving(true);
    try {
      const { staffRoleId, ...profile } = form;
      await apiClient.patch(`/admin/users/${id}`, {
        ...profile,
        // Only super admins may set it, and it applies to admins only.
        ...(isSuperAdmin && form.role === 'ADMIN' ? { staffRoleId: staffRoleId || null } : {}),
      });
      toast.success('User updated');
      setEditing(false);
      const { data } = await apiClient.get(`/admin/users/${id}`);
      setUser(data.data ?? data);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to update user'));
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async () => {
    const next: { password?: string; confirm?: string } = {};
    if (!/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/.test(resetForm.password)) {
      next.password =
        'At least 8 characters, with an uppercase letter, a lowercase letter and a number';
    }
    if (resetForm.confirm !== resetForm.password) {
      next.confirm = 'The passwords do not match';
    }
    setResetErrors(next);
    if (Object.keys(next).length > 0) {
      return;
    }
    setResetSaving(true);
    try {
      await apiClient.patch(`/admin/users/${id}/password`, { password: resetForm.password });
      if (viewer?.id === id) {
        signInAgainAfterPasswordChange('/admin');
        return;
      }
      toast.success('Password reset. The user has been signed out everywhere.');
      setResetting(false);
      setResetForm({ password: '', confirm: '' });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to reset password'));
    } finally {
      setResetSaving(false);
    }
  };

  const handleDelete = async () => {
    const ok = await confirm({
      title: 'Delete this user?',
      description: deleteAccountDescription(user?._count?.orders ?? 0),
      confirmLabel: 'Delete',
      tone: 'danger',
    });
    if (!ok) {
      return;
    }
    try {
      await apiClient.delete(`/admin/users/${id}`);
      toast.success('User deleted');
      router.push('/admin/users');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete user'));
    }
  };

  if (loading) {
    return <LoadingState label="Loading user details" className="min-h-[400px]" />;
  }

  if (!user) {
    return (
      <EmptyState
        icon={UserRound}
        title="User not found"
        action={
          <Link href="/admin/users" className="btn btn-soft">
            <ArrowLeft className="h-4 w-4" strokeWidth={2.5} /> Back to users
          </Link>
        }
      />
    );
  }

  const can = accountActions(
    { id: user.id, role: user.role, orderCount: user._count?.orders ?? 0 },
    viewer as { id?: string; role?: string } | null,
  );

  return (
    <div>
      {confirmDialog}
      <PageHeader
        eyebrow={
          <Link
            href="/admin/users"
            className="mb-1 inline-flex w-fit items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-gray-400 transition-colors hover:text-gray-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.5} /> Users
          </Link>
        }
        title={
          <span className="flex items-center gap-3">
            <UserAvatar src={user.avatar} className="h-12 w-12" />
            {user.firstName} {user.lastName}
          </span>
        }
        description={user.email}
        actions={
          <>
            <button
              type="button"
              onClick={() => {
                setResetting(!resetting);
                setResetErrors({});
              }}
              className={`btn ${resetting ? 'btn-soft' : 'btn-secondary'}`}
            >
              <KeyRound className="h-4 w-4" strokeWidth={2.25} />
              {resetting ? 'Cancel reset' : 'Reset password'}
            </button>
            <button
              type="button"
              onClick={() => setEditing(!editing)}
              className={`btn ${editing ? 'btn-soft' : 'btn-secondary'}`}
            >
              {editing ? 'Cancel' : 'Edit'}
            </button>
            {!can.isSelf && (
              <button
                type="button"
                onClick={handleDelete}
                className="btn btn-danger-soft"
                disabled={!can.canDelete}
                title={can.deleteBlocked ?? undefined}
              >
                Delete
              </button>
            )}
          </>
        }
      />

      {resetting && (
        <div className="bento-card mb-6 p-6 sm:p-8">
          <SectionHeader
            title="Reset password"
            caption="The user is signed out everywhere"
            icon={KeyRound}
          />
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <label className="field-label" htmlFor="reset-password">
                New password
              </label>
              <PasswordInput
                id="reset-password"
                value={resetForm.password}
                onChange={(v) => setResetForm({ ...resetForm, password: v })}
                autoComplete="new-password"
                error={resetErrors.password}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="reset-password-confirm">
                Confirm new password
              </label>
              <PasswordInput
                id="reset-password-confirm"
                value={resetForm.confirm}
                onChange={(v) => setResetForm({ ...resetForm, confirm: v })}
                autoComplete="new-password"
                error={resetErrors.confirm}
              />
            </div>
            <div className="col-span-full flex justify-end border-t border-gray-200 pt-5">
              <button
                type="button"
                onClick={handleResetPassword}
                disabled={resetSaving}
                className="btn btn-primary"
              >
                {resetSaving ? 'Saving...' : 'Set New Password'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Form or Info Display */}
      {editing ? (
        <div className="bento-card mb-6 p-6 sm:p-8">
          <SectionHeader title="Edit user" caption="Profile & access" icon={Pencil} />
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
            <div>
              <label className="field-label" htmlFor="user-first-name">
                First Name
              </label>
              <input
                id="user-first-name"
                type="text"
                value={form.firstName}
                onChange={(e) => setForm({ ...form, firstName: e.target.value })}
                className="field-input"
              />
            </div>
            <div>
              <label className="field-label" htmlFor="user-last-name">
                Last Name
              </label>
              <input
                id="user-last-name"
                type="text"
                value={form.lastName}
                onChange={(e) => setForm({ ...form, lastName: e.target.value })}
                className="field-input"
              />
            </div>
            <div>
              <label className="field-label" htmlFor="user-email">
                Email
              </label>
              <input
                id="user-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="field-input"
              />
            </div>
            <div>
              <label className="field-label" htmlFor="user-phone">
                Phone
              </label>
              <input
                id="user-phone"
                type="tel"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="field-input"
                placeholder="+880 1XXX-XXXXXX"
              />
            </div>
            <div>
              <label className="field-label" htmlFor="user-role">
                Role
              </label>
              <select
                id="user-role"
                value={form.role}
                onChange={(e) => setForm({ ...form, role: e.target.value })}
                className="field-input"
              >
                {ROLES.filter(
                  (r) => isSuperAdmin || !['ADMIN', 'SUPER_ADMIN'].includes(r) || r === form.role,
                ).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
            {isSuperAdmin && form.role === 'ADMIN' && (
              <div>
                <label className="field-label" htmlFor="user-staff-role">
                  Staff role
                </label>
                <select
                  id="user-staff-role"
                  value={form.staffRoleId}
                  onChange={(e) => setForm({ ...form, staffRoleId: e.target.value })}
                  className="field-input"
                >
                  <option value="">Full admin access</option>
                  {staffRoles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-gray-500">
                  A staff role limits this admin to its permissions. Create roles in Admin → Roles.
                </p>
              </div>
            )}
            <div className="col-span-full flex justify-end border-t border-foreground/[0.04] pt-5">
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="btn btn-primary"
              >
                {saving ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="mb-6 grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-6">
          <div className="bento-card flex flex-col justify-between gap-3 p-5">
            <p className="eyebrow">Role</p>
            <RolePill role={user.role} className="w-fit" />
            {user.role === 'ADMIN' && (
              <p className="text-xs text-gray-500">{user.staffRole?.name ?? 'Full admin access'}</p>
            )}
          </div>
          <div className="bento-card flex flex-col justify-between gap-3 p-5">
            <p className="eyebrow">Status</p>
            <AccountStatusPill status={user.status} className="w-fit" />
          </div>
          <div className="bento-card flex flex-col justify-between gap-2 p-5">
            <p className="eyebrow">Orders</p>
            <p className="stat-value text-3xl">{user._count.orders}</p>
          </div>
          <div className="bento-card flex flex-col justify-between gap-2 p-5">
            <p className="eyebrow">Reviews</p>
            <p className="stat-value text-3xl">{user._count.reviews}</p>
          </div>
          <div className="bento-card flex flex-col justify-between gap-2 p-5">
            <p className="eyebrow">Joined</p>
            <p className="text-sm font-black text-gray-900">
              {new Date(user.createdAt).toLocaleDateString()}
            </p>
          </div>
          <div className="bento-card flex flex-col justify-between gap-2 p-5">
            <p className="eyebrow">Last Login</p>
            <p className="text-sm font-black text-gray-900">
              {user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString() : 'Never'}
            </p>
          </div>
        </div>
      )}

      {/* Recent Orders */}
      <section className="bento-card p-6 sm:p-8">
        <SectionHeader title="Recent Orders" caption="Order history" icon={ShoppingBag} />
        {user.orders.length === 0 ? (
          <p className="rounded-[1.5rem] bg-gray-50 py-10 text-center text-sm font-bold text-gray-400">
            No orders yet
          </p>
        ) : (
          <div className="-mx-3 overflow-x-auto">
            <table className="bento-table min-w-[520px]">
              <thead>
                <tr>
                  <th>Order #</th>
                  <th className="text-right">Total</th>
                  <th className="text-center">Status</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {user.orders.map((order) => (
                  <tr key={order.id}>
                    <td className="whitespace-nowrap text-sm font-black text-gray-900">
                      {order.orderNumber}
                    </td>
                    <td className="whitespace-nowrap text-right text-sm font-black tabular-nums text-gray-900">
                      ৳{Number(order.totalAmount ?? 0).toLocaleString('en-IN')}
                    </td>
                    <td className="text-center">
                      <OrderStatusPill status={order.status} />
                    </td>
                    <td className="whitespace-nowrap text-xs font-bold text-gray-500">
                      {new Date(order.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
