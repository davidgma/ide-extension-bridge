/**
 * Dynamic Favicon React Adapter Hook.
 * Delegates DOM `<link>` favicon updates to the encapsulated FaviconController service so the
 * browser tab icon switches cleanly between black (standalone/disconnected) and deep red
 * (#dc2626, Clockie H2 bridge connected).
 *
 * Official Documentation:
 * - React useEffect: https://react.dev/reference/react/useEffect
 * - HTML <link rel="icon"> on MDN: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/rel#icon
 */

import { useEffect } from 'react';
import { faviconController } from '../services/FaviconController';

export { FaviconController, faviconController } from '../services/FaviconController';

/**
 * Synchronizes the page favicon with the active Clockie H2 extension bridge state.
 *
 * @param isBridgeActive - True when the extension bridge is connected; false otherwise.
 */
export function useDynamicFavicon(isBridgeActive: boolean): void {
  useEffect(() => {
    faviconController.sync(isBridgeActive);
  }, [isBridgeActive]);
}
