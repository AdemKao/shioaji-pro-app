// Development-only synthetic fixture. No broker or external network access.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../src/index.css';
if (!import.meta.env.DEV) throw new Error('此預覽只允許 development');
const account = { account_type: 'S', broker_id: 'DEMO', account_id: 'DEMO', signed: true, person_id: 'DEMO', username: '預覽帳戶' };
const contract = { code: '2330', exchange: 'TSE' as const, security_type: 'STK' as const, target_code: null };
const bars = { datetime: [] as string[], Open: [] as number[], High: [] as number[], Low: [] as number[], Close: [] as number[], Volume: [] as number[], Amount: [] as number[] };
for (let day = 2; day <= 4; day++) for (let minute = 1; minute <= 270; minute++) {
    const at = Date.UTC(2026, 11, day, 9, minute);
    const price = 810 + (day - 2) * 3 + Math.sin(minute / 15) * 5 + minute / 45;
    bars.datetime.push(new Date(at).toISOString().slice(0, 19));
    bars.Open.push(price - .5); bars.High.push(price + 1); bars.Low.push(price - 1); bars.Close.push(price);
    bars.Volume.push(20 + minute % 17); bars.Amount.push(price * 20000);
}
window.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    const path = new URL(url, location.href).pathname;
    const value = path.endsWith('/data/kbars') ? bars : path.endsWith('/auth/accounts') ? [account]
        : path.endsWith('/contracts/info') ? contract : path.endsWith('/info') ? { simulation: true, version: 'fixture' }
        : path.includes('/subscribe') || path.includes('/unsubscribe') ? {} : null;
    return new Response(JSON.stringify(value ?? { error: '隔離預覽：此操作未開放' }), { status: value === null ? 503 : 200, headers: { 'Content-Type': 'application/json' } });
};
// EventSource never opens a socket in this fixture.
window.EventSource = class { readyState = 0; static CONNECTING = 0; static OPEN = 1; static CLOSED = 2; close() {} addEventListener() {} removeEventListener() {} } as unknown as typeof EventSource;
const { initTheme } = await import('../../src/lib/theme-store');
const { observeServerInfo, beginServerInfoRequest, getServerModeVersion } = await import('../../src/lib/server-info-store');
const { setPrivacyMode, setPrivacyMoney } = await import('../../src/lib/privacy');
const { CandleChart } = await import('../../src/components/candle-chart');
initTheme();
observeServerInfo(beginServerInfoRequest(), { simulation: true, version: 'fixture' } as any);
const version = getServerModeVersion();
const q = { updatedAt: Date.parse('2026-12-04T05:30:00Z'), environmentVersion: version, needsReconcile: false, error: null, reasons: [] };
const trade = (id: string, action: 'Buy' | 'Sell', iso: string, price: number) => ({ contract, account,
    order: { id, seqno: id, ordno: id, action, price, quantity: 1, order_lot: 'Common' },
    status: { id, status: 'Filled' as const, status_code: '', order_quantity: 1, deal_quantity: 1, cancel_quantity: 0, modified_price: 0, msg: '', deals: [{ seq: id, ts: Date.parse(iso) / 1000, price, quantity: 1 }] } });
const { getApiBase } = await import('../../src/lib/runtime');
const data = { environment: { base: getApiBase(), simulation: true, version }, queries: { orders: { ...q }, positions: { ...q } },
    trades: [trade('buy', 'Buy', '2026-12-04T01:24:10Z', 821), trade('sell', 'Sell', '2026-12-04T02:44:00Z', 816)],
    positions: [{ account, id: 1, code: '2330', direction: 'Buy' as const, quantity: 1000, price: 818, last_price: 821, pnl: 3000, yd_quantity: 0, cond: 'Cash' }] };
function Preview() {
    const [flat, setFlat] = useState(false);
    const [settings, setSettings] = useState({ fills: false, cost: false });
    return <main style={{ padding: 24, height: '100vh', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 style={{ margin: 0 }}>交易足跡與平均成本</h2>
        <p style={{ margin: 0 }}>隔離預覽 · 全部為合成資料 · 不連線券商／不下單</p>
        <div style={{ display: 'flex', gap: 12 }}>
            <label><input type="checkbox" onChange={e => setPrivacyMode(e.target.checked)} />隱私模式</label>
            <label><input type="checkbox" onChange={e => setPrivacyMoney(e.target.checked)} />遮金額</label>
            <label><input type="checkbox" onChange={e => setFlat(e.target.checked)} />模擬平倉</label>
        </div>
        <section style={{ flex: 1, minHeight: 400, border: '1px solid #444', borderRadius: 8, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <CandleChart contract={contract} overlayData={{ ...data, positions: flat ? [] : data.positions }} overlaySettings={settings} onOverlaySettingsChange={setSettings} />
        </section>
    </main>;
}
createRoot(document.getElementById('root')!).render(<Preview />);
