'use client';

import { useCallback, useEffect, useState } from 'react';

import { CourierSettingsCard } from '@/components/admin/settings/courier-settings-card';
import { SkeletonBlock } from '@/components/ui/bento';
import { useAuth } from '@/hooks/use-auth';
import { hasPermission } from '@/lib/admin/access';
import { getCourierConfigs, type CourierConfig } from '@/lib/api/couriers';
import { getApiErrorMessage } from '@/lib/api/errors';

export default function CourierSettingsPage() {
  const { user } = useAuth();
  const [configs, setConfigs] = useState<CourierConfig[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setConfigs(await getCourierConfigs());
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not load the courier settings'));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-heading text-lg font-semibold text-gray-900">Couriers</h2>
        <p className="mt-1 max-w-2xl text-sm text-gray-600">
          Connect a courier to see how often a customer accepts their parcels before you ship. New
          orders are checked automatically in the background. Keys are stored encrypted and never
          shown again.
        </p>
      </div>

      {error ? (
        <div className="flex flex-wrap items-center gap-3 text-sm text-gray-600" role="alert">
          {error}
          <button type="button" onClick={load} className="btn btn-soft btn-sm">
            Try again
          </button>
        </div>
      ) : !configs ? (
        <div className="space-y-4" role="status" aria-label="Loading courier settings">
          <SkeletonBlock className="h-64" />
          <SkeletonBlock className="h-64" />
        </div>
      ) : (
        configs.map((config) => (
          <CourierSettingsCard
            key={config.courier}
            config={config}
            canEdit={hasPermission(user, 'settings:edit')}
            onChange={(next) =>
              setConfigs((prev) => prev!.map((c) => (c.courier === next.courier ? next : c)))
            }
          />
        ))
      )}
    </div>
  );
}
