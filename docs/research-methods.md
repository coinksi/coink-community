# 研究方法与补充样本

`GET /api/v1/catalog` 的 `methods` 给出规范名称，`methodRequirements` 说明额外要求。优先用不调用模型的 `GET /api/v1/evidence`：把 `studyInput` 作为 JSON 字符串交给 `URLSearchParams` 编码。MCP `coink_evidence`、`coink_analysis` 以及 `POST /api/v1/analysis` 使用 JSON 对象。数据较大时优先使用 MCP 证据工具，避免超出浏览器和代理 URL 限制。模型分析可能产生费用。

```js
const query = new URLSearchParams({ symbol: 'BTCUSDT', interval: '1h', limit: '120', method: '一目均衡表' });
const response = await fetch(`/api/v1/evidence?${query}`);
const body = await response.json();
if (response.ok) console.log(body.data.analysis.methodStudy);
```

返回 `window`（UTC 秒）、`values`（`Ms` 标记毫秒）、`evidence`、`limitations` 和可绘制的 `levels`。`partial` 表示仅部分样本足够，不能把空值解释成零。`unavailable` 表示证据不足；模型分析接口会在调用模型前拒绝该请求。拍卖与市场轮廓使用连续已收盘样本的两个相邻 24 期窗口；成交量分布只使用可核对的逐价成交；锚定 VWAP 可传 `anchorTime` 指定 K 线开盘秒。基差是永续标记减现货成交；不是可成交套利收益。持仓量单位见 `unit`，不反推账户杠杆。波动率按每期计算，未年化。一目云层向后取 26 期，唐奇安通道排除观察期本身。

补充数据由调用方提供，不把来源标签当作已经核验的市场事实。只传已允许用于本次研究的数据，不附带凭据。

- 相对强弱与板块轮动：`benchmark: {symbol, quote, interval, source, closes}`；可追加 `peers` 数组（相同结构）。`closes` 为 `[K线开盘秒, 收盘价]` 的升序数组，末尾 21 条逐根匹配主行情已收盘样本。排名按最近两个 10 期窗口收益，基准不入排名。没有同组样本仅比较相对收益。
- 期权波动率与偏度：`options: {base, source, observedAtMs, expiryMs, points}`；每条 `points` 含 `type: call | put`、`strike`、有符号 `delta`、小数 `iv`。同一到期日、快照不得过期或晚于研究时间；近 25Δ 看涨减看跌，以波动率百分点表示。
- 链上成本与资金行为：`chain: {asset, quote, source, rows}`；每条 `rows` 含 `timeMs, realizedPrice, inflow, outflow`。同一地址集合与口径，基础币流量，至少两条等间隔记录，不把 USD 当作 USDT。来源数据落后超过两个周期时拒绝计算。
