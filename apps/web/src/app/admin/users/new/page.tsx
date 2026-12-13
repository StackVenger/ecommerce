'use client';

import { ArrowLeft, UserPlus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { PageHeader, SectionHeader } from '@/components/ui/bento';
import { PasswordInput } from '@/components/ui/password-input';
import { useAuth } from '@/hooks/use-auth';
import { apiClient } from '@/lib/api/client';
import { getApiErrorMessage } from '@/lib/api/errors';

/** Roles an admin may give; admin roles are offered to super admins only (the API checks too). */
const ROLE_OPTIONS = [
  { value: 'CUSTOMER', label: 'Customer', staff: false },
  { value: 'VENDOR', label: 'Vendor', staff: false },
  { value: 'ADMIN', label: 'Admin', staff: true },
  { value: 'SUPER_ADMIN', label: 'Super admin', staff: true },
];

const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,}$/;

export default function NewUserPage() {
  const router = useRouter();
  const { user } = useAuth();
  const isSuperAdmin = (user as { role?: string } | null)?.role === 'SUPER_ADMIN';
  const roles = ROLE_OPTIONS.filter((r) => isSuperAdmin || !r.staff);
  // Custom roles from Admin > Roles: an admin account limited to that role.
  const [customRoles, setCustomRoles] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    if (!isSuperAdmin) {
      return;
    }
    apiClient
      .get('/admin/roles')
      .then(({ data }) => {
        const all = (data.data ?? data ?? []) as Array<{
          id: string;
          name: string;
          builtIn?: boolean;
        }>;
        setCustomRoles(all.filter((r) => !r.builtIn));
      })
      .catch(() => setCustomRoles([]));
  }, [isSuperAdmin]);

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    role: 'CUSTOMER',
  });
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = (key: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => ({ ...prev, [key]: '' }));
  };

  const validate = (): boolean => {
    const next: Record<string, string> = {};
    if (!form.firstName.trim()) {
      next.firstName = 'First name is required';
    }
    if (!form.lastName.trim()) {
      next.lastName = 'Last name is required';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      next.email = 'Enter a valid email address';
    }
    if (!PASSWORD_RULE.test(form.password)) {
      next.password =
        'At least 8 characters, with an uppercase letter, a lowercase letter and a number';
    }
    if (!form.confirmPassword) {
      next.confirmPassword = 'Please type the password again';
    } else if (form.confirmPassword !== form.password) {
      next.confirmPassword = 'The passwords do not match';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) {
      return;
    }
    setSaving(true);
    try {
      // "staff:<id>" = an admin account with that custom role.
      const staffRoleId = form.role.startsWith('staff:') ? form.role.slice(6) : undefined;
      const { data } = await apiClient.post('/admin/users', {
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        password: form.password,
        role: staffRoleId ? 'ADMIN' : form.role,
        ...(staffRoleId ? { staffRoleId } : {}),
        ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
      });
      const created = data.data ?? data;
      toast.success(`User ${created.email ?? form.email} created`);
      router.push(created.id ? `/admin/users/${created.id}` : '/admin/users');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to create user'));
    } finally {
      setSaving(false);
    }
  };

  const field = (
    key: keyof typeof form,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <div>
      <label className="field-label" htmlFor={`new-user-${key}`}>
        {label}
      </label>
      <input
        id={`new-user-${key}`}
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        className="field-input"
        aria-invalid={Boolean(errors[key])}
        {...props}
      />
      {errors[key] && <p className="mt-1 text-xs text-rose-600">{errors[key]}</p>}
    </div>
  );

  return (
    <div>
      <PageHeader
        eyebrow={
          <Link
            href="/admin/users"
            className="mb-1 inline-flex w-fit items-center gap-1.5 text-sm text-gray-500 transition-colors hover:text-primary"
          >
            <ArrowLeft className="h-3.5 w-3.5" strokeWidth={2.5} /> Users
          </Link>
        }
        title="Add User"
        description="Create an account for a customer or a member of staff."
      />

      <form onSubmit={handleSubmit} className="bento-card mb-6 p-6 sm:p-8" noValidate>
        <SectionHeader title="New user" caption="Profile & access" icon={UserPlus} />
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {field('firstName', 'First name', { autoComplete: 'off', required: true })}
          {field('lastName', 'Last name', { autoComplete: 'off', required: true })}
          {field('email', 'Email', { type: 'email', autoComplete: 'off', required: true })}
          {field('phone', 'Phone (optional)', { type: 'tel', placeholder: '01XXXXXXXXX' })}
          <div>
            <label className="field-label" htmlFor="new-user-password">
              Password
            </label>
            <PasswordInput
              id="new-user-password"
              value={form.password}
              onChange={(v) => set('password', v)}
              autoComplete="new-password"
              error={errors.password}
              required
            />
          </div>
          <div>
            <label className="field-label" htmlFor="new-user-confirmPassword">
              Confirm password
            </label>
            <PasswordInput
              id="new-user-confirmPassword"
              value={form.confirmPassword}
              onChange={(v) => set('confirmPassword', v)}
              autoComplete="new-password"
              error={errors.confirmPassword}
              required
            />
          </div>
          <div>
            <label className="field-label" htmlFor="new-user-role">
              Role
            </label>
            <select
              id="new-user-role"
              value={form.role}
              onChange={(e) => set('role', e.target.value)}
              className="field-input"
            >
              {roles.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
              {customRoles.length > 0 && (
                <optgroup label="Custom roles (admin access)">
                  {customRoles.map((r) => (
                    <option key={r.id} value={`staff:${r.id}`}>
                      {r.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
            {form.role.startsWith('staff:') && (
              <p className="mt-1 text-xs text-gray-500">
                An admin account limited to this role&apos;s permissions.
              </p>
            )}
            {!isSuperAdmin && (
              <p className="mt-1 text-xs text-gray-500">Only a super admin can add admins.</p>
            )}
          </div>
          <div className="col-span-full flex justify-end gap-3 border-t border-gray-200 pt-5">
            <Link href="/admin/users" className="btn btn-secondary">
              Cancel
            </Link>
            <button type="submit" disabled={saving} className="btn btn-primary">
              {saving ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
