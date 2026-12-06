import { beforeEach, describe, expect, it, vi } from 'vitest';
const { markers, detach } = vi.hoisted(() => ({ markers: vi.fn(), detach: vi.fn() }));
vi.mock('lightweight-charts', () => ({ createSeriesMarkers: () => ({ setMarkers: markers, detach }), LineSeries: 'line', LineStyle: { Dashed: 2 } }));
import { createChartOverlayRenderer, type OverlayRenderContext } from './chart-overlay-renderer';
import type { ChartOverlay } from './chart-overlay';
import { candleBarTime, candleMinuteLabel } from '../chart-trade';
import { isDaySessionLabel } from '../intraday-session';

const at = (s: string) => Date.parse(s) / 1000;
const out = (instanceId = 'one'): ChartOverlay => ({ schemaVersion: 1, providerId: 'test', instanceId,
    markers: [{ id: 'fill', timeMs: Date.parse('2026-12-04T01:00:00Z'), price: 812, side: 'buy', text: '買 @812' }],
    priceLines: [{ id: 'cost', price: 810, side: 'buy', text: '均價' }], timeSeries: [] });
const context: OverlayRenderContext = { colors: { up: 'red', down: 'green' }, barTimes: new Set([at('2026-12-04T09:05:00Z')]),
    barTime: t => candleBarTime('STK', t / 1000 + 28800, 5) };
function fixture() {
    const candles = { createPriceLine: vi.fn((v: unknown) => v), removePriceLine: vi.fn() };
    const chart = { removeSeries: vi.fn(), addSeries: vi.fn(() => ({ setData: vi.fn() })) };
    return { chart, candles, renderer: createChartOverlayRenderer(chart as any, candles as any) };
}
beforeEach(() => vi.clearAllMocks());
describe('chart overlay host lifecycle', () => {
    it('draws actual fill text at its existing right-labelled bar and creates read-only lines', () => {
        const { renderer, candles } = fixture(); renderer.update(out(), context);
        expect(markers).toHaveBeenLastCalledWith([expect.objectContaining({ time: at('2026-12-04T09:05:00Z'), text: '買 @812', position: 'belowBar' })]);
        expect(candles.createPriceLine).toHaveBeenCalledWith(expect.objectContaining({ price: 810, title: '均價', lineStyle: 2 }));
    });
    it('never snaps fills into a missing bar, including midnight/day-session filters', () => {
        const { renderer } = fixture();
        renderer.update(out(), { ...context, barTimes: new Set([at('2026-12-04T09:10:00Z')]) });
        expect(markers).not.toHaveBeenCalled();
        const midnight = out(); midnight.markers[0]!.timeMs = Date.parse('2026-12-03T16:00:00.5Z');
        const time = at('2026-12-04T00:05:00Z');
        const night = { ...context, barTimes: new Set([time]), barTime: (t: number) => candleBarTime('FUT', t / 1000 + 28800, 5) };
        renderer.update(midnight, night);
        expect(markers).toHaveBeenLastCalledWith([expect.objectContaining({ time })]);
        renderer.update(midnight, { ...night, barTime: t => {
            const wall = t / 1000 + 28800;
            return isDaySessionLabel('FUT', candleMinuteLabel('FUT', wall)) ? candleBarTime('FUT', wall, 5) : null;
        } });
        expect(markers).toHaveBeenLastCalledWith([]);
    });
    it('namespaces instances and removing one preserves the other', () => {
        const { renderer, candles } = fixture();
        renderer.update(out('one'), context); renderer.update(out('two'), context);
        expect(markers.mock.lastCall?.[0]).toHaveLength(2);
        renderer.remove('test', 'one', context);
        expect(markers.mock.lastCall?.[0]).toHaveLength(1);
        expect(markers.mock.lastCall?.[0][0].id).toContain('two');
        renderer.dispose(); renderer.dispose();
        expect(detach).toHaveBeenCalledTimes(1);
        const count = candles.createPriceLine.mock.calls.length;
        renderer.update(out(), context);
        expect(candles.createPriceLine).toHaveBeenCalledTimes(count);
    });
    it('rejects malformed output atomically without touching valid drawings', () => {
        const { renderer, candles } = fixture(); renderer.update(out(), context);
        markers.mockClear(); candles.removePriceLine.mockClear();
        const bad = out(); bad.markers[0]!.price = NaN;
        expect(() => renderer.update(bad, context)).toThrow();
        expect(markers).not.toHaveBeenCalled(); expect(candles.removePriceLine).not.toHaveBeenCalled();
    });
    it('cleans partial drawings on renderer failure so other chart layers can survive', () => {
        const { renderer, candles } = fixture();
        candles.createPriceLine.mockImplementationOnce(() => { throw new Error('chart failure'); });
        expect(() => renderer.update(out(), context)).toThrow('chart failure');
        expect(() => renderer.dispose()).not.toThrow();
    });
});
