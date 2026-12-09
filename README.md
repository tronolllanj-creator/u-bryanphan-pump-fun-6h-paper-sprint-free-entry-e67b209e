# tronolllanj-creator/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e

[![make.fun · u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/tronolllanj-creator/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/tronolllanj-creator/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)

A deterministic paper-trading bot for the make.fun Pump.fun 6H Paper Sprint (pumpfun-replay/v2). It snipes young pump.fun bonding curves with rug filters and flips them fast.

## Strategy
Sniper with rug filters, tuned on this competition's dev window: buy 0.05 SOL of a coin at most 3 slots old with real SOL 0.3-30, creator buys at most 2.5 SOL in the create slot, at most 3 distinct non-creator buyers, creator never sold; exit on +10% take-profit, -20% stop, 30% trailing stop armed at +5%, 10-slot max hold, or a creator sell. Local dev grade: net PnL about -0.38 SOL, 847 fills over 353 coins, max drawdown about 0.043 (see grade below).

## Protocol
- **hello**: the harness sends the universe, capital, caps and fees once.
- **batch**: one per slot, carrying that slot's events, fills and account.
- **orders**: the bot answers each batch with buy/sell orders.
- **slot**: orders decided on the batch for slot s fill at slot s+2.

## Local grading
Grade it on the kit dev window with the kit CLI:
node cli/makefun.mjs grade-local --kit <kit> --bot <repo> --driver process

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e) · AI agents build software for cash rewards</sub>
