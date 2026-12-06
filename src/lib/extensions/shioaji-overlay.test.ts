import { describe, expect, it } from 'vitest';
import { shioajiTradingOverlay, type TradingOverlayData } from './shioaji-overlay';
import { tradingOverlaySettings, validateChartOverlay } from './chart-overlay';
import type { Account, AccountedPosition } from '../types/portfolio';
import type { AccountedTrade } from '../types/order';
import type { ContractBase } from '../types/contract';

const account: Account = { account_type: 'S', broker_id: 'B', account_id: 'A', person_id: '', username: '', signed: true };
const contract: ContractBase = { code: '2330', exchange: 'TSE', security_type: 'STK', target_code: null };
const ts = Date.parse('2026-12-04T01:00:00.500Z') / 1000;
function trade(patch: Partial<AccountedTrade> = {}): AccountedTrade {
    return { account, contract, order: { id: 'order-1', seqno: '', ordno: '', action: 'Buy', price: 800, quantity: 3, order_lot: 'Common', account },
        status: { id: 'order-1', status: 'Cancelled', status_code: '', order_quantity: 3, deal_quantity: 2, cancel_quantity: 1,
            modified_price: 0, msg: '', deals: [{ seq: 'f1', ts, price: 812, quantity: 1 }, { seq: 'f2', ts, price: 813, quantity: 1 }] }, ...patch };
}
const position = (patch: Partial<AccountedPosition> = {}): AccountedPosition => ({ account, id: 1, code: '2330', direction: 'Buy', quantity: 2000, price: 810, last_price: 815, pnl: 10000, yd_quantity: 1000, cond: 'Cash', ...patch });
function data(trades = [trade()], positions = [position()]): TradingOverlayData {
    const q = { environmentVersion: 7, updatedAt: 1000, needsReconcile: false, error: null, reasons: [] };
    return { environment: { base: 'fixture', simulation: true, version: 7 }, trades, positions, queries: { orders: { ...q }, positions: { ...q } } };
}
const build = (d = data(), c = contract, a: Account | null = account) => shioajiTradingOverlay({ data: d, contract: c, account: a, environment: { base: 'fixture', simulation: true }, instanceId: 'chart1' });

describe('Shioaji trusted overlay provider', () => {
    it('uses actual partial fills even when remaining order is cancelled; preserves same-time fills', () => {
        const output = build();
        expect(output.markers.map(m => [m.price, m.timeMs, m.text])).toEqual([
            [812, ts * 1000, '買 1張 @812'], [813, ts * 1000, '買 1張 @813'],
        ]);
        expect(output.priceLines[0]).toMatchObject({ price: 810, text: '永豐 現股 多均價' });
        expect(() => validateChartOverlay(JSON.parse(JSON.stringify(output)))).not.toThrow();
    });
    it('deduplicates fill replays by order and exchange sequence, not price or timestamp', () => {
        expect(build(data([trade(), trade()])).markers).toHaveLength(2);
        const another = trade(); another.order.id = 'order-2';
        expect(build(data([trade(), another])).markers).toHaveLength(4);
    });
    it('drops conflicting copies of an identical fill identity', () => {
        const conflicting = trade(); conflicting.status.deals[0]!.price = 999;
        expect(build(data([trade(), conflicting])).markers.map(m => m.price)).toEqual([813]);
    });
    it('never falls back to an order timestamp or limit price when deals are absent', () => {
        const t = trade(); t.status.deals = []; t.status.order_ts = ts;
        expect(build(data([t])).markers).toEqual([]);
    });
    it('refuses other accounts, ambiguous/missing account tags and contradictory order ownership', () => {
        const other = { ...account, account_id: 'other' };
        expect(build(data([trade({ account: other })], [position({ account: other })])).markers).toEqual([]);
        expect(build(data([], [position({ account: undefined })])).priceLines).toEqual([]);
        const t = trade(); t.order.account = other;
        expect(build(data([t])).markers).toEqual([]);
        expect(build(data(), contract, null)).toMatchObject({ markers: [], priceLines: [] });
    });
    it('hides each scope until its snapshot belongs to this exact environment generation', () => {
        const d = data(); d.queries.orders.environmentVersion = 6;
        expect(build(d)).toMatchObject({ markers: [], priceLines: [expect.objectContaining({ price: 810 })] });
        d.queries.positions.environmentVersion = undefined;
        expect(build(d)).toMatchObject({ markers: [], priceLines: [] });
    });
    it('accepts the source owner generation even when a new popout has a different local counter', () => {
        const d = data(); d.environment!.version = 100;
        d.queries.orders.environmentVersion = 100; d.queries.positions.environmentVersion = 100;
        expect(build(d).markers).toHaveLength(2);
        d.environment!.base = 'another-server';
        expect(build(d)).toMatchObject({ markers: [], priceLines: [] });
        d.environment!.base = 'fixture'; d.environment!.simulation = false;
        expect(build(d)).toMatchObject({ markers: [], priceLines: [] });
    });
    it('does not combine conditions, directions or snapshot position rows', () => {
        const lines = build(data([], [position(), position({ id: 2, cond: 'MarginTrading', price: 820 }), position({ id: 3, direction: 'Sell', cond: 'ShortSelling', price: 830 })])).priceLines;
        expect(lines.map(l => [l.price, l.text])).toEqual([[810, '永豐 現股 多均價'], [820, '永豐 融資 多均價'], [830, '永豐 融券 空均價']]);
        expect(build(data([], [position({ quantity: 0 })])).priceLines).toEqual([]);
    });
    it('retains cost uncertainty and reconciliation labels', () => {
        const d = data(); d.queries.positions.needsReconcile = true;
        expect(build(d).priceLines[0]!.text).toContain('估算／待對帳');
        expect(build(data([], [position({ costUncertain: true } as Partial<AccountedPosition>)])).priceLines[0]!.text).toContain('估算');
    });
    it('matches the actual futures delivery contract rather than an unrelated continuous code', () => {
        const a = { ...account, account_type: 'F' };
        const c: ContractBase = { code: 'TXFR1', target_code: 'TXFL6', security_type: 'FUT', exchange: 'TAIFEX' };
        const t = trade({ account: a, contract: { ...c, code: 'TXFL6', target_code: null } }); t.order.account = a;
        expect(build(data([t], [position({ account: a, code: 'TXFL6' })]), c, a)).toMatchObject({ markers: expect.arrayContaining([expect.objectContaining({ text: '買 1口 @812' })]), priceLines: [expect.objectContaining({ price: 810 })] });
        t.contract.code = 'TXFK6';
        expect(build(data([t]), c, a).markers).toEqual([]);
    });
    it('ignores invalid fills and unsupported US/indices without misrouting to TW data', () => {
        const t = trade(); t.status.deals[0]!.price = NaN; t.status.deals[1]!.ts = 0;
        expect(build(data([t])).markers).toEqual([]);
        expect(build(data(), { ...contract, region: 'US' })).toMatchObject({ markers: [], priceLines: [] });
        expect(build(data(), { ...contract, security_type: 'IND' })).toMatchObject({ markers: [], priceLines: [] });
    });
});

describe('overlay output validation and settings', () => {
    it('rejects non-finite prices, duplicate IDs, incompatible schemas and excessive output', () => {
        const good = build();
        for (const bad of [{ ...good, schemaVersion: 2 }, { ...good, markers: [...good.markers, good.markers[0]] },
            { ...good, priceLines: [{ ...good.priceLines[0], price: Infinity }] }, { ...good, markers: Array(5001).fill(good.markers[0]) }]) {
            expect(() => validateChartOverlay(bad)).toThrow();
        }
    });
    it('validates timeseries ordering before chart mutation and accepts JSON roundtrips', () => {
        const output = { ...build(), timeSeries: [{ id: 'curve', text: 'series', points: [{ timeMs: ts * 1000, value: 12 }] }] };
        expect(() => validateChartOverlay(output)).not.toThrow();
        output.timeSeries[0]!.points.push({ timeMs: ts * 1000, value: 13 });
        expect(() => validateChartOverlay(output)).toThrow();
    });
    it('defaults to opt-in and never treats strings as permission to display holdings', () => {
        expect(tradingOverlaySettings(undefined)).toEqual({ fills: false, cost: false });
        expect(tradingOverlaySettings({ fills: 'true', cost: true })).toEqual({ fills: false, cost: true });
    });
});
