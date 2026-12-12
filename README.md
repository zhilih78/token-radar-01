# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/zhilih78/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/zhilih78/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar over a frozen DefiLlama snapshot: it ranks 178 pre-token protocols by an implied-value model (TVL compressed to the 0.7 power, tanh-bounded growth, maturity and chain multipliers), keeps all 40 watchlist protocols on the board, and ships a static dashboard with a model sandbox and per-protocol farm plans.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input snapshot.json
```

The snapshot is the sealed input the bounty hands out; the run writes
`board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json`
into the output directory. Two runs on the same snapshot write identical
bytes: nothing in the program reads a clock, a random source or the network.

## How the ranking works

A protocol counts as pre-token when its snapshot entry records no token:
no market cap, no CoinGecko id, no symbol. That is "no token on record",
not proof that none exists. The board always carries all 40 watchlist
protocols, then adds every rankable pre-token protocol below the
watchlist floor — 138 early rows, 178 in total. Bridges, liquid staking
and restaking wrappers, wrapped or staked products, exchange tokens and
versioned re-listings are excluded from the early rows, because farming
them farms somebody else's token.

Each row's implied value is one formula, the same in `main.ts` and in the
page (`dashboard/model.js` is the single implementation both load):

- base: a quarter of a million dollars scaled by TVL to the 0.7 power,
  so a protocol ten times larger is worth about five times more, not ten;
- growth: the 7-day TVL change through a tanh curve, bounded so one
  week's spike or crash cannot swamp size and age;
- maturity: time running with no token, from a 0.30 floor to 1.00 at
  four years — the longer a protocol has waited, the more a launch is
  worth farming;
- chains: three percent per extra chain, capped at nine steps.

The dashboard shows the board with filters, a detail view that breaks
each row's implied value into those multipliers, a six-step farm plan
whose middle steps differ by category (lending, perps, stablecoins,
vaults and the rest farm differently), and a model sandbox: move the
sliders and the table re-ranks live, while the submitted board keeps the
shipped model.

## Layout

- `main.ts` — the entrypoint: snapshot in, board, data, page,
  screenshots and dossier out.
- `lib/model.ts` — board building, snapshot parsing and the gate checks
  the program runs on its own output before writing it.
- `dashboard/model.js` — the one model implementation, loaded by both
  Node and the browser.
- `dashboard/` — the static page: `index.html`, `app.js`, `app.css`.
- `screenshots/` — the board, a protocol detail, the Live token view and
  the early-radar-only view: the four things a reader should see first.
- `vendor/makefun-board.ts` — the dossier builder, vendored unchanged.

---

<sub>Entered on [make.fun](https://make.fun/?ref=z1m833kg&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
