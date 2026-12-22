import React, { useEffect } from 'react';
import { Ic, useToast } from './ui';
import { FeatureKey, FEATURES, LOCK_MESSAGE } from './subscription';

/** Shown in place of a page whose feature is locked by the subscription plan (frontend-only). Also pops the upgrade notification. */
export default function LockedFeature({ feature }: { feature: FeatureKey }) {
  const toast = useToast();
  useEffect(() => { toast(LOCK_MESSAGE, 'error'); }, []);   // eslint-disable-line
  return <section className="card" style={{ textAlign: 'center', padding: 40, maxWidth: 520, margin: '40px auto' }} role="alert">
    <div style={{ fontSize: 40 }}><Ic n="lock" /></div><h3>{FEATURES[feature].label} is locked</h3><p className="sub">{LOCK_MESSAGE}</p></section>;
}
