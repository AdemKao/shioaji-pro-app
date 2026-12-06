import { beforeEach, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ known: false, refresh: vi.fn() }));
vi.mock('../server-info-store', () => ({ knownServerInfo: () => m.known ? { simulation: true } : undefined }));
vi.mock('../protection-env', () => ({ refreshProtectionEnv: m.refresh }));
import { ensureOverlayServerInfo } from './overlay-server-info';
beforeEach(() => { m.known = false; m.refresh.mockReset(); });
it('coalesces unknown-mode Web chart requests and never repeats known metadata reads', async () => {
    let resolve!: () => void;
    m.refresh.mockImplementationOnce(() => new Promise<void>(r => { resolve = r; }));
    const first = ensureOverlayServerInfo();
    expect(ensureOverlayServerInfo()).toBe(first);
    expect(m.refresh).toHaveBeenCalledTimes(1);
    resolve(); await first;
    m.known = true;
    await ensureOverlayServerInfo();
    expect(m.refresh).toHaveBeenCalledTimes(1);
});
it('allows a later attempt after a metadata failure without a polling loop', async () => {
    // refreshProtectionEnv deliberately resolves on failure.
    m.refresh.mockResolvedValue(undefined);
    await ensureOverlayServerInfo();
    expect(m.refresh).toHaveBeenCalledTimes(1);
    await ensureOverlayServerInfo();
    expect(m.refresh).toHaveBeenCalledTimes(2);
});
