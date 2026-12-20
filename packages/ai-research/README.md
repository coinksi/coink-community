# AI 分析 · Research workspace

从仓库根目录启动（Node.js 24.14+）。首次启动会构建图表。打开 [本地 AI 分析](http://127.0.0.1:5173/ai)，界面开发无需调用模型。

```sh
npm ci
npm run dev
```

| 负责内容 | 从这里开始 |
| --- | --- |
| 研究工作台、图表 | [ResearchDesk.tsx](ResearchDesk.tsx) · [ResearchChart.tsx](ResearchChart.tsx) |
| 流式回复、引用和滚动 | [Streaming.tsx](Streaming.tsx) · [AgentAnswer.tsx](AgentAnswer.tsx) · [useChatScroll.ts](useChatScroll.ts) |
| 中断与历史会话 | [useAnalysisRecovery.ts](useAnalysisRecovery.ts) · [AnalysisRecovery.tsx](AnalysisRecovery.tsx) |
| 研究引擎与工具调用 | [agent.ts](agent.ts) · [agent-client.ts](agent-client.ts) · [agent-bridge.ts](agent-bridge.ts) · [agent-compute.ts](agent-compute.ts) |
| 跨模块依赖 | [研究路由](../../server/research-routes.ts) · [工作区](../../src/components/Workspace.tsx) · [界面样式](../../src/ui/terminal/research.css) |

先在 [任务板](https://github.com/users/coinksi/projects/1) 核对任务与负责人。按 [开发手册](../../DEVELOPMENT.md) 认领要编辑的具体文件。公共入口改动需协调其他模块负责人。新任务使用自己的短分支。

提交 PR 前运行 `node --import tsx scripts/verify.mjs` 和 `npm run build`。涉及界面时检查独立页和看盘浮窗；涉及会话时用脱敏数据核对切换、停止、继续提问和引用归属。附实际验证范围，勿附个人对话、凭证或付款数据。
