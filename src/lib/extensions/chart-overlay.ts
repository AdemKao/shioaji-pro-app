// SDK v0: JSON-only output. Providers never receive a chart or broker API.
export interface OverlayMarker {
    id: string;
    timeMs: number;
    price: number;
    side: 'buy' | 'sell';
    text: string;
}
export interface OverlayPriceLine {
    id: string;
    price: number;
    side: 'buy' | 'sell';
    text: string;
}
export interface OverlayTimeSeries {
    id: string;
    text: string;
    points: { timeMs: number; value: number }[];
}
export interface ChartOverlay {
    schemaVersion: 1;
    providerId: string;
    instanceId: string;
    markers: OverlayMarker[];
    priceLines: OverlayPriceLine[];
    timeSeries: OverlayTimeSeries[];
}
export const OVERLAY_LIMIT = 5000;
const text = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length <= 160 && !/[\u0000-\u001f]/.test(v);
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;
const time = (v: unknown): v is number => positive(v) && v < 8640000000000000;
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Validate all output before any chart mutation, including duplicate IDs. */
export function validateChartOverlay(value: unknown): asserts value is ChartOverlay {
    if (!record(value) || value.schemaVersion !== 1 || !text(value.providerId) || !text(value.instanceId)
        || !Array.isArray(value.markers) || !Array.isArray(value.priceLines) || !Array.isArray(value.timeSeries)
        || value.markers.length + value.priceLines.length + value.timeSeries.length > OVERLAY_LIMIT) {
        throw new Error('圖表疊加資料格式或版本不支援');
    }
    const ids = new Set<string>();
    let count = 0;
    for (const [kind, items] of [['markers', value.markers], ['priceLines', value.priceLines], ['timeSeries', value.timeSeries]] as const) {
        for (const item of items) {
            if (!record(item) || !text(item.id) || ids.has(item.id) || !text(item.text)) throw new Error('圖表疊加 ID 或標籤無效');
            ids.add(item.id);
            if (kind === 'timeSeries') {
                if (!Array.isArray(item.points)) throw new Error('圖表疊加序列無效');
                let last = -Infinity;
                for (const point of item.points) {
                    if (++count > OVERLAY_LIMIT || !record(point) || !time(point.timeMs) || (typeof point.value !== 'number' || !Number.isFinite(point.value)) || point.timeMs <= last) throw new Error('圖表疊加序列時間或數值無效');
                    last = point.timeMs;
                }
            } else if (!positive(item.price) || (item.side !== 'buy' && item.side !== 'sell') || (kind === 'markers' && !time(item.timeMs))) {
                throw new Error('圖表疊加時間或價格無效');
            }
        }
    }
}

export interface TradingOverlaySettings { fills: boolean; cost: boolean }
export function tradingOverlaySettings(value: unknown): TradingOverlaySettings {
    return { fills: record(value) && value.fills === true, cost: record(value) && value.cost === true };
}
