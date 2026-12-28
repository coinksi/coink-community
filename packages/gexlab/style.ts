export const css = /* css */ `
.gx {
  --line: var(--border);
  --up: var(--buy);
  --down: var(--sell);
  --zero: var(--warn);
  --blue: #7dacf9;
  --muted: var(--text-secondary);
  font:
    13px/1.55 Inter,
    "Segoe UI",
    "Microsoft YaHei",
    sans-serif;
  font-variant-numeric: tabular-nums;
  color: var(--text-primary);
  background: var(--bg-base);
  padding: 0 1.55% 28px;
  min-height: 95dvh;
  max-width: 2000px;
  margin: auto;
  container-type: inline-size;
}
.gx[data-theme="dark"] {
  --bg-base: #050407;
  --bg-panel: #0f0c16;
  --bg-panel-alt: #1a1623;
  --bg-hover: #251e30;
  --line: #2b2536;
  --up: #96d900;
  --down: #ae61fa;
  --zero: #f1b977;
  --blue: var(--up);
  --text-secondary: #ada6bb;
  background: var(--bg-base);
}
.gx[data-theme^="light"] {
  --blue: #2966bb;
}
.gx * {
  box-sizing: border-box;
  scrollbar-width: thin;
  scrollbar-color: var(--line) transparent;
}
.gx :is(h1, h2, h3, p) {
  margin: 0;
}
.gx h1,
.gx h3,
.gx label,
.gx-summary,
.gx span:has(i) {
  display: flex;
  align-items: center;
  gap: 8px;
}
.gx h1 {
  font-size: 22px;
  letter-spacing: -0.7px;
  white-space: nowrap;
  margin-right: 14px;
}
.gx h3 {
  font-size: 14px;
  font-weight: 600;
}
.gx h2 {
  font-size: 18px;
}
.gx small {
  font-size: 12px;
  color: var(--muted);
  font-weight: 400;
}
.gx p {
  margin: 10px 0;
  color: var(--muted);
}
.gx svg.lucide {
  height: 15px;
  width: 15px;
  flex-shrink: 0;
}
.gx h3 svg {
  color: var(--muted);
}
.gx-logo {
  display: grid;
  place-items: center;
  background: var(--up);
  color: var(--bg-base);
  border-radius: 7px;
  width: 29px;
  height: 29px;
}
.gx-logo svg.lucide {
  width: 22px;
  height: 22px;
  stroke-width: 3;
}
.gx :is(button, select, input:where(:not([type="checkbox"], [type="range"], [hidden]))) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: 1px solid var(--line);
  background: var(--bg-panel);
  color: var(--text-primary);
  font: inherit;
  line-height: 1.4;
  min-height: 32px;
  padding: 5px 10px;
  border-radius: 6px;
  cursor: pointer;
  max-width: 100%;
  white-space: nowrap;
}
.gx :is(button, select):hover {
  background: var(--bg-hover);
  border-color: var(--muted);
}
.gx button:disabled {
  opacity: 0.6;
  cursor: default;
}
.gx input {
  accent-color: var(--blue);
}
.gx input[type="number"] {
  width: 116px;
}
.gx :is(select, button, summary) {
  font-size: 12px;
}
.gx summary {
  cursor: pointer;
  color: var(--muted);
  padding: 6px 0;
}
.gx button[aria-pressed="true"] {
  color: var(--blue);
  background: color-mix(in srgb, var(--blue) 12%, var(--bg-panel));
  border-color: transparent;
}
.gx-tools,
.gx-wrap,
.gx-between,
.gx-foot,
.gx-legend,
.gx nav,
.gx-group {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
}
.gx-group {
  gap: 0;
  flex-wrap: nowrap;
  border: 1px solid var(--line);
  border-radius: 6px;
  overflow: hidden;
}
.gx .gx-group button {
  border: none;
  min-height: 30px;
  border-radius: 0;
  color: var(--muted);
}
.gx .gx-group button[aria-pressed="true"] {
  color: var(--blue);
}
.gx-between {
  justify-content: space-between;
}
.gx-fill {
  flex: 1;
}
.gx-tools {
  padding: 9px 0;
  border-bottom: 1px solid var(--line);
}
.gx .gx-source {
  border: none;
  background: transparent;
  color: var(--muted);
}
.gx-source i,
.gx-level i,
.gx-legend i {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 2px;
  background: var(--up);
}
.gx-source i {
  border-radius: 50%;
  width: 6px;
  height: 6px;
}
.gx [hidden] {
  display: none;
}
.gx .gx-warn {
  color: var(--zero);
  font-size: 12px;
}
.gx-filter {
  padding: 12px 0;
  gap: 12px;
  color: var(--muted);
}
.gx-panel {
  border: 1px solid var(--line);
  background: var(--bg-panel);
  border-radius: 6px;
  min-width: 0;
}
.gx-spark {
  width: 74px;
  height: 26px;
}
.gx nav {
  gap: 17px;
  padding-inline: 16px;
  overflow: auto;
  flex-wrap: nowrap;
  margin: 0;
  border-bottom: 1px solid var(--line);
}
.gx nav button,
.gx nav button[aria-pressed="true"] {
  color: var(--muted);
  font-size: 13px;
  font-weight: 500;
  gap: 7px;
  background: transparent;
  border: 0;
  border-bottom: 2px solid transparent;
  padding: 10px 4px 12px;
  border-radius: 0;
}
.gx nav button[aria-pressed="true"] {
  color: var(--accent);
  border-bottom-color: var(--blue);
  color: var(--blue);
}
.gx-layout,
.gx-tables {
  display: grid;
  align-items: start;
  gap: 14px;
  grid-template-columns: minmax(0, 1fr) clamp(316px, 25%, 410px);
}
.gx-main {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.gx-charthead,
.gx-tables h3,
.gx-pad {
  padding: 16px 18px;
}
.gx-charthead {
  padding-bottom: 10px;
}
.gx-legend {
  padding: 4px 18px 10px;
  font-size: 12px;
  color: var(--muted);
  gap: 16px;
}
.gx-legend small {
  margin-left: auto;
}
.gx-plot {
  position: relative;
  cursor: crosshair;
  min-width: 0;
}
.gx-plot text {
  fill: var(--muted);
  font:
    11px "IBM Plex Mono",
    Consolas,
    monospace;
}
.gx-tip {
  position: absolute;
  pointer-events: none;
  z-index: 3;
  background: var(--bg-panel-alt);
  border: 1px solid var(--line);
  padding: 10px 14px;
  border-radius: 6px;
  font-size: 12px;
  min-width: 140px;
  box-shadow: 0 5px 20px #0003;
}
.gx-empty {
  position: absolute;
  inset: 40% 0;
  text-align: center;
}
.gx-foot {
  margin-top: auto;
  padding: 12px 16px;
  border-top: 1px solid var(--line);
  color: var(--muted);
  justify-content: space-between;
  font-size: 12px;
}
.gx .gx-foot button {
  border: 0;
  padding: 0;
  color: var(--muted);
  min-height: 20px;
}
.gx-foot.gx-panel,
.gx-tables {
  margin-top: 14px;
}
.gx-side {
  padding: 18px 20px;
}
.gx-side h3 {
  margin-bottom: 12px;
}
.gx-area {
  font-weight: 600;
  border-left: 1px solid var(--line);
  padding-left: 18px;
}
.gx-tickers,
.gx-expiries {
  display: flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  overflow: auto;
  flex-shrink: 0;
}
.gx-tickers form {
  display: flex;
  align-items: center;
  position: relative;
}
.gx-tickers form svg {
  position: absolute;
  left: 8px;
  pointer-events: none;
  color: var(--muted);
}
.gx .gx-tickers input[type="search"] {
  padding-left: 28px;
  width: 152px;
}
.gx .gx-tickers button[aria-pressed="true"] {
  background: var(--up);
  color: var(--bg-base);
  font-weight: 700;
}
.gx .gx-expiries button[aria-pressed="true"] {
  color: var(--up);
  border-color: var(--up);
  background: color-mix(in srgb, var(--up) 8%, transparent);
}
.gx-divider {
  height: 24px;
  width: 1px;
  background: var(--line);
}
.gx .gx-filter {
  gap: 9px;
  padding-block: 14px 10px;
}
.gx .gx-filter :is(button, select) {
  font:
    600 12px Consolas,
    monospace;
  padding: 5px 9px;
}
.gx-demo {
  color: var(--zero);
  display: inline-block;
  border: 1px solid var(--line);
  padding: 2px 8px;
  font:
    12px Consolas,
    monospace;
  border-radius: 4px;
}
.gx-lead {
  display: flex;
  align-items: center;
  gap: 18px;
  justify-content: space-between;
  margin: 9px 0 14px;
}
.gx-lead h2 {
  font-size: clamp(17px, 1.58cqw, 27px);
  line-height: 1.45;
  letter-spacing: -0.025em;
  font-weight: 600;
}
.gx-lead b {
  color: var(--up);
  font-family: Consolas, monospace;
}
.gx-lead small {
  text-align: right;
  flex-shrink: 0;
}
.gx-levels {
  margin: 12px 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  border: 1px solid var(--line);
  border-radius: 4px;
  overflow: hidden;
  gap: 1px;
  background: var(--line);
}
.gx-levels > div,
.gx .gx-levels .gx-level {
  display: flex;
  flex-direction: column;
  gap: 4px;
  align-items: flex-start;
  justify-content: flex-start;
  background: var(--bg-panel);
  padding: 13px 10px;
  border: none;
  border-radius: 0;
  font:
    12px/1.35 Consolas,
    monospace;
  white-space: normal;
  text-align: left;
}
.gx .gx-levels .gx-level:hover {
  background: var(--bg-hover);
}
.gx-levels b {
  font-size: clamp(19px, 1.6cqw, 27px);
  line-height: 1.35;
}
.gx-levels small {
  font-size: 11px;
}
.gx-levels small:first-child {
  font-size: 12px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.gx-level i {
  width: 9px;
  height: 3px;
  vertical-align: middle;
}
.gx-size {
  padding: 12px;
  border: 1px solid var(--line);
  border-radius: 4px;
}
.gx-size strong {
  font:
    600 18px Consolas,
    monospace;
  color: var(--up);
}
.gx-gauge {
  height: 5px;
  background: linear-gradient(90deg, var(--line), var(--muted));
  margin: 13px 5px 6px;
  position: relative;
}
.gx-gauge i {
  display: block;
  position: absolute;
  top: -4px;
  width: 3px;
  height: 13px;
  background: var(--text-primary);
}
.gx .gx-live .gx-tag {
  fill: var(--bg-base);
  font-weight: 700;
  font-size: 11px;
}
.gx-live svg {
  display: block;
}
.gx-live {
  padding-top: 8px;
}
.gx-live text {
  letter-spacing: 0.03em;
}
.gx-explain {
  color: var(--muted);
  line-height: 1.8;
  padding: 16px 0;
}
.gx-rule {
  border-top: 1px solid var(--line);
  margin: 0 -20px 17px;
}
.gx-side .gx-between h3 {
  margin: 0;
}
.gx .gx-side select {
  font-size: 12px;
  padding: 3px;
  min-height: 27px;
}
.gx-em {
  margin: 15px 0;
}
.gx-em b {
  font-size: 16px;
}
.gx-band {
  position: relative;
  height: 5px;
  background: linear-gradient(90deg, var(--down), var(--line) 50%, var(--up));
  border-radius: 3px;
  margin-bottom: 9px;
}
.gx-band:after,
.gx-band i {
  content: "";
  background: var(--text-primary);
  position: absolute;
  left: 50%;
  top: -4px;
  width: 2px;
  height: 13px;
}
.gx .gx-link {
  margin: 19px 0 6px;
  display: flex;
  width: 100%;
  justify-content: space-between;
  min-height: 45px;
  color: var(--blue);
}
.gx-tables {
  grid-template-columns: 1fr 1fr;
}
.gx-tables .gx-between {
  padding-right: 15px;
}
.gx-scroll {
  overflow: auto;
  max-height: 320px;
}
.gx table {
  border-collapse: separate;
  border-spacing: 0;
  min-width: 100%;
  font-size: 12px;
  white-space: nowrap;
}
.gx :is(td, th) {
  padding: 9px 11px;
  text-align: right;
  border-top: 1px solid var(--line);
}
.gx th {
  color: var(--muted);
  font-weight: 500;
  background: var(--bg-panel);
  position: sticky;
  top: 0;
  z-index: 1;
}
.gx :is(td, th):first-child {
  text-align: left;
}
.gx td button {
  min-height: 18px;
  padding: 0;
  border: none;
  color: var(--blue);
}
.gx tr:hover {
  background: var(--bg-hover);
}
.gx-meter {
  display: block;
  background: color-mix(in srgb, var(--blue) 22%, transparent) no-repeat;
}
.gx-board {
  max-height: 430px;
}
.gx-board td {
  padding: 1px;
}
.gx-board th:first-child {
  position: sticky;
  left: 0;
  top: auto;
}
.gx-board thead th:first-child {
  top: 0;
  z-index: 2;
}
.gx-board button {
  width: 100%;
  min-height: 30px;
  color: var(--text-primary);
  border-radius: 2px;
}
.gx-board button:hover {
  outline: 1px solid var(--text-primary);
}
.gx-readout,
.gx-scenario,
.gx-research {
  padding: 10px 18px;
  color: var(--muted);
  font-size: 12px;
}
.gx-readout {
  min-height: 42px;
}
.gx-sliders {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
  gap: 20px;
  margin-bottom: 10px;
}
.gx-sliders label {
  flex-wrap: wrap;
}
.gx-sliders b {
  margin-left: auto;
  color: var(--text-primary);
}
.gx-sliders input {
  width: 100%;
  margin: 0;
}
.gx-scenario small {
  display: block;
  margin: 8px 0;
}
.gx-blank {
  padding: 10% 5%;
  text-align: center;
}
.gx-back {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: #0007;
  display: flex;
  justify-content: flex-end;
}
.gx-drawer {
  width: min(480px, 100%);
  overflow: auto;
  padding: 24px;
  border-radius: 0;
}
.gx-method h3 {
  margin-top: 24px;
}
.gx-alerts label {
  margin: 14px 0;
}
.gx-spin {
  animation: gx-rotate 1.3s linear infinite;
}
@keyframes gx-rotate {
  to {
    transform: rotate(360deg);
  }
}
@container (max-width:1310px) {
  .gx .gx-filter .gx-replay {
    width: 108px;
  }
  .gx-filter .gx-fill {
    display: none;
  }
  .gx .gx-filter {
    gap: 6px;
  }
  .gx .gx-filter :is(button, select) {
    padding-inline: 7px;
  }
}
@container (max-width:1050px) {
  .gx nav {
    gap: 12px;
  }
  .gx-tables {
    grid-template-columns: 1fr;
  }
  .gx .gx-charthead {
    gap: 8px;
  }
  .gx-layout {
    grid-template-columns: minmax(0, 1fr) 304px;
  }
  .gx-side {
    padding: 16px;
  }
  .gx-rule {
    margin-inline: -16px;
  }
}
@container (max-width:850px) {
  .gx-layout {
    grid-template-columns: 1fr;
  }

  .gx nav button {
    font-size: 13px;
  }
  .gx-source {
    order: 3;
  }
  .gx-tools .gx-fill {
    display: none;
  }
  .gx .gx-foot {
    gap: 8px;
  }
  .gx-side {
    padding: 16px 18px;
  }
}
@container (max-width:620px) {
  .gx-divider,
  .gx-lead small,
  .gx-area {
    display: none;
  }
  .gx .gx-tickers input[type="search"] {
    width: 128px;
  }
  .gx .gx-filter :is(button, select) {
    padding-inline: 7px;
  }
  .gx .gx-live .gx-tag {
    font-size: 9px;
  }
  .gx-filter .gx-expiries,
  .gx-filter .gx-tickers {
    width: 100%;
  }
  .gx-plot text {
    letter-spacing: 0;
  }
  .gx .gx-charthead {
    gap: 6px;
  }

  .gx h1 {
    font-size: 18px;
    margin-right: 0;
  }
  .gx nav {
    gap: 13px;
    margin: 6px 0;
  }
  .gx .gx-charthead h3 {
    width: 100%;
  }
  .gx .gx-group button {
    padding-inline: 7px;
  }
  .gx-tools,
  .gx-filter {
    gap: 7px;
    padding-block: 10px;
  }
  .gx .gx-source {
    padding: 0;
    min-height: 20px;
  }
  .gx .gx-wrap {
    gap: 6px;
  }
  .gx .gx-pad,
  .gx-charthead {
    padding: 12px;
  }
  .gx .gx-filter .gx-fill {
    display: none;
  }
  .gx-foot {
    font-size: 11px;
  }
  .gx .gx-legend {
    gap: 9px;
    padding-inline: 10px;
  }
  .gx .gx-foot.gx-panel {
    display: grid;
    grid-template-columns: 1fr 1fr;
  }
  .gx .gx-plot text {
    font-size: 10px;
  }
  .gx .gx-tables h3 {
    padding: 12px;
  }
  .gx button,
  .gx select {
    touch-action: manipulation;
  }
}
`;
