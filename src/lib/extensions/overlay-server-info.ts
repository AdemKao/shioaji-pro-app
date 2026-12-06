import { knownServerInfo } from '../server-info-store';
import { refreshProtectionEnv } from '../protection-env';

// Web popouts have no HUD polling /info. Share one read across enabled charts;
// this is local server metadata, never a broker/accounting refresh.
let pending: Promise<void> | undefined;
export function ensureOverlayServerInfo(): Promise<void> {
    if (knownServerInfo()) return Promise.resolve();
    return pending ??= refreshProtectionEnv().finally(() => { pending = undefined; });
}
