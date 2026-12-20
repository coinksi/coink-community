# 市场扫描与提醒 · Market scanner

从看盘菜单打开「市场扫描与提醒」。点击交易对切换主图；星号按交易所、市场类型和交易对分别收藏。自选不混同现货与永续，数据暂时不可用时也可移除。扫描器、自选及提醒配置保存在当前浏览器工作区。无需钱包、模型或私人 API Key。

Open **Market scanner & alerts** from the chart menu. Select a pair to open the chart. Stars keep each venue, spot/perpetual market and symbol separate. Preferences and recent triggers are local to this browser workspace. No wallet, model or private API key required.

## 数据口径 · Data

- Binance and Bybit public USDT quotes, positive 24h quote turnover, non-stale snapshot time. Missing channels are named. A total outage keeps the last snapshot labelled stale and suspends monitoring. These are rolling 24h figures, not UTC sessions. Binance quotes use `/api/v3/ticker/24hr` and `/fapi/v1/ticker/24hr`; Bybit uses `/v5/market/tickers` (`spot` / `linear`).
- `price`, `open`, `high`, `low`: USDT. `volume`: 24h **quote** turnover (USDT). `change = 100*(price/open-1)`, `range = 100*(high-low)/open`. `basis = 100*(perp/spot-1)` only for the same venue, symbol and snapshot times no more than 15 seconds apart. A snapshot time is not an individual trade timestamp.
- `funding`：每期百分数。Binance 采用 `/fapi/v1/premiumIndex` 的 `lastFundingRate`，仅在 `/fapi/v1/fundingInfo` 明示时展示周期；Bybit 采用 `fundingRate` 和 `fundingIntervalHour`。不把不同周期的数字视作等价收益，缺失周期不擅自按 8h 补全。所列费率非用户已结算账单。
- Breadth counts advancing, declining and flat pairs for **one venue and market type**. Sector baskets are a small, overlapping selection, not official classifications. Coverage shows observed / configured constituents. Strength in percentage points = equal-weight basket return minus the current market's equal-weight return. Select a basket to inspect its constituents.

## 公式与提醒 · Expressions and alerts

1. 展开自定义指标，输入 `(price-low)/(high-low)*100` 查看价格在 24h 波幅中的位置；或用 `abs(basis)` 观察同所期现差。支持四则运算、括号、`abs`、`min`、`max`，百分比字段输入 `3` 表示 3%。缺值或除零显示 `—`。
2. 添加最多五个筛选条件，选择全部满足或任一满足。使用下拉框为**尚未达标**的市场布置提醒，或点行内铃铛。无筛选时铃铛默认设置 `24h change >= 3%`。每个市场一个组合，上限 50 个，替换前确认。提醒保留设置时的公式，不跟随后续编辑。
3. 仅当前看盘工作区可见且在线时轮询，每轮完成约 60 秒后再采样。首次有效观察建立基准；从未满足变为满足时提示，最近保留 20 次。隐藏、切页、断网、数据缺口后重新建立基准，不补报采样之间或关闭页面期间的穿越。无服务器后台推送。

Use up to five **all / any** conditions. Choose the market from the unfiltered selector to arm before thresholds are reached. A row's bell uses the current filters or defaults to a 3% 24h gain. One rule per market, up to 50 rules. Each rule keeps its own formula. Monitoring runs only on the visible, online chart page, roughly every minute. Alerts require a false-to-true transition; no replay after a gap. The latest 20 triggers are retained.
