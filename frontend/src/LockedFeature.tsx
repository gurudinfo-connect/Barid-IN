import React, { useEffect } from 'react';
import { Ic, useToast } from './ui';
import { FeatureKey, FEATURES, LOCK_MESSAGE } from './subscription';

/**
 * Subscription lock (frontend-only). Shows the "locked" card on top and the real page underneath it,
 * dimmed and completely non-interactive (no clicks, typing, focus or screen-reader access).
 * Also pops the upgrade notification when the page opens.
 */
export default function LockedFeature({ feature, children }: { feature: FeatureKey; children?: React.ReactNode }) {
  const toast = useToast();
  useEffect(() => { toast(LOCK_MESSAGE, 'error'); }, []);   // eslint-disable-line
  return <>
    <section className="card" style={{ textAlign: 'center', padding: 32, maxWidth: 520, margin: '8px auto 20px' }} role="alert">
      <div style={{ fontSize: 40 }}><Ic n="lock" /></div><h3>{FEATURES[feature].label} is locked</h3><p className="sub">{LOCK_MESSAGE}</p></section>
    {children && <div className="locked-body" aria-hidden="true" {...({ inert: '' } as any)}>{children}</div>}
  </>;
}
