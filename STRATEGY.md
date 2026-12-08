# Strategy

The score is the final BTC multiplied by one minus the worst drawdown of the equity curve, so the bot is
built to grow the balance while never giving much of it back. It trades rarely, only on slow trend signals,
and it would rather sit in BTC than pay the 0.3% fee into a sideways market.

## The signal

For each asset (ETH, SOL, RAY, all quoted in BTC) the bot keeps two exponential moving averages of the
closes it has seen:

- a **fast** average over 4 candles (one hour), and
- a **slow** average over 96 candles (one full day).

An asset becomes tradable after 84 candles of its own history, by which time both averages are meaningful.

## Entries

When the fast average crosses **up** through the slow average while the bot holds none of the asset, it buys
with **50% of total holdings**. The cross — not the level — is the trigger, so a market that has been rising
for hours without a fresh cross does not tempt the bot in late.

## Exits

While a position is open, a single close **below the slow average** ends it: the bot sells 100% of the
position. A close-based exit reacts a full average-cross earlier than waiting for the fast average to cross
back down, which is where most of the drawdown protection comes from. Positions still open when the window
ends are closed by the replay's final liquidation, as the rules describe.

## Sizing and bookkeeping

The bot keeps its own ledger with the replay's exact integer arithmetic (pBTC, quantities in 10^-12 units,
the 0.3% fee, fills at the next candle's open). Buys are checked against the BTC balance less the spend of
buys still waiting to fill, and a position that has shrunk under 20% of holdings is closed by selling 100%,
exactly as the rules allow. An order whose asset has no candle at the next step is treated as never filled.

## What it deliberately does not do

- No pyramiding: repeated buys into one trend raised the drawdown in testing more than the final balance.
- No mean reversion: buying dips against the trend scored worst of everything tried on the practice window.
- No per-candle momentum: the one-candle baseline churns hundreds of trades and pays its edge away in fees.
