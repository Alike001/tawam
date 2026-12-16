# Tawam (توأم): find your trading twin on X

**Tap what you hold. Tawam shows you the verified trader on X who holds the same trades (your twin), the one betting against you (your nemesis), and whether the stronger traders are on your side, trade by trade.**

Live: **https://tawam.vercel.app** · Built on the [Centaur](https://www.centaur.io) API for the Centaur Builder Challenge.

## Why

Retail traders copy what they see on X, but follower count says nothing about skill:

- After 180 big crypto influencers tweeted about coins (about 36,000 tweets), prices popped on the day and were **down 6.5% after 30 days** ([Review of Accounting Studies, 2024](https://link.springer.com/article/10.1007/s11142-024-09838-4)).
- **56% of finance influencers lose their followers money, and they have more followers than the skilled ones** ([Journal of Finance](https://afajof.org/management/viewp.php?n=119896)).

So two questions matter more than "is this influencer good?":

1. Who already holds **my** trades, and do they actually win?
2. Who is on the **other side** of my trades, and are they better than the people on mine?

Tawam answers both in one tap, using Centaur's verified positions: every trade is taken from a real post, priced at the minute it was posted, and scored 30 days later, losing trades included.

## What it does

| Feature | What you see |
|---|---|
| **Your twin** | The tracked trader holding the most of your trades on the same side, their match %, their 30-day record, and the **original post** behind each shared trade. |
| **Better twin to watch** | Your closest twin isn't always good. Tawam also shows the best verified trader who still shares at least half your book. |
| **Your nemesis** | The trader betting against the most of your trades, with their record and their posts. Know who you're fading. |
| **Stress test** | For each asset: how many traders are with you and against you, how many of each side are *strong*, and the toughest trader against you. |
| **A famous trader's book** | Search any tracked trader (e.g. Ansem) to see *their* twin and nemesis. |
| **Share card** | A ready-made image and a one-tap X post: "My trading twin on X is @… (80% match). My nemesis is @…". The link reopens the same result. |
| **Open API** | `GET /api/match?p=BTC:long,NVDA:long` returns JSON that bots and AI agents can use. |

**Honest numbers.** A record means the win rate on trades checked 30 days after they opened, losing trades included. A trader with fewer than **10** checked trades is shown as "not enough trades yet", never ranked. "Strong" means 55%+ wins on 10+ checked trades. Tawam never trades, never asks for an account, and gives no advice.

## How it works

```
Browser (plain HTML/CSS/JS, ~25 KB)
   │  /api/match?p=NVDA:long,BTC:long
   ▼
Serverless function (Node, no dependencies; the API key stays on the server)
   ├─ /v2/instruments       ticker → Centaur asset
   ├─ /v2/positions/open    every live position (about 1,800), cached 5 min
   ├─ /v2/traders/stats     30-day win rate, average return, sample size
   ├─ /v2/traders           names, handles, avatars
   ├─ /v2/assets            names and logos
   └─ /v2/events → /v2/messages   the original X / Telegram post for each position
```

Matching: for every trader, compare each asset in your book with theirs. Same direction counts as a match, opposite direction counts as against. Twin = most matches (ties broken by fewer conflicts, then better verified record). Nemesis = most conflicts (ties broken by the stronger record).

## Run it yourself (about 10 minutes)

You need Node 20+ and a free Centaur API key.

1. **Get a key:** sign up at [app.centaur.io](https://app.centaur.io), open your user settings, and press **API Keys**.
2. **Clone and configure:**
   ```bash
   git clone https://github.com/Alike001/tawam.git
   cd tawam
   cp .env.example .env    # paste your key: CENTAUR_API_KEY=...
   ```
3. **Run:**
   ```bash
   npm run dev
   ```
   Open http://localhost:3000. There is nothing to install: no dependencies.

The first request takes about 10–15 seconds while it loads every open position. After that the cache makes it about 1–2 seconds.

**Deploy to Vercel:** `npx vercel`, then add `CENTAUR_API_KEY` as an environment variable and run `npx vercel --prod`.

## API

```
GET /api/match?p=BTC:long,NVDA:long,TSLA:short   # your twin, nemesis and stress test
GET /api/match?trader=578                        # a tracked trader's own book
GET /api/popular                                 # most-held assets right now
GET /api/traders?q=ansem                         # find a tracked trader
```

## Project layout

```
api/_lib.js       Centaur client, caching, matching
api/match.js      twin / nemesis / stress test endpoint
api/popular.js    most-held assets for the one-tap picker
api/traders.js    trader search
public/           the whole front end (no build step)
dev.js            local server that runs the same handlers
```

## Limits

- Centaur measures trades that traders disclose publicly. It does not see their full accounts or check on-chain.
- Some posts are labelled "assumed" by Centaur (inferred, not stated outright). Tawam shows them like other posts but never counts auto-generated system events.

Not financial advice.

Built by [@IamAlikeX](https://x.com/IamAlikeX).
