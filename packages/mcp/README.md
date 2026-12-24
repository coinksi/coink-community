# CoinK 本机只读连接器

在社区仓库根目录使用 Node.js 24.14 或更高版本。连接器需要本机 Chrome，可用 `COINK_BROWSER_PATH` 指定浏览器可执行文件。

```sh
npm ci
npm ci --prefix packages/mcp/cli
node packages/mcp/build.mjs
```

**本机 MCP** 使用命令 `node`，参数为 `packages/mcp/cli/dist/cli.cjs` 的绝对路径。浏览器打开授权页后，确认当前请求来自你启动的 Agent，点击允许。页面中的撤销按钮会终止授权。若浏览器未自动打开，可用连接器标准错误输出中的本机地址和八位设备码手动确认。

**本机 HTTP** 运行 `node packages/mcp/cli/dist/cli.cjs --http`。输入终端显示的八位设备码，选择生成接口令牌或仅授权当前页面 WebMCP。接口请求带上返回的 Authorization 请求头。MCP 地址为 `http://127.0.0.1:3198/api/v1/mcp`，REST 目录为 `/api/v1/catalog`。

**自有云主机** 在云主机运行相同的 HTTP 命令并追加 `--headless`。在个人电脑执行 `ssh -N -L 3198:127.0.0.1:3198 user@host`，打开 `http://127.0.0.1:3198/runtime` 完成授权。令牌交给该主机上的 Agent。设备码五分钟有效，授权最长八小时，重启可重新授权。

连接器通过独立浏览器读取公开行情、合约与结构证据。社区终端自带的回环接口另支持使用自己配置的模型进行分析。

**多设备** 在 HTTP 连接器的终端输入 `pair`，使用新的一次性设备码单独批准下一个 Agent。新码替换尚未使用的设备码。输入 `list` 查看设备编号和到期时间，按授权顺序编号。输入 `revoke 2` 撤销第 2 个设备并关闭其独立浏览器。每个设备也能用自己的令牌请求 `POST /runtime/revoke`。重启后所有设备重新授权。
