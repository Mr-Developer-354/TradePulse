# TradePulse: Paper Trading Platform

A paper trading terminal on **real market prices** (not simulated), with India (NSE) and Forex modes, live candlestick charts, an order engine and performance analytics. Orders are paper only: nothing reaches a broker.

## Run it

Needs Node 18+ (no npm install). The small server proxies Yahoo Finance, because browsers can't call it directly.

**Windows:** double-click `Start.bat`. It starts the server and opens the page in your browser. Keep its window open while trading.

**Any OS:**

```bash
npm start
```

Open http://localhost:3000. Opening `index.html` directly will not work.

**GitHub Pages:** the page at https://mr-developer-354.github.io/TradePulse/ needs the price proxy in `worker/` to show live prices. See `worker/README.md`.

## Modes

Use the **India / Forex** switch in the header. Each mode has its own account, orders and history.

- **India**: 10 NSE stocks and ETF, account in INR (starts at 10,00,000), 1x or 5x leverage, 20 INR per order. Orders are blocked outside 9:15 to 15:30 IST, Mon to Fri.
- **Forex**: 10 spot pairs, account in USD (starts at 10,000), 1x to 50x leverage, quantity in units (steps of 1,000). P&L on non-USD-quoted pairs (USDJPY, EURJPY ...) is converted to USD at the live rate. Orders are blocked on weekends.

## Data accuracy

Prices come from Yahoo Finance's free chart feed, polled every 4 seconds. Forex is near real time. **NSE quotes can lag about 15 minutes.** Bid/ask is not provided, so it is derived from the spread setting (basis points). Fills use that synthetic bid/ask, not a live order book, so the order book panel is hidden. For true real-time Indian data, replace `quote()` and `history()` in `server.js` with a broker API (Zerodha Kite, Upstox, Angel One, Fyers; needs your keys, kept server side). For forex, OANDA's practice API is a good fit.

## Project structure

```
tradepulse/
├── server.js       Static server + Yahoo Finance proxy (/api/quotes, /api/history)
├── index.html      Page layout (header with chart controls, tabbed watchlist/order-ticket side panel, chart, account tabs, settings dialog)
├── css/styles.css  Theme tokens (light/dark) and layout
├── js/app.js       All application logic
├── worker/         Cloudflare Worker price proxy for the GitHub Pages site
├── package.json
└── README.md
```

## Features

- **Charts**: candles, bars or line; 1m, 5m, 15m, 1h and 1D timeframes; volume, SMA 20, EMA 50, Bollinger Bands; RSI 14 and MACD (12, 26, 9) in synced sub-charts; OHLC legend; position, order and alert price lines; click the chart to set limit, stop or alert prices.
- **Drawing tools**: trend line, horizontal line, rectangle, Fib retracement and text notes, from the toolbar on the left of the chart. Drawings are kept per symbol in this browser. Click a drawing to select it, drag it or its handles, press Delete to remove it, or clear all from the toolbar.
- **Trading on the chart**: drag the green up-arrow (Buy) or red down-arrow (Sell) onto the chart to place a limit or stop order at that price. Limit or stop prices on the chart are labels you can drag up or down to modify the order; a move that would fill at once is refused and snaps back. The × on a label cancels the order. Quantity comes from the Trade panel.
- **Chart settings**: the gear on the chart toolbar sets candle colours, grid lines and a magnet crosshair.
- **Orders**: market, limit, stop and trailing stop orders (percent or dollar trail, exit-only); optional stop loss and take profit (OCO exits); long and short; bid/ask spread; commission; per-market leverage; buying power validation.
- **Price alerts**: set an alert from the Alerts tab or with Set alert plus a chart click; you get a toast and a short beep when it triggers.
- **Account**: equity, buying power, open P&L, total return; positions with one-click close; open orders; trade history; performance stats and equity curve.
- **Persistence**: account, orders and settings are stored in `localStorage`; reset from Account settings.
- **UI**: light and dark theme, responsive layout. Timeframe, chart type, indicators and Set alert sit in the header bar next to the logo. Markets and Trade share one side panel on the right: switch between them with the tabs at its top (the choice is remembered, and clicking the chart to set a limit or stop price switches to Trade). The chart type and indicators dropdowns show only icons for what is currently selected (hover for names). The account panel has two icon buttons at the right of its tab bar: a collapse/open toggle (collapsing leaves a one-line summary of positions, open orders, alerts, open P&L, net P&L and win rate; click an item to jump to that tab) and a maximize/restore button. Your dragged height is remembered, but the panel always starts collapsed when the page loads or refreshes.

## Where to change things (js/app.js)

| What | Look for |
|---|---|
| Add or edit symbols (Yahoo tickers) | `CFG.in.syms` / `CFG.fx.syms` |
| Symbols, currency, start balance, leverage, fees | `CFG` at the top of app.js |
| Order execution rules | `execute()`, `processOrders()` (limit, stop, trailing), `marginCheck()` |
| Alerts | `addAlert()`, `checkAlerts()` |
| Order book | `stepBook()`, `renderBook()` |
| RSI and MACD | `rsiSeries()`, `macdSeries()`, `rebuildSubs()` |
| Chart building and indicators | `rebuild()`, `chartTick()`, `sma()`, `ema()`, `bb()` |
| Drawing tools and chart drag handles | `renderDraw()`, `drawDown()`, `renderTrade()`, `pillMove()`, `dropOrder()` |
| Chart settings | `chartPref()`, `saveChartSettings()` |
| Colours and fonts | `:root` tokens at the top of `css/styles.css` |

## Notes

- Paper trading only. Nothing here connects to a broker or uses real money.
- Charts use [TradingView Lightweight Charts](https://github.com/tradingview/lightweight-charts) 4.1.3 (Apache-2.0) from jsDelivr.
