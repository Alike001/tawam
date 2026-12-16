# Tawam: don't copy the leaderboard, copy a team

**Live app: https://tawam.vercel.app** · **Demo video: https://youtu.be/9typh2n0X1U** · **Docs: https://tawam.vercel.app/docs.html** · Built on [Centaur](https://www.centaur.io) for the Centaur Builder Challenge

Tawam picks traders on X and Telegram who **win often**, **call trades first** and **don't make the same bets**. Then a bot copies their fresh calls with your rules: in **practice mode** with no wallet, or **live on Hyperliquid** from your own account.

![Tawam landing page with the live race chart](docs/landing.png)

It follows the flow on the challenge page, *pick traders → set rules → run it*. It also fixes the step most copy bots get wrong: **which traders to copy**.

---

## The problem

People copy trades they see on X and Telegram. Most pick whoever looks best right now. The data says that loses:

| Evidence | Source |
|---|---|
| The top 5 traders on a leaderboard went from **+16% per trade to −2%** in the months after. Past returns predicted almost nothing (correlation 0.02). | [Centaur, *What is a leaderboard actually worth?*](https://www.centaur.io/blog/what-is-a-leaderboard-actually-worth) |
| Traders who mostly repeat others lost **−2.3%** per trade at 30 days. Traders who called first made **+2.5%**. Copying a call 6 to 24 hours late lost almost 3× more than copying within 6 hours. | [Centaur, *Great trading ideas should be stolen*](https://www.centaur.io/blog/great-trading-ideas-should-be-stolen) |
| A "superteam" picked on hit rate **and independence** was profitable in **77% of weeks**. The all-stars lost in 62%. | Centaur, same leaderboard study |
| Coins fall **−6.5%** on average in the 30 days after big crypto influencers tweet about them. | [Review of Accounting Studies, 2024](https://link.springer.com/article/10.1007/s11142-024-09838-4) |

Centaur's own research describes the fix, but no product lets a normal trader use it. Tawam does.

## Proof on live data

Tawam re-runs Centaur's study on its own API, live, every 20 minutes. Both teams are picked using **only the first half** of the last 90 days, then scored **only on the second half**: trades they had never seen.

Result on 16 Dec 2026 (start with $1,000; each week split it across the group's new trades, held 7 days):

| Group | How it's picked | Trades | Won | $1,000 became |
|---|---|---|---|---|
| **Tawam team** | fair win rate + first calls + different bets | 202 | **53.5%** | **$946 (−5.4%)** |
| Copy everyone | every tracked trader | 2,687 | 45.6% | $906 (−9.4%) |
| Leaderboard stars | best average return | 142 | 41.5% | $855 (−14.5%) |

The market fell over these weeks, so every group lost money. **One split can be luck, so Tawam runs the race seven times**, moving the line between picking data and scoring data (shown live on the landing page):

| Picked on first | Tawam team | Leaderboard stars | Everyone |
|---|---|---|---|
| 40% of the data | **$936** · 48% won | $691 · 34% | $883 · 45% |
| 45% | $867 · 50% | $794 · 37% | **$901** · 45% |
| 48% | **$990** · 52% | $790 · 38% | $883 · 45% |
| 50% | **$946** · 54% | $855 · 42% | $906 · 46% |
| 52% | **$940** · 54% | $882 · 43% | $919 · 46% |
| 55% | **$1,015** · 56% | $951 · 43% | $943 · 47% |
| 60% | **$1,034** · 56% | $863 · 45% | $936 · 47% |

**When we submitted, the Tawam team beat the leaderboard stars in 7 of 7 tests and won more often than them in every one.** The market fell over this period, so most groups lost money, and Tawam's team lost the least. These numbers update live as new trades are scored, so the landing page always has the current count.

The live numbers on the landing page update as new trades are scored. Tawam won't promise profit. It shows that the selection rule matters, on data nobody could cherry-pick.

## How Tawam meets the judging criteria

| Criterion | How Tawam meets it |
|---|---|
| **Centaur data drives it** | Every decision comes from Centaur positions and track records: who joins the team (7-day fixed returns, first calls, bet overlap), which calls the bot copies, the race, the time machine, and the source post behind each call. Without Centaur there is no product. |
| **Originality, creativity, reach** | Other copy tools rank by returns, the exact method Centaur showed fails. Tawam picks a *team* the way Centaur's research says works, and proves it out of sample, seven ways, live. It also ships the **trading twin and nemesis** finder Centaur's team asked for on X. Shareable: "Share my team on X" and shareable twin results. |
| **Works end to end** | Live at https://tawam.vercel.app on real Centaur data (6,000+ positions, 340+ traders), refreshed every 20 minutes. Practice mode needs nothing; live mode places real Hyperliquid orders. |
| **Docs and demo** | This README (run it in 10 minutes, no dependencies), MDX docs at [/docs.html](https://tawam.vercel.app/docs.html), an open JSON API, and a [2-minute demo video](https://youtu.be/9typh2n0X1U). |

## What you can do (judge walkthrough, about 3 minutes)

| Do this | You'll see |
|---|---|
| Open **https://tawam.vercel.app** | The live race chart: the Tawam team vs leaderboard stars vs everyone, on real Centaur trades. Below it are the team's latest real calls, each linked to its post. |
| Press **Build my team, free** | **Step 1:** 8 traders with verified win rates, first-call rates and the assets they trade, plus a check that no two make the same bets. Remove anyone, or add from the bench. |
| **Next** | **Step 2:** your rules: longs/shorts, skip calls older than 6h, first calls only, size per trade, stop loss, take profit, max open trades. Each rule explains the research behind it. The **time machine** beside them replays your rules on the team's real calls from the last 60 days and updates as you click (labelled a best case, since the team was picked on the same data). |
| **Next** → **Start my bot** (Practice) | The bot starts with $10,000 of practice money. It checks the team every minute (countdown and **Check now** on the bot card), copies calls that pass your rules, and closes trades on stop loss, take profit, or **when the trader exits**. |
| **Signals** tab | Every call shows the trader's record, ★ *First call* or *Copy of X*, time since the call, price now vs their entry, how many **proven traders are on each side**, the original post, and a one-tap **Open on Hyperliquid** link. If nothing passes your rules, it tells you why for each call. |
| **Team** tab | Your exact team's last-90-days stats vs everyone, a same-bet warning, and **Share my team on X**. |
| **Trades** and **Bot log** tabs | Open and closed trades with live P&L, and a timestamped log of every check, copy, skip and close. |
| **Live** switch (top left) | Three guided steps: connect a wallet, Tawam checks your USDC balance on Hyperliquid (and explains how to fund it), approve a trading key once. Then the same bot places real orders on testnet or mainnet, with stop loss and take profit sent with the order. |
| **🔔 Get alerts** | A browser notification when your team makes a fresh call. |
| **/twin.html** | Tap what you hold: your trading twin, your nemesis, and a stress test of every position. |

| Step 1: your team | Step 2: your rules | The bot's signals |
|---|---|---|
| ![Team](docs/team.png) | ![Rules](docs/rules.png) | ![Signals](docs/signals.png) |

## How it uses Centaur

| Centaur endpoint | What Tawam does with it |
|---|---|
| `POST /v2/positions/query` with `fixedWindows: 1D, 7D, 30D` | Pulls every position opened in the last 90 days (about 6,000) in 8 parallel time slices, in about 3 seconds. This drives team picking, first-call detection and the race. |
| `GET /v2/positions/open?assetIds=` | Current prices and who holds what right now, read per asset in parallel (under 1s), for practice P&L, stop losses and the "proven traders on each side" check. |
| `GET /v2/events?positionIds=` → `GET /v2/messages?ids=` | The original post behind every call (system-generated events are skipped, as Centaur's skill guide advises). |
| `GET /v2/traders?traderIds=`, `GET /v2/assets?assetIds=` | Names, handles, avatars, logos. |
| `GET /v2/traders/stats`, `GET /v2/instruments` | Twin finder records and ticker lookup. |

## How the team is picked

All of this is in [`api/_engine.js`](api/_engine.js):

1. **Score:** each trader's trades are scored 7 days after entry, using Centaur's fixed returns. Losses count.
2. **Fair win rate:** `(wins + 5) / (scored + 10)`, so 3 lucky wins can't top the list. A trader needs 8+ scored trades and a trade in the last 14 days, because quiet accounts send no signals.
3. **First calls:** a trade is a *first call* if no other tracked trader opened the same asset and direction in the 24 hours before. Otherwise it's a *copy of* whoever did. Ranking adds a bonus for first-call rate.
4. **Independence:** walking down the ranking, a trader joins only if their bets (asset + direction) overlap less than 25% with every teammate's. This is the "superteam" rule from Centaur's study.
5. **Race:** pick on the first half of the window, score on the second half, and compare with the top average returns ("leaderboard stars") and with everyone. Then repeat at six other split points (`robust()`), so one lucky split can't carry the result.

## Trading twin and nemesis

At [/twin.html](https://tawam.vercel.app/twin.html), tap the assets you hold (long or short). Tawam compares your book with every live position from 300+ tracked traders and shows:

- **Your twin:** the verified trader whose open positions match yours most.
- **Your nemesis:** the one betting the opposite way, so you know who you're fading.
- **A stress test:** for each of your positions, how many proven traders are with you and against you.

This answers a request from Centaur's own team on X: [Alissa Clausius found her "trading twin" by hand](https://x.com/clausikami/status/2131347390665826681) and asked for someone to build it properly; Tony Cotzias asked for the nemesis.

## Why Hyperliquid

- **The challenge names it.** Centaur's challenge page lists Hyperliquid among the venues to build on, and its example flow is *pick traders → set rules → run it*, which needs somewhere to run.
- **It lists what Centaur's traders trade.** About 235 crypto perps plus 150+ stocks and commodities (HIP-3, e.g. `xyz:NVDA`), so almost every call has a market.
- **No sign-up or KYC.** A wallet is enough, which matches Tawam's "no login" design.
- **Keys that can't withdraw.** Hyperliquid's API wallets ("trading keys") can trade but not move funds, so the bot can run safely from the browser.
- **Open API with CORS.** Orders go straight from the user's browser to Hyperliquid. Tawam's server never touches keys or money.

## Live trading, safely

> **Before you try live mode: who can use it.** Hyperliquid only accepts a trading key from an address that has funds on that network, and its testnet faucet only funds addresses that have **deposited on Hyperliquid mainnet at least once** (minimum 5 USDC, from Arbitrum). So a brand-new wallet can't trade live, on testnet or mainnet, until it has been funded. Practice mode needs nothing and works for everyone.
>
> To test live: (1) pick one wallet address and use it everywhere; (2) deposit 5+ USDC on [app.hyperliquid.xyz](https://app.hyperliquid.xyz); (3) for play money, claim 1,000 test USDC at [app.hyperliquid-testnet.xyz/drip](https://app.hyperliquid-testnet.xyz/drip) with the same address; (4) in Tawam press **Live**, pick your wallet, check the balance, approve the trading key.


- The wallet signs **one** `approveAgent` message. A trading key is created **in the browser** and stored only there.
- Orders are signed in the browser (EIP-712 "phantom agent", same as Hyperliquid's SDK) and sent straight to Hyperliquid. **Tawam's server never sees keys or funds.** The key can trade but can't withdraw, and you can revoke it on Hyperliquid.
- Market orders are IOC with 3% slippage. Stop loss and take profit go with the entry as reduce-only trigger orders (`normalTpsl`).
- The signing was tested against Hyperliquid testnet: the exchange recovers exactly the key's address from our signature.

## Run it yourself (about 10 minutes)

You need **Node 20+** and a **free Centaur API key**. There's nothing to install: no dependencies, no build step.

1. **Get a key:** sign up at [app.centaur.io](https://app.centaur.io), open your user settings, press **API Keys**.
2. **Clone and configure:**
   ```bash
   git clone https://github.com/Alike001/tawam.git
   cd tawam
   cp .env.example .env      # then paste your key: CENTAUR_API_KEY=...
   ```
3. **Run:**
   ```bash
   npm run dev
   ```
   Open http://localhost:3000 for the landing page, or http://localhost:3000/app.html for the app.

The first load takes a few seconds while it reads 90 days of trades. After that it's cached for 20 minutes.

**Deploy:** `npx vercel`, add `CENTAUR_API_KEY` as an environment variable, then `npx vercel --prod`.

## Open API (for bots and agents)

```
GET /api/team                           today's team, the stars, the bench, and the out-of-sample race
GET /api/team?ids=608,3154              stats and same-bet check for any team you choose
GET /api/signals?ids=608,3154&hours=24  recent calls with first-call flag, crowd, Hyperliquid market and source post
GET /api/replay?ids=608,3154&dir=both&first=0&sl=8&tp=0&size=2&days=60   time machine for any team and rules
GET /api/prices?assets=1,822            latest Centaur prices per asset
GET /api/match?p=BTC:long,NVDA:long     your trading twin and nemesis
GET /api/traders?q=ansem                find a tracked trader
```

## Project layout

```
api/_engine.js     90-day history, scoring, first calls, team picking, race, signals
api/_lib.js        Centaur client, caching, twin matching, source posts
api/team.js        GET /api/team
api/signals.js     GET /api/signals
api/prices.js      GET /api/prices
api/replay.js      GET /api/replay (time machine)
api/match.js …     twin finder endpoints
public/index.html  landing page (landing.js draws the live race)
public/app.html    the app: onboarding, bot, signals, trades, bot log, team, rules (app.js)
public/docs/*.mdx  the docs, rendered by public/docs.html
public/hl.js       Hyperliquid signing and orders, loaded only in live mode
public/common.js   shared formatting, signal cards, chart
public/ui.css      design system: ink on paper, colour only with meaning
dev.js             local server running the same handlers as Vercel
```

## Limits, honestly

- Centaur's API history covers the last 90 days, so the race uses about 6 weeks of out-of-sample trades. It's a small sample, and the page says so.
- Practice P&L uses Centaur's latest price for each asset, refreshed every minute. Live P&L comes from Hyperliquid.
- The bot runs while the app is open in a browser tab. Nothing runs on our server with your keys.
- Live auto-trading covers Hyperliquid's main perp markets. Stock markets (HIP-3, like `xyz:NVDA`) open on Hyperliquid in one tap.
- Good traders post a few calls a week, so the bot is patient by design.
- The time machine is in-sample (the team is picked on the same 90 days), so it's a best case. The race is the fair test.
- **Live mode needs a Hyperliquid-funded wallet.** A wallet that has never deposited on Hyperliquid mainnet can't get testnet funds and can't approve a trading key on either network. Such users can use practice mode (everything else works), or deposit 5+ USDC on mainnet first.

**Not financial advice.** Tawam shows what public traders did and how those calls performed. Past results don't promise future ones. Start in practice mode.

## Tech stack

Vanilla HTML, CSS and JavaScript (no framework, no build step), Vercel serverless functions in Node (no npm dependencies), Centaur API v2, Hyperliquid API. Browser-side signing uses `@noble/curves`, `@noble/hashes` and `@msgpack/msgpack` loaded from esm.sh only in live mode. Docs are MDX files rendered with `marked`.

## License

[MIT](LICENSE). Fork it, build on it.

---

Built by [@IamAlikeX](https://x.com/IamAlikeX).
