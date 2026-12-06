import type { ContractBase } from '../types/contract';
import type { AccountedTrade } from '../types/order';
import type { Account, AccountedPosition } from '../types/portfolio';
import type { TradingQueryStatus } from '../trading-state';
import type { ChartOverlay } from './chart-overlay';

export interface OverlayEnvironment { base: string; simulation?: boolean; version: number }
export interface TradingOverlayData {
    /** Owner environment: version is compared only with the owner's query tags. */
    environment?: OverlayEnvironment;
    trades: AccountedTrade[];
    positions: AccountedPosition[];
    queries: { orders: TradingQueryStatus; positions: TradingQueryStatus };
}

export function overlayScopeCurrent(data: TradingOverlayData, query: TradingQueryStatus, current: { base: string; simulation?: boolean }): boolean {
    const source = data.environment;
    return !!source && source.base === current.base && typeof current.simulation === 'boolean'
        && source.simulation === current.simulation && query.environmentVersion === source.version;
}

type AccountRef = Pick<Account, 'account_type' | 'broker_id' | 'account_id'>;
export function sameOverlayAccount(a: AccountRef | undefined, b: AccountRef | null): boolean {
    return !!a && !!b && a.account_type === b.account_type && a.broker_id === b.broker_id && a.account_id === b.account_id;
}
const positive = (n: number) => Number.isFinite(n) && n > 0;
const condition = (v?: string) => ({ Cash: '現股', MarginTrading: '融資', ShortSelling: '融券', SBLShort: '借券', SBLShortPriceExempt: '借券' }[v ?? ''] ?? (v || '信用未明'));

/** Pure, trusted built-in provider. No HTTP calls, subscriptions or credentials. */
export function shioajiTradingOverlay(input: {
    data?: TradingOverlayData;
    contract: ContractBase;
    account: AccountRef | null;
    environment: { base: string; simulation?: boolean };
    instanceId: string;
}): ChartOverlay {
    const { data, contract, account, environment, instanceId } = input;
    const out: ChartOverlay = { schemaVersion: 1, providerId: 'shioaji.trading', instanceId, markers: [], priceLines: [], timeSeries: [] };
    if (!data || !account || contract.region === 'US' || !['STK', 'WRT', 'FUT', 'OPT'].includes(contract.security_type ?? '')) return out;
    const futures = contract.security_type === 'FUT' || contract.security_type === 'OPT';
    if (account.account_type !== (futures ? 'F' : 'S')) return out;
    const code = contract.target_code || contract.code;
    if (overlayScopeCurrent(data, data.queries.orders, environment)) {
        const seen = new Map<string, string>();
        const conflicted = new Set<string>();
        for (const trade of data.trades) {
            if (!sameOverlayAccount(trade.account ?? trade.order.account, account)
                || (trade.order.account && !sameOverlayAccount(trade.order.account, account))
                || trade.contract.region === 'US' || trade.contract.security_type !== contract.security_type
                || trade.contract.exchange !== contract.exchange || (trade.contract.target_code || trade.contract.code) !== code
                || !['Buy', 'Sell'].includes(trade.order.action)) continue;
            for (const deal of trade.status.deals) {
                if (!deal.seq || !positive(deal.ts) || !positive(deal.price) || !positive(deal.quantity)) continue;
                // Exchange fill IDs are scoped by order; prices never form identity.
                const id = JSON.stringify([trade.order.id, deal.seq]);
                const signature = JSON.stringify([deal.ts, deal.price, deal.quantity, trade.order.action]);
                if (seen.has(id)) { if (seen.get(id) !== signature) conflicted.add(id); continue; }
                seen.set(id, signature);
                const unit = futures ? '口' : ['IntradayOdd', 'Odd'].includes(trade.order.order_lot ?? '') ? '股' : trade.order.order_lot === 'Common' ? '張' : '單位';
                out.markers.push({ id, timeMs: deal.ts * 1000, price: deal.price,
                    side: trade.order.action === 'Buy' ? 'buy' : 'sell',
                    text: `${trade.order.action === 'Buy' ? '買' : '賣'} ${deal.quantity}${unit} @${deal.price}` });
            }
        }
        out.markers = out.markers.filter(m => !conflicted.has(m.id)).sort((a, b) => a.timeMs - b.timeMs || a.id.localeCompare(b.id));
    }
    if (overlayScopeCurrent(data, data.queries.positions, environment)) {
        const seen = new Set<string>();
        for (const p of data.positions) {
            if (!sameOverlayAccount(p.account, account) || p.code !== code || !positive(p.quantity) || !positive(p.price) || !['Buy', 'Sell'].includes(p.direction)) continue;
            const cond = 'cond' in p ? p.cond : undefined;
            const id = JSON.stringify([p.id, p.direction, cond ?? '']);
            if (seen.has(id)) continue;
            seen.add(id);
            const uncertain = ('costUncertain' in p && p.costUncertain) || data.queries.positions.needsReconcile;
            out.priceLines.push({ id: `cost:${id}`, price: p.price, side: p.direction === 'Buy' ? 'buy' : 'sell',
                text: `永豐 ${futures ? '' : condition(cond) + ' '}${p.direction === 'Buy' ? '多' : '空'}均價${uncertain ? '（估算／待對帳）' : ''}` });
        }
    }
    return out;
}
