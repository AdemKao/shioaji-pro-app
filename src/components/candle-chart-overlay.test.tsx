import { createElement } from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { kbars } from './chart-session.test-harness';
import type { TradingOverlayData } from '../lib/extensions/shioaji-overlay';

const mocks = vi.hoisted(() => {
    const storage = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v), removeItem: (k: string) => storage.delete(k) };
    (globalThis as any).window = Object.assign(globalThis, { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, location: { search: '', href: 'http://x/' } });
    (globalThis as any).document = { addEventListener() {}, removeEventListener() {}, createElement: () => ({ style: {}, getContext: () => null }), body: {} };
    return { update: vi.fn(), dispose: vi.fn(), fetch: vi.fn(), version: 7,
        account: { account_type: 'S', broker_id: 'B', account_id: 'A', signed: true, person_id: '', username: '' } };
});
vi.mock('lightweight-charts', async () => (await import('./chart-session.test-harness')).lwMock());
vi.mock('../lib/extensions/chart-overlay-renderer', () => ({ createChartOverlayRenderer: () => ({ update: mocks.update, dispose: mocks.dispose }) }));
vi.mock('../lib/trade', () => ({ notify() {}, placeQuickOrder: vi.fn() }));
vi.mock('../lib/shioaji', () => ({ cancelOrder: vi.fn(), updateOrderPrice: vi.fn() }));
vi.mock('../hooks/use-stream', () => ({ useQuote: () => undefined }));
vi.mock('../lib/runtime', async importOriginal => ({ ...await importOriginal<object>(), getApiBase: () => 'fixture' }));
vi.mock('../lib/chart-history', () => ({ fetchChartHistory: (...args: unknown[]) => mocks.fetch(...args), nextChartHistoryRevision: () => 1 }));
vi.mock('../lib/account-store', () => ({ ensureAccounts() {}, getAccountState: () => ({ accounts: [mocks.account] }),
    useAccounts: () => ({ accounts: [mocks.account], selectedStock: mocks.account, selectedFutures: null }) }));
vi.mock('../lib/server-info-store', async importOriginal => ({ ...await importOriginal<typeof import('../lib/server-info-store')>(),
    useServerInfo: () => ({ simulation: true }), getServerModeVersion: () => mocks.version }));
import { CandleChart } from './candle-chart';
import { setPrivacyMode, setPrivacyMoney } from '../lib/privacy';
const contract = { code: '2330', exchange: 'TSE', security_type: 'STK', target_code: null } as const;
const time = Date.parse('2026-12-04T01:00:00Z') / 1000;
function data(): TradingOverlayData {
    const q = { updatedAt: Date.parse('2026-12-04T01:01:00Z'), environmentVersion: 7, needsReconcile: false, error: null, reasons: [] };
    return { environment: { base: 'fixture', simulation: true, version: mocks.version }, queries: { orders: { ...q }, positions: { ...q } },
        trades: [{ contract, account: mocks.account, order: { id: 'o', seqno: '', ordno: '', action: 'Buy', price: 100, quantity: 1, order_lot: 'Common' },
            status: { id: 'o', status: 'Filled', status_code: '', order_quantity: 1, deal_quantity: 1, cancel_quantity: 0, modified_price: 0, msg: '', deals: [{ seq: 'f', ts: time, price: 101, quantity: 1 }] } }],
        positions: [{ id: 1, account: mocks.account, code: '2330', direction: 'Buy', quantity: 1000, price: 101, last_price: 102, pnl: 1000, yd_quantity: 0, cond: 'Cash' }] };
}
let root: ReactTestRenderer | undefined;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => {}); };
function mount(props: Partial<React.ComponentProps<typeof CandleChart>> = {}) {
    act(() => { root = create(createElement(CandleChart, { contract, overlayData: data(), ...props }), {
        createNodeMock: () => ({ clientWidth: 800, clientHeight: 400, getBoundingClientRect: () => ({ width: 800, height: 400, left: 0, top: 0 }), addEventListener() {}, removeEventListener() {}, style: {} }),
    }); });
    return root!;
}
const output = () => mocks.update.mock.lastCall?.[0];
beforeEach(() => {
    vi.clearAllMocks(); mocks.version = 7;
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('requestAnimationFrame', (cb: any) => setTimeout(cb, 0));
    vi.stubGlobal('cancelAnimationFrame', clearTimeout);
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} unobserve() {} });
    mocks.fetch.mockResolvedValue(kbars([['2026-12-04T09:00:00', '2026-12-04T09:10:00', () => 101]]));
    setPrivacyMode(false); setPrivacyMoney(false);
});
afterEach(() => { act(() => { root?.unmount(); }); root = undefined; vi.unstubAllGlobals(); });

it('opts in independently to actual fills and costs without another history/account request', async () => {
    const r = mount(); await flush();
    expect(output()).toMatchObject({ markers: [], priceLines: [] });
    const press = (label: string) => act(() => r.root.find(n => n.type === 'button' && n.props['aria-label'] === label).props.onClick());
    press('永豐成交足跡'); await flush();
    expect(output().markers).toHaveLength(1); expect(output().priceLines).toEqual([]);
    press('永豐持倉平均成本'); await flush();
    expect(output().priceLines).toHaveLength(1);
    expect(r.root.findByProps({ role: 'status' }).children.join('')).toContain('非完整歷史');
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    press('永豐成交足跡'); press('永豐持倉平均成本'); await flush();
    expect(output()).toMatchObject({ markers: [], priceLines: [] });
});

it('clears sensitive drawings under either privacy switch and disposes on close', async () => {
    const r = mount({ overlaySettings: { fills: true, cost: true } }); await flush();
    expect(output().markers).toHaveLength(1);
    act(() => setPrivacyMode(true)); await flush();
    expect(output()).toMatchObject({ markers: [], priceLines: [] });
    expect(r.root.findByProps({ role: 'status' }).props.title).not.toContain('2026');
    act(() => { setPrivacyMode(false); setPrivacyMoney(true); }); await flush();
    expect(output()).toMatchObject({ markers: [], priceLines: [] });
    act(() => { r.unmount(); root = undefined; });
    expect(mocks.dispose).toHaveBeenCalledTimes(1);
});

it('rejects another environment and another symbol while old history is still pending', async () => {
    const settings = { fills: true, cost: true };
    const d = data(); const r = mount({ overlayData: d, overlaySettings: settings }); await flush();
    expect(output().markers).toHaveLength(1);
    d.environment = { base: 'fixture', simulation: true, version: 8 };
    act(() => r.update(createElement(CandleChart, { contract, overlayData: d, overlaySettings: settings }))); await flush();
    expect(output()).toMatchObject({ markers: [], priceLines: [] });
    expect(r.root.findByProps({ role: 'status' }).children.join('')).toContain('目前環境');
    d.environment = { base: 'fixture', simulation: true, version: 7 }; mocks.fetch.mockReturnValue(new Promise(() => {}));
    act(() => r.update(createElement(CandleChart, { contract: { ...contract, code: '2317' }, overlayData: d, overlaySettings: settings }))); await flush();
    expect(output()).toMatchObject({ markers: [], priceLines: [] });
});

it('reports controlled settings to workspace and resets when a saved profile clears them', async () => {
    const onChange = vi.fn(); const r = mount({ overlaySettings: { fills: false, cost: false }, onOverlaySettingsChange: onChange }); await flush();
    act(() => r.root.findByProps({ 'aria-label': '永豐成交足跡' }).props.onClick());
    expect(onChange).toHaveBeenCalledWith({ fills: true, cost: false });
    act(() => r.update(createElement(CandleChart, { contract, overlayData: data(), overlaySettings: { fills: true, cost: false }, onOverlaySettingsChange: onChange }))); await flush();
    expect(output().markers).toHaveLength(1);
    act(() => r.update(createElement(CandleChart, { contract, overlayData: data(), onOverlaySettingsChange: onChange }))); await flush();
    expect(output().markers).toEqual([]);
});
