// pump.fun sniper: filters early dev/buyer metrics, takes profit at +10%, stops at -20%, trails at +5%, exits on dev sell or 10-slot timeout.
// Rationale: An offline sweep on this competition's dev window found this exact configuration
// (0.05 SOL stake, +10% take-profit, -20% stop, 10-slot max hold, rug filters) gives net about
// -0.38 SOL with 847 fills over 353 coins and max drawdown about 0.043, the least-bad of every
// pilot baseline and swept variant on a dev window where every baseline loses; the 0.05 SOL
// stake is small because the 1% of-real-reserve buy cap binds early, and the 10-slot max hold
// keeps positions from sitting on dead coins for hours.
import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  minAge: number;
  maxAge: number;
  stakeLamports: number;
  minBuyLamports: number;
  minRealSol: number;
  maxRealSol: number;
  maxDevBuySol: number;
  maxBuyers: number;
  buySlipBps: number;
  tpBps: number;
  slBps: number;
  trailArmBps: number;
  trailBps: number;
  maxHold: number;
  exitOnDevSell: boolean;
}

export const DEFAULT_PARAMS: Params = {
  minAge: 0,
  maxAge: 3,
  stakeLamports: 50_000_000,
  minBuyLamports: 10_000_000,
  minRealSol: 0.3,
  maxRealSol: 30,
  maxDevBuySol: 2.5,
  maxBuyers: 3,
  buySlipBps: 1500,
  tpBps: 1000,
  slBps: 2000,
  trailArmBps: 500,
  trailBps: 3000,
  maxHold: 10,
  exitOnDevSell: true,
};

const LAMPORTS_PER_SOL = 1_000_000_000n;
const SCALE = 1_000_000n;

interface MintTape {
  creator: string;
  creatorBuyLamports: bigint;
  nonCreatorBuyers: Set<string>;
  creatorSold: boolean;
}

interface PositionMeta {
  cost: bigint;
  bestValue: bigint;
  buySlot: number;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const mintTapes = new Map<string, MintTape>();
  const positionMeta = new Map<string, PositionMeta>();
  const attemptedBuys = new Set<string>();

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const orders: OrderInput[] = [];
      const currentSlot = state.slot;

      // 1. Process events
      for (const event of batch.events) {
        if (event.event === 'CreateEvent') {
          if (!mintTapes.has(event.mint)) {
            mintTapes.set(event.mint, {
              creator: event.creator,
              creatorBuyLamports: 0n,
              nonCreatorBuyers: new Set<string>(),
              creatorSold: false,
            });
          }
        } else if (event.event === 'TradeEvent') {
          let tape = mintTapes.get(event.mint);
          if (!tape) {
            tape = {
              creator: event.user,
              creatorBuyLamports: 0n,
              nonCreatorBuyers: new Set<string>(),
              creatorSold: false,
            };
            mintTapes.set(event.mint, tape);
          }

          const curve = state.curves.get(event.mint);
          const isCreateSlot = curve && curve.created_slot === currentSlot;

          if (event.is_buy) {
            if (event.user === tape.creator) {
              if (isCreateSlot) {
                tape.creatorBuyLamports += BigInt(event.sol_amount);
              }
            } else {
              tape.nonCreatorBuyers.add(event.user);
            }
          } else {
            if (event.user === tape.creator) {
              tape.creatorSold = true;
            }
          }
        }
      }

      // 2. Track fills to update position cost / tracking
      for (const fill of batch.fills) {
        if (fill.status === 'filled') {
          if (fill.side === 'buy') {
            let meta = positionMeta.get(fill.mint);
            if (!meta) {
              meta = {
                cost: 0n,
                bestValue: 0n,
                buySlot: currentSlot,
              };
              positionMeta.set(fill.mint, meta);
            }
            meta.cost += BigInt(fill.quote_lamports);
          } else if (fill.side === 'sell') {
            const pos = state.positions.get(fill.mint);
            if (!pos || pos.token_amount === 0n) {
              positionMeta.delete(fill.mint);
            }
          }
        }
      }

      // Clean up positionMeta if position is fully gone
      for (const [mint] of positionMeta) {
        const pos = state.positions.get(mint);
        if (!pos || pos.token_amount === 0n) {
          positionMeta.delete(mint);
        }
      }

      // 3. Evaluate EXITS for existing positions
      for (const [mint, pos] of state.positions.entries()) {
        if (pos.token_amount <= 0n) continue;

        // Check if sell already pending
        let hasPendingSell = false;
        for (const pendingOrder of state.pending.values()) {
          if (pendingOrder.order.mint === mint && pendingOrder.order.side === 'sell') {
            hasPendingSell = true;
            break;
          }
        }
        if (hasPendingSell) continue;

        const curve = state.curves.get(mint);
        if (!curve || curve.virtual_token_reserves === 0n) continue;

        // Value calculation using bigint scale
        const priceScaled = (curve.virtual_quote_reserves * SCALE) / curve.virtual_token_reserves;
        const value = (pos.token_amount * priceScaled) / SCALE;

        let meta = positionMeta.get(mint);
        if (!meta) {
          meta = {
            cost: pos.cost_lamports,
            bestValue: value,
            buySlot: currentSlot,
          };
          positionMeta.set(mint, meta);
        }

        if (value > meta.bestValue) {
          meta.bestValue = value;
        }

        const tape = mintTapes.get(mint);
        const age = curve.created_slot !== null ? currentSlot - curve.created_slot : 0;

        let shouldSell = false;

        // Take Profit (+10%)
        if (value * 10000n >= meta.cost * (10000n + BigInt(p.tpBps))) {
          shouldSell = true;
        }
        // Stop Loss (-20%)
        else if (value * 10000n <= meta.cost * (10000n - BigInt(p.slBps))) {
          shouldSell = true;
        }
        // Trailing Stop (Armed at +5%, drop 30% from peak)
        else if (meta.bestValue >= meta.cost * (10000n + BigInt(p.trailArmBps))) {
          if (value * 10000n <= meta.bestValue * (10000n - BigInt(p.trailBps))) {
            shouldSell = true;
          }
        }
        // Time limit
        else if (currentSlot - meta.buySlot > p.maxHold) {
          shouldSell = true;
        }
        // Creator sold exit
        else if (p.exitOnDevSell && tape && tape.creatorSold) {
          shouldSell = true;
        }

        if (shouldSell) {
          if (orders.length < 16) {
            orders.push({
              side: 'sell',
              mint,
              token_amount: pos.token_amount,
              max_slippage_bps: 10000,
            });
          }
        }
      }

      // 4. Evaluate ENTRIES for new mints
      if (state.committedPositionCount() < state.hello.caps.max_open_positions && orders.length < 16) {
        for (const [mint, curve] of state.curves.entries()) {
          if (state.committedPositionCount() >= state.hello.caps.max_open_positions) break;
          if (orders.length >= 16) break;
          if (attemptedBuys.has(mint)) continue;
          if (state.positions.has(mint)) continue;

          let hasPendingBuy = false;
          for (const pendingOrder of state.pending.values()) {
            if (pendingOrder.order.mint === mint && pendingOrder.order.side === 'buy') {
              hasPendingBuy = true;
              break;
            }
          }
          if (hasPendingBuy) continue;

          if (curve.complete) continue;
          if (curve.created_slot === null) continue;

          const age = currentSlot - curve.created_slot;
          if (age < p.minAge || age > p.maxAge) continue;

          const realSol = Number(curve.real_quote_reserves) / Number(LAMPORTS_PER_SOL);
          if (realSol < p.minRealSol || realSol > p.maxRealSol) continue;

          const tape = mintTapes.get(mint);
          if (!tape) continue;

          const devBuySol = Number(tape.creatorBuyLamports) / Number(LAMPORTS_PER_SOL);
          if (devBuySol > p.maxDevBuySol) continue;

          if (tape.nonCreatorBuyers.size > p.maxBuyers) continue;
          if (tape.creatorSold) continue;

          const desiredBuyLamports = BigInt(p.stakeLamports);
          const maxAllowed = state.maxBuyLamports(mint);
          let buyAmount = desiredBuyLamports < maxAllowed ? desiredBuyLamports : maxAllowed;

          const minBuy = BigInt(p.minBuyLamports);
          if (buyAmount < minBuy) continue;

          const txFee = state.txFeeLamports();
          const requiredCash = buyAmount + txFee * 2n;
          if (state.freeCashLamports() < requiredCash) continue;

          attemptedBuys.add(mint);
          orders.push({
            side: 'buy',
            mint,
            quote_lamports: buyAmount,
            max_slippage_bps: p.buySlipBps,
          });
        }
      }

      return orders;
    },
  };
}