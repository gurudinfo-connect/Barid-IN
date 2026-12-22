import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { Ic, useToast } from './ui';

export const UPGRADE_MESSAGE = 'Sorry, subscribe to a higher plan to access this feature.';

/** What the current subscription unlocks. The server enforces the same rules; this only drives the lock icons and the message. */
export function usePlan() {
  const toast = useToast();
  const q = useQuery({ queryKey: ['plan'], queryFn: () => api('/plan'), staleTime: 60000 });
  return {
    loading: q.isLoading,
    callsLocked: q.data?.features?.calls === false,
    bulkMailLocked: q.data?.features?.bulk_mail === false,
    upgrade: () => toast(UPGRADE_MESSAGE, 'error'),
  };
}

export const LockBadge = () => <span className="lock-badge"><Ic n="lock" /></span>;
