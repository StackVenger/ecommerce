'use client';

import { useEffect, useState } from 'react';

import {
  CaptchaSection,
  DuplicatesSection,
  LimitsSection,
  RetentionSection,
  RiskSection,
} from '@/components/admin/security/settings-form';
import { LoadError, useSecurityData } from '@/components/admin/security/shared';
import { SkeletonBlock } from '@/components/ui/bento';
import { useAuth } from '@/hooks/use-auth';
import { hasPermission } from '@/lib/admin/access';
import { getSecuritySettings, type SecuritySettings } from '@/lib/api/security';

export default function SecuritySettingsPage() {
  const { user } = useAuth();
  const { data, error, reload } = useSecurityData(getSecuritySettings, {});
  const [settings, setSettings] = useState<SecuritySettings | null>(null);
  useEffect(() => setSettings(data), [data]);

  if (error) {
    return <LoadError message={error} onRetry={reload} />;
  }
  if (!settings) {
    return (
      <div className="space-y-6" role="status" aria-label="Loading settings">
        <SkeletonBlock className="h-80" />
        <SkeletonBlock className="h-56" />
      </div>
    );
  }
  const props = {
    settings,
    canEdit: hasPermission(user, 'security:edit'),
    onSaved: setSettings,
  };
  return (
    <div className="space-y-6">
      <LimitsSection {...props} />
      <DuplicatesSection {...props} />
      <RiskSection {...props} />
      <CaptchaSection {...props} />
      <RetentionSection {...props} />
    </div>
  );
}
