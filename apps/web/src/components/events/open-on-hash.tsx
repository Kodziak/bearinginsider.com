'use client';

import { useEffect } from 'react';

/** Opens the `<details>` the URL hash points at, so links to /incidents#id land on it unfolded. */
export function OpenOnHash() {
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      const el = id ? document.getElementById(id) : null;
      if (el instanceof HTMLDetailsElement && !el.dataset.opened) {
        // Already painted open by :target on first load; this only hands control to [open].
        el.open = true;
        el.dataset.opened = '';
      }
    };
    open();
    window.addEventListener('hashchange', open);
    return () => window.removeEventListener('hashchange', open);
  }, []);
  return null;
}
