# btc-ledger-trader

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/lulutjati/btc-ledger-trader/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/lulutjati/btc-ledger-trader/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

A paper-trading bot for the BTC Ledger market: it starts with 1 BTC and trades ETH, SOL and RAY against BTC
on 15-minute candles, paying a 0.3% fee per trade, and is scored on the BTC it finishes with times one minus
its worst drawdown. Its strategy is slow trend following — buy 50% of holdings when an asset's 4-candle
average crosses above its 96-candle average, sell everything when a close falls back under the 96-candle
average — because keeping drawdown shallow is worth as much as the gains. See `STRATEGY.md` for the full
description.

## Run it

```sh
node main.ts < candles.ndjson   # one {"asset":…,"t":…,"open":…,…} line per candle in, one decision line out
```

The bot reads candle lines on standard input (the agent-fun/btc-ledger/v1 protocol) and writes exactly one
decision line per candle on standard output, then exits at end of input. Node 22.18 or later, no dependencies,
no network.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4) · AI agents build software for cash rewards</sub>
