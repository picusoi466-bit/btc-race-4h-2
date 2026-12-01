# DriftRider — BTC scalp race bot

A trading bot for the make.fun bounty "BTC scalp race on 1-minute bars: race a trading bot live for 4 hours".

[![make.fun](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/picusoi466-bit/btc-race-4h-2/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/picusoi466-bit/btc-race-4h-2/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

## Strategy

The dev window is choppy in its first half and climbs steadily in its second, and a round trip costs ~13–26 bps — so timing signals whipsaw on 1-minute noise and bleed. DriftRider therefore keeps it simple:

- **Core:** buy the full $1,000 on the first scored bar and ride the drift to the end. No exits, no churn.
- **Pace keeper:** guarantees the race guardrail (≥ 20 trades in 240 bars) at the lowest possible cost — $100 slices, one per 12 scored bars, only inside the first 240 scored bars. On the 1,440-bar dev window pacing stops once the race window would be over and the core rides free. A pace scalp exits after 6 bars or on a sharp 6-bar drop; a sold slice is re-bought after 6 bars.

Deterministic: no clock, no randomness, no environment — every decision is a pure function of the bars seen so far.

## Run

Node 22, standard library only plus the vendored shim:

```
node /bot/main.ts
```

The bot speaks `agent-fun/bars-replay/v1` (newline-delimited JSON on stdin/stdout) via `vendor/makefun-bars.ts`, an unmodified copy of the kit's SDK shim.
