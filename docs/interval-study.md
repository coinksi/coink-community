# 选区研究与多市场录制 / Chart research and local recording

从看盘工具栏打开「选区研究」。选择最近 3、12、24 根，或点「在主图拖选」，按下并拖过主图。操作只读取当前市场的已收盘 K 线；存在缺口时不计算现货永续对照。Binance、Bybit 和 OKX 的标准 USDT 周期可主动读取同所另一市场，同期收盘基差为 `(永续收盘价 / 现货收盘价 − 1) × 100%`。

- 新闻列表 → 复盘：以报道发布时间对照当前图表，不自动替换市场；不把跨越事件时点的整根 K 线归到事后。
- 选择模板、写下假设和可观测的失效条件，保存后可在当前浏览器补充证据与结论。假设跟随浏览器资料导出。填入 AI 草稿不会自动发送，发送后按实际模型调用计费。
- 展开「相似行情 · 区间研究与多市场录制」。选 3–128 根连续 K 线，对照同市场同周期、完全早于选区且下一根已收盘的历史样本。按开收对数变动序列的均方根差排序，仅展示最多五段互不重叠的对照。后一根涨跌是历史观察，不是胜率或预测。
- 选择币种、场所、市场和周期并开始录制。每个标签页最多同时录制三个市场。开始时及此后约每分钟读取最近 120 根 K 线，保留最多 2,048 根已收盘 K 线；另存最近 1,440 次分钟采样中的可用买卖五档与主动成交汇总。采样不是连续逐笔账本，未取得样本不等于零。交易所维护、浏览器休眠或网络不稳定会产生缺口。
- 录制只在工作区打开期间运行。关闭、离开或刷新后需手动恢复，关闭研究面板不停止录制。请在离开前导出需要的 JSON。运行记录存在当前浏览器、当前账户的 IndexedDB 中，不包含在常规浏览器资料备份里，与独立 BTC 服务器录制器互不替代。
- 从「研究区间」输入 UTC 起止时间，右端点不包含。早期区间超出当前主图已载入范围时以本地统计为准。导出包含市场、周期、K 线和可用采样。先暂停，确认后才能删除当前市场的本地记录。

## English

Open **Study** on the chart. Drag on the chart or choose recent closed bars. Use **Review** in News to compare full bars around publication on the current chart. Hypotheses and reviews are browser-scoped; preparing a draft never sends a model request.

In **Similar windows**, choose 3–128 consecutive bars. Candidate windows end before the selection, including their following bar. The smallest RMS difference of open-to-close log returns ranks first; this is historical comparison only. Under **Foreground recording**, pick up to three USDT markets per tab. Each keeps up to 2,048 closed bars and 1,440 minute samples of available top-five depth and recent taker totals. This is not a complete order stream. Pause or resume manually. Reloading or leaving the workspace stops the collectors. Inspect a UTC start-inclusive, end-exclusive range. Export recordings separately: this browser’s IndexedDB recordings are not in the normal browser backup or BTC server archive.
