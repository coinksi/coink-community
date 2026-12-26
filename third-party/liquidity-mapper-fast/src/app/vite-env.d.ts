/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_CHART_KLINES_URL?: string;
  readonly VITE_CHART_ACCESS_URL?: string;
  readonly VITE_HISTORY_BASE?: string;
  readonly VITE_LIQ_LEVELS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
