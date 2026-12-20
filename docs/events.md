# 事件日历 / Market events

在看盘工具中按宏观、解锁或 ETF 筛选，搜索事件名、来源域名或交易对。日期筛选依据来源日期，不随时区切换。今日及未来日程以 UTC 换日，只列未记录实际公布时刻的宏观、解锁日程。

Use the chart tools to filter macro events, token unlocks or ETF flows. Search by title, source domain or USDT pair. Dates are the source's calendar dates, unaffected by display time zone. Upcoming uses the UTC day and excludes ETF flows and released events.

## 公开摘录 / Public extracts

内置数据离线可用，不会自动更新。请打开原始来源核对变更。These offline extracts do not refresh automatically. Check source updates before relying on a schedule.

- [Federal Reserve](https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm) — 2026-09、10、12 月 FOMC 声明实际发布时间及 2027 年暂定会议结束日。Actual release times for the Sep, Oct and Dec 2026 statements; tentative 2027 meeting end dates.
- [Starknet](https://docs.starknet.io/learn/protocol/strk) — 2025-04 至 2027-03 月度解锁上限，不表示实际流通或卖出。Monthly STRK ceilings, Apr 2025–Mar 2027, not observed circulation or sales.
- Farside [BTC](https://farside.co.uk/bitcoin-etf-flow-all-data/) / [ETH](https://farside.co.uk/ethereum-etf-flow-all-data/) — 2026-12-14 至 18 日美国现货 ETF 净流量，按交易日汇总。US spot ETF net flows by trading day, Dec 14–18, 2026.

“定位公布时刻”使用实际公布时间，可切换 UTC 和本地显示。没有公布时间时，仅提供按来源日期 UTC 00:00 打开图表的入口，不表示当天零时已知结果。图表可查范围取决于对应市场的历史数据。

Locate release uses the reported instant, displayed in UTC or local time. View day uses 00:00 UTC as a navigation anchor only. It does not imply the result was known then. Chart history depends on the selected market.

## 更新 / Updates

展开“更新数据”，选择文件或粘贴 CSV / JSON 数组。预览覆盖数量，再确认导入。以下为同一条公开声明的两种格式。

Open Update, choose a file or paste a CSV or JSON array, preview replacements and confirm. The same public statement in both formats:

```csv
kind,date,symbol,title,source,publishedAt
macro,2026-12-09,BTCUSDT,FOMC · Statement,https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm,2026-12-09T14:00:00-05:00
```

```json
[{"kind":"macro","date":"2026-12-09","symbol":"BTCUSDT","title":"FOMC · Statement","source":"https://www.federalreserve.gov/newsevents/pressreleases/monetary20261209a.htm","publishedAt":"2026-12-09T19:00:00Z"}]
```

- 必填 / Required: `kind` (`macro`, `unlock`, `etf`), `date` (YYYY-MM-DD), `symbol` (USDT pair), `title`, `source` (HTTPS URL).
- 时间可选 / Optional timestamps: `publishedAt` 实际公布，不能在未来 / actual release, never future; `scheduledAt` 计划 / planned. ISO 8601 with `Z` or `±HH:MM`. Unknown fields should be omitted. 未知值请省略。
- 数值 / Numbers: `value`, `unit`, `forecast` (预期), `previous` (前值). `unlock` 必填正数和代币符号 / positive token quantity and ticker required; `ceiling=true` 表示上限 / upper bound. `etf` 必填带方向的美元净额、单位 USD / signed net flow in USD, **not millions**.
- Farside 模式选择对应币种，粘贴制表符分隔的完整数据行。首列日期如 `18 Dec 2026`，末列 Total 单位百万美元。括号表示流出，空白和横线跳过。In Farside mode select BTC or ETH, paste tab-separated complete rows, first column date, last column Total in USD millions. Parentheses mean outflow. Blank and dash totals are skipped.

本地导入合计至多 1,500 条、1 MiB。类别、交易对、日期、标题和完整来源网址均相同的记录以最后一条为准。删除导入可还原内置摘录。Local imports are limited to 1,500 records and 1 MiB combined. Last row wins for identical kind, symbol, date, title and full source URL. Removing a local override restores the built-in extract.
