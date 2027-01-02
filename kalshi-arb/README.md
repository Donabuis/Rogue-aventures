# Kalshi lock-in bot: Bitcoin and metals

This bot only takes trades on Kalshi that **pay more than they cost no matter where the price ends up**. It does not
predict Bitcoin or gold. It looks for moments when two or more contracts on the same settlement price are priced
inconsistently, and buys the combination.

Example it found on Jan 1, 2027 (Bitcoin at 10 AM ET):

| Buy | Price | Pays $1 if |
|---|---|---|
| YES "above $48,799.99" | $0.99 | price ends above $48,799.99 |
| NO "$48,800 to $48,899.99" | $0.98 | price ends outside that range |
| NO "above $48,899.99" | $0.02 | price ends at or below $48,899.99 |

Two of the three always win, so the set always pays at least $2.00. With fees it cost $1.9934, a locked profit of 0.66 cents.

## Can it "always gain and never lose"?

No. Nothing can, and a tool that claims it is lying to you. What this one does is refuse every trade that is not locked.
That leaves two honest problems:

1. **It rarely finds anything, and the profit is tiny.** See the measurements below. Most of the time it does nothing.
2. **A small loss is still possible** while buying. Kalshi cannot fill several orders as one, so the first contract can
   go through and the second can be gone a moment later. The bot then finishes the set or sells back, whichever costs
   less. It plans each trade so that this should cost at most `--max-rescue-loss` (default $1), and stops for the day at
   `--max-daily-loss` (default $3). In a violent move the real loss can be larger than planned.

## What I measured

Real Kalshi quotes, checked minute by minute:

| Markets | Period | Checks | Locks found |
|---|---|---|---|
| Bitcoin, hourly | 14 days, to Jan 1, 2027 | 19,352 | **34**, about 2.4 a day, each worth 0.26 to 1.20 cents per set |
| Gold, silver, copper, platinum, palladium | 5 days, to Jan 1, 2027 | 21,889 | **1** (palladium, 0.49 cents) |

I then looked up how those 34 Bitcoin sets really settled. Every one paid at least what the bot promised.

What that is worth per day, if every one of the 34 had been caught:

| Spent per trade | If offers were unlimited | Only counting contracts that really traded at those prices |
|---|---|---|
| $25 | $0.17 | $0.08 |
| $100 | $0.71 | $0.25 |
| $300 | $2.13 | $0.45 |
| $3,000 | $21.36 | $0.85 |

The last column is the realistic one, though it can be a little low because offers nobody took are not counted. **More money
barely helps**: there are only so many contracts at those prices.

A half-filled set costs about 1.5 cents to sell back, while a full one earns about 0.5 cents. So roughly 4 out of 5 attempts
must fill completely just to break even, at any size.

29 of the 34 were there at only one minute mark, other bots look for the same thing, and two weeks is a short sample. To
repeat the measurement: `python -m kalshi_arb replay --assets btc --hours 24`.

### Tested and rejected: buy the likely side, sell when it drops a cent

Replayed on 1,963 settled 15-minute Bitcoin bets (Nov 25 to Dec 15, 2026), assuming every sale happened at exactly one cent
lower, which is better than any real bot would get:

| Price paid | Sold early | Average result | Per $300 bet |
|---|---|---|---|
| 70-80c | 95% (89% within a minute) | -3.4c a contract | -$13 |
| 80-90c | 93% (87%) | -2.7c | -$9 |
| 90-97c | 84% (77%) | -0.9c | -$3 |

The last 300 Bitcoin and 263 gold bets gave the same picture. The price moves a cent almost at once whether or not the bet is
right, and every round trip pays the spread and two fees. Simply holding to the end came out between -3c and +0.3c: the likely
side wins about as often as its price says, so there is nothing left over.

## Try it (no account, no money)

Needs Python 3.10 or newer (tested on 3.13).

```
cd kalshi-arb
pip install -r requirements.txt
python -m kalshi_arb scan                  # look once
python -m kalshi_arb watch --assets btc    # paper trading against the real order books; Ctrl-C to stop
python -m kalshi_arb report                # what was promised, and what it really paid
```

`watch` is paper trading unless you say otherwise. Paper results are a little optimistic: on paper nobody races you for
the same offer.

## Real money, if you still want to

Do these in order. Each step is there to catch a problem while it is cheap.

1. Let paper mode run for a week or two and read `report`. If it shows almost nothing, real money will too.
2. Read Kalshi's fee schedule in your browser (linked at the bottom of kalshi.com). The bot assumes
   `0.07 x contracts x price x (1 - price)`. That formula matches a worked example in Kalshi's own documentation, but the
   official PDF cannot be read by programs, so a person has to check it.
3. Make a key on [demo.kalshi.co](https://demo.kalshi.co) (Account & security, API Keys) and test with fake money:
   ```
   export KALSHI_KEY_ID=...            # Windows: set KALSHI_KEY_ID=...
   export KALSHI_KEY_FILE=kalshi.key   # the file you downloaded; never share or upload it
   python -m kalshi_arb check --mode demo
   python -m kalshi_arb watch --mode demo --assets btc
   ```
4. For the real exchange, make a key on kalshi.com and move cash to the **Crypto & Commodities** exchange index on your
   account page (the API can only spend money that is there). Leave **Collateral return** switched off: with it on, Kalshi
   may not let the bot sell a half-filled set.
   ```
   python -m kalshi_arb check --mode live
   python -m kalshi_arb watch --mode live --assets btc --yes-trade-real-money
   ```

**Not tested:** real orders, in demo or live. I had no Kalshi key. Order handling was tested against a simulated exchange
built from Kalshi's documentation, so treat your first demo runs as part of the testing.

### Limits

| Option | Default | Meaning |
|---|---|---|
| `--max-per-trade` | $25 | most spent on one set, fees included |
| `--max-total` | $100 | most tied up at once |
| `--max-rescue-loss` | $1 | planned cap on the loss from a half-filled set |
| `--max-daily-loss` | $3 | stop for the day after losing this much, for any reason |
| `--assets` | all | `btc`, `gold`, `silver`, `copper`, `platinum`, `palladium`. Bitcoin trades around the clock; metals close on weekends and holidays |

To stop it: Ctrl-C, or create a file named `STOP` in the folder it runs in. It stops by itself if something does not add
up, and tells you what you are holding. If it was killed in the middle of a trade, it will not start again until you have
looked at your account.

## What can still go wrong

- **Half-filled sets**, as above. This is the main risk.
- **Kalshi's judgement.** Its rules let it review or settle a market differently in unusual cases. Nothing protects
  against that.
- **No Bitcoin data at settlement.** Kalshi then resolves every Bitcoin market to No. The bot counts this as a possible
  outcome, so its locks survive it. It is why "buy YES on every range for under $1" is *not* treated as safe.
- **Rule changes.** The bot trades only markets whose rule text matches, word for word, wording it knows. If Kalshi
  rewrites a rule, the bot ignores those markets and says so.
- **Location and taxes** are yours to check.

`scan` also lists sets that would be locked *if* something extra were true (for example, that no index data is missing).
Those are shown so you can see them, and never traded.

## How it works

| File | Job |
|---|---|
| `rules.py` | turns rule text into an exact condition, or refuses |
| `groups.py` | decides which markets settle on the very same number |
| `engine.py` | finds combinations that cannot lose (negative cycles in a graph of outcomes) |
| `verify.py` | separate check: adds up the payout in every possible outcome |
| `fees.py` | upper limit on fees, including rounding |
| `execute.py` | buys the set, or gets out of a half-filled one |
| `scanner.py`, `api.py`, `feed.py` | market data and Kalshi's API |
| `journal.py`, `cli.py`, `replay.py` | records, commands, history test |

Run the tests with `python -m pytest`. They use recorded market data and never touch the network.
