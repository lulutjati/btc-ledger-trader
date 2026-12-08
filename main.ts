// BTC Ledger bot: slow-trend following on ETH, SOL and RAY quoted in BTC.
//
// What it does, in one paragraph: for each asset it keeps two exponential moving averages of the closes it has
// seen, a fast one (4 candles) and a slow one (96 candles, a full day). Once an asset has at least 84 candles of
// history, a cross of the fast average up through the slow one is read as a trend starting: the bot buys with
// 50% of total holdings. While it holds the asset, a close back under the slow average is read as the trend
// being over: it sells everything. Nothing else makes it trade, so in a sideways market it mostly sits still,
// which is the point: the score is the final BTC times one minus the worst drawdown, so every avoided whipsaw
// is worth as much as a gain.
//
// The protocol (agent-fun/btc-ledger/v1): one JSON candle per line on stdin, one JSON decision per line on
// stdout, in lockstep, nothing else on either stream. A decision is {"action":"hold"}, {"action":"buy","pct":N}
// or {"action":"sell","pct":N} with N a whole number from 20 to 100; anything else counts as a hold.
//
// The bot keeps its own books (BTC balance, quantities, pending orders) with the replay's exact integer
// arithmetic, so the sizes it asks for are the sizes the replay will judge: a buy spends floor(E * pct / 100)
// of total holdings E and fills at the next candle's open less the 0.3% fee; a sell is measured the same way
// against the latest close. An order whose asset skips a step never fills; the books notice when a later candle
// arrives past the fill step and drop the order.
//
// Deterministic: no clock, no randomness, no network. Prices enter indicator math as IEEE doubles (exact for
// the same input sequence on every run); balances never leave BigInt.

const STEP_MS = 15 * 60_000;
const QTY_PER_UNIT = 10n ** 12n;
const START_PBTC = QTY_PER_UNIT; // 1 BTC, counted in pBTC
const FAST_N = 4;
const SLOW_N = 96;
const WARMUP = 84;
const BUY_PCT = 50;
/** EMA smoothing factors, 2 / (N + 1), computed once instead of on every candle. */
const FAST_K = 2 / (FAST_N + 1);
const SLOW_K = 2 / (SLOW_N + 1);

const HOLD_LINE = '{"action":"hold"}\n';

/** value(q, p) from the rules: what q units (in 10^-12) are worth at price p, in pBTC, floored. */
const valueAt = (q: bigint, p: bigint): bigint => (q * p) / QTY_PER_UNIT;
/** A trade's proceeds or buying power after the 0.3% fee, floored. */
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

interface PendingOrder {
  side: 'buy' | 'sell';
  /** A buy's spend in pBTC, or a sell's quantity in 10^-12 units. */
  amount: bigint;
  /** The close time (ms) of the candle the order was decided on. */
  t: number;
}

/** The bot's own ledger: what it holds, what it is owed, and what each asset last closed at. */
class Books {
  btc: bigint = START_PBTC;
  qty = new Map<string, bigint>();
  latest = new Map<string, bigint>();
  pending = new Map<string, PendingOrder>();

  qtyOf(asset: string): bigint {
    return this.qty.get(asset) ?? 0n;
  }

  /** Total holdings: the BTC balance plus every position at its latest close, no fee. */
  equity(): bigint {
    let e = this.btc;
    for (const [asset, q] of this.qty) if (q > 0n) e += valueAt(q, this.latest.get(asset)!);
    return e;
  }

  /**
   * Bring the books up to date for a fresh candle of `asset` closing at t with the given open and close:
   * expire orders whose fill step has passed for other assets, fill or drop this asset's waiting order
   * (it fills at this candle's open when this candle is exactly the next step), then mark the close.
   */
  settle(asset: string, t: number, open: bigint, close: bigint): void {
    for (const [other, p] of this.pending) {
      if (other !== asset && p.t + STEP_MS < t) this.pending.delete(other);
    }
    const p = this.pending.get(asset);
    if (p !== undefined) {
      this.pending.delete(asset);
      if (t === p.t + STEP_MS) {
        if (p.side === 'buy') {
          const q = (afterFee(p.amount) * QTY_PER_UNIT) / open;
          if (q > 0n) {
            this.btc -= p.amount;
            this.qty.set(asset, this.qtyOf(asset) + q);
          }
        } else {
          this.btc += afterFee(valueAt(p.amount, open));
          this.qty.set(asset, this.qtyOf(asset) - p.amount);
        }
      }
    }
    this.latest.set(asset, close);
  }

  /** Ask for a buy of pct% of total holdings; false when the replay would reject it at decision time. */
  buy(asset: string, t: number, pct: number): boolean {
    if (this.pending.has(asset)) return false;
    const spend = (this.equity() * BigInt(pct)) / 100n;
    let waiting = 0n;
    for (const p of this.pending.values()) if (p.side === 'buy') waiting += p.amount;
    if (spend === 0n || spend > this.btc - waiting) return false;
    this.pending.set(asset, { side: 'buy', amount: spend, t });
    return true;
  }

  /** Ask for a sell of pct% of total holdings (the whole position when that is as much or more). */
  sell(asset: string, t: number, pct: number): boolean {
    if (this.pending.has(asset)) return false;
    const held = this.qtyOf(asset);
    if (held <= 0n) return false;
    const want = (this.equity() * BigInt(pct)) / 100n;
    const q = (want * QTY_PER_UNIT) / this.latest.get(asset)!;
    if (q === 0n) return false;
    this.pending.set(asset, { side: 'sell', amount: q >= held ? held : q, t });
    return true;
  }
}

/** One asset's trend view: its two averages, their previous values, and how many candles it has seen. */
interface Trend {
  fast: number;
  slow: number;
  prevFast: number | null;
  prevSlow: number | null;
  seen: number;
}

const books = new Books();
const trends = new Map<string, Trend>();

function trendOf(asset: string): Trend {
  let tr = trends.get(asset);
  if (tr === undefined) {
    trends.set(asset, (tr = { fast: 0, slow: 0, prevFast: null, prevSlow: null, seen: 0 }));
  }
  return tr;
}

/** The decision for one raw input line; a line that is not a readable candle is answered with a hold. */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD_LINE;
  }
  if (c === null || typeof c !== 'object') return HOLD_LINE;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close)
  ) {
    return HOLD_LINE;
  }
  const tMs = t as number;
  books.settle(asset, tMs, BigInt(open), BigInt(close));

  const tr = trendOf(asset);
  const x = Number(close);
  if (tr.seen === 0) {
    tr.fast = x;
    tr.slow = x;
  } else {
    tr.fast = x * FAST_K + tr.fast * (1 - FAST_K);
    tr.slow = x * SLOW_K + tr.slow * (1 - SLOW_K);
  }
  tr.seen += 1;

  let out = HOLD_LINE;
  const warmed = tr.seen > WARMUP;
  const noOrderWaiting = !books.pending.has(asset);
  if (warmed && tr.prevFast !== null && tr.prevSlow !== null && noOrderWaiting) {
    const crossedUp = tr.prevFast <= tr.prevSlow && tr.fast > tr.slow;
    if (books.qtyOf(asset) === 0n && crossedUp && books.buy(asset, tMs, BUY_PCT)) {
      out = `{"action":"buy","pct":${BUY_PCT}}\n`;
    } else if (books.qtyOf(asset) > 0n && x < tr.slow && books.sell(asset, tMs, 100)) {
      out = '{"action":"sell","pct":100}\n';
    }
  }
  tr.prevFast = tr.fast;
  tr.prevSlow = tr.slow;
  return out;
}

/** Every line of stdin, split on "\n" alone; a trailing line with no newline is answered too. */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  if (!process.stdout.write(decide(line))) {
    await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
  }
}
