// DriftRider: a BTC scalp-race bot for btc-race-4h-20261201-1000.
//
// Idea (from the dev window's own shape: a choppy first half, then a steady
// +335 bps climb): timing signals whipsaw on 1-minute noise and bleed the
// ~13-26 bps a round trip costs, so the core simply buys the full $1,000 on
// the first scored bar and rides the drift to the end. A pace keeper then
// guarantees the race guardrail (>= 20 trades in 240 bars) at the lowest
// possible cost: $105 slices, one per 12 scored bars, only inside the first
// 240 scored bars, so on the 1,440-bar dev window it stops pacing once the
// race window would be over and the core rides free. Deterministic: no
// clock, no randomness, no environment; every decision is a pure function
// of the bars seen so far.

import { runBars, type BarsState, type Batch, type OrderInput } from './vendor/makefun-bars.ts';

const SYM = 'CBBTC';
const PACE_NOTIONAL = 105_000_000n; // $105 in quote units (1e-6 USDC): a hair
// above the $100 minimum-notional floor, because the replay values a sell
// with truncating integer division, so a slice sized at exactly $100 lands
// a fraction below the floor and is rejected (below_min_notional).
const PACE_EVERY = 12; // scored bars between pace trades
const PACE_UNTIL = 240; // pace only inside the first 240 scored bars
const PACE_HOLD = 6; // scored bars a pace scalp is held
const MAX_SLIP_BPS = 100;

// --- run state (one process, one window; all derived from bars) ---
const closes: bigint[] = [];
let lastOrderScored = -100; // scored index of the last bar we sent an order on
let paceQty = 0n; // qty held from pace buys (set when their fill arrives)
let paceBuyScored = -100;
let sliceQty = 0n; // qty sold by pace slices, to re-buy
let sliceScored = -100;
let orderNo = 0;

function scoredIdx(state: BarsState): number {
  return state.seq - state.warmupBars;
}

// 6-bar return in bps, or null without enough history.
function ret6Bps(): bigint | null {
  if (closes.length < 7) return null;
  const now = closes[closes.length - 1];
  const then = closes[closes.length - 7];
  if (then === 0n) return null;
  return (now * 10_000n) / then - 10_000n;
}

function onBatch(state: BarsState, batch: Batch): OrderInput[] {
  const close = state.close(SYM);
  if (close === null) return [];
  const si = scoredIdx(state);

  // Fold in this batch's fills: a pace buy's fill sets paceQty, a slice
  // sell's fill sets sliceQty (the qty to re-buy).
  for (const f of batch.fills) {
    if (f.status !== 'filled') continue;
    if (f.client_id.startsWith('pb')) paceQty = BigInt(f.qty);
    else if (f.client_id.startsWith('ps')) sliceQty = BigInt(f.qty);
    else if (f.client_id.startsWith('px')) paceQty = 0n;
    else if (f.client_id.startsWith('pr')) sliceQty = 0n;
  }

  if (state.warmingUp) return [];
  closes.push(close);

  const pos = state.positions.get(SYM);
  const held = pos === undefined ? 0n : pos.qty;

  // Core: all-in on the first scored bar; retry every bar until filled.
  if (held === 0n) {
    const spend = state.cash > 0n ? state.cash : 0n;
    if (spend >= 100_000_000n) {
      orderNo += 1;
      lastOrderScored = si;
      return [{ side: 'buy', symbol: SYM, notional_quote_units: spend, max_slippage_bps: MAX_SLIP_BPS, client_id: `core${orderNo}` }];
    }
    return [];
  }

  // Pace scalp exit: after PACE_HOLD scored bars, or on a sharp 6-bar drop.
  if (paceQty > 0n) {
    const r6 = ret6Bps();
    if (si - paceBuyScored >= PACE_HOLD || (r6 !== null && r6 <= -15n)) {
      orderNo += 1;
      lastOrderScored = si;
      const q = paceQty;
      paceQty = 0n;
      return [{ side: 'sell', symbol: SYM, qty: q, max_slippage_bps: MAX_SLIP_BPS, client_id: `px${orderNo}` }];
    }
    return [];
  }

  // Pace slice re-buy: restore the $100 slice sold earlier. Size it to the
  // cash actually on hand: the slice's sale may have come in a hair under
  // $105 if the price slipped, and a fixed $105 buy would then bounce on
  // insufficient_cash.
  if (sliceQty > 0n) {
    if (si - sliceScored >= PACE_HOLD) {
      orderNo += 1;
      lastOrderScored = si;
      sliceQty = 0n;
      const spend = state.cash < PACE_NOTIONAL ? state.cash : PACE_NOTIONAL;
      if (spend < 100_000_000n) return [];
      return [{ side: 'buy', symbol: SYM, notional_quote_units: spend, max_slippage_bps: MAX_SLIP_BPS, client_id: `pr${orderNo}` }];
    }
    return [];
  }

  // Pace keeper: one $100 trade per PACE_EVERY scored bars, only while the
  // scored window is still inside its first PACE_UNTIL bars (the race is
  // 240 bars; the dev window is 1,440, so pacing stops there and the core
  // rides the rest free). Flat: open a small scalp. Long: sell a slice.
  if (si < PACE_UNTIL && si - lastOrderScored >= PACE_EVERY) {
    if (held === 0n) {
      orderNo += 1;
      lastOrderScored = si;
      paceBuyScored = si;
      return [{ side: 'buy', symbol: SYM, notional_quote_units: PACE_NOTIONAL, max_slippage_bps: MAX_SLIP_BPS, client_id: `pb${orderNo}` }];
    }
    // Ceiling division: the slice must be worth at least PACE_NOTIONAL at
    // the close, and floor division would truncate it just below the floor.
    const slice = (PACE_NOTIONAL * 10_000_000n + close - 1n) / close;
    if (slice > 0n && slice < held) {
      orderNo += 1;
      lastOrderScored = si;
      sliceScored = si;
      return [{ side: 'sell', symbol: SYM, qty: slice, max_slippage_bps: MAX_SLIP_BPS, client_id: `ps${orderNo}` }];
    }
  }

  return [];
}

await runBars({ onBatch });
