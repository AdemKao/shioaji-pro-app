import { createSeriesMarkers, LineSeries, LineStyle, type IChartApi, type IPriceLine, type ISeriesApi, type ISeriesMarkersPluginApi, type Time, type UTCTimestamp } from 'lightweight-charts';
import { validateChartOverlay, type ChartOverlay } from './chart-overlay';

export interface OverlayRenderContext {
    barTime: (timeMs: number) => number | null;
    barTimes: ReadonlySet<number>;
    colors: { up: string; down: string };
}
/** One owner per chart; namespaced instances share only this owner's markers. */
export function createChartOverlayRenderer(chart: IChartApi, candles: ISeriesApi<'Candlestick'>) {
    const outputs = new Map<string, ChartOverlay>();
    let markers: ISeriesMarkersPluginApi<Time> | undefined;
    let lines: IPriceLine[] = [];
    let series: ISeriesApi<'Line'>[] = [];
    let disposed = false;
    function clear() {
        markers?.setMarkers([]);
        for (const line of lines) candles.removePriceLine(line);
        for (const s of series) chart.removeSeries(s);
        lines = []; series = [];
    }
    function draw(context: OverlayRenderContext) {
        clear();
        try {
            const allMarkers = [];
            for (const [key, output] of outputs) {
                for (const m of output.markers) {
                    const t = context.barTime(m.timeMs);
                    if (t === null || !context.barTimes.has(t)) continue;
                    allMarkers.push({ id: `${key}:${m.id}`, time: t as UTCTimestamp, text: m.text,
                        color: m.side === 'buy' ? context.colors.up : context.colors.down,
                        position: m.side === 'buy' ? 'belowBar' as const : 'aboveBar' as const,
                        shape: m.side === 'buy' ? 'arrowUp' as const : 'arrowDown' as const });
                }
                for (const line of output.priceLines) lines.push(candles.createPriceLine({ price: line.price,
                    title: line.text, color: line.side === 'buy' ? context.colors.up : context.colors.down,
                    lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: true }));
                for (const item of output.timeSeries) {
                    const points = new Map<number, number>();
                    for (const p of item.points) { const t = context.barTime(p.timeMs); if (t !== null && context.barTimes.has(t)) points.set(t, p.value); }
                    const s = chart.addSeries(LineSeries, { title: item.text, color: context.colors.up, lastValueVisible: false, priceLineVisible: false });
                    series.push(s);
                    s.setData([...points].sort(([a], [b]) => a - b).map(([time, value]) => ({ time: time as UTCTimestamp, value })));
                }
            }
            if (allMarkers.length && !markers) markers = createSeriesMarkers(candles, [], { autoScale: false });
            markers?.setMarkers(allMarkers.sort((a, b) => Number(a.time) - Number(b.time) || a.id.localeCompare(b.id)));
        } catch (e) { clear(); throw e; }
    }
    return {
        update(output: ChartOverlay, context: OverlayRenderContext) {
            if (disposed) return;
            validateChartOverlay(output);
            outputs.set(JSON.stringify([output.providerId, output.instanceId]), structuredClone(output));
            draw(context);
        },
        remove(providerId: string, instanceId: string, context: OverlayRenderContext) {
            if (disposed) return;
            outputs.delete(JSON.stringify([providerId, instanceId])); draw(context);
        },
        dispose() { if (disposed) return; clear(); markers?.detach(); outputs.clear(); disposed = true; },
    };
}
