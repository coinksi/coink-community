import React from 'react';
import { createRoot } from 'react-dom/client';
import Workspace from './index';
import { themes, type ModuleProps } from './contract';
import { THEMES } from '../../third-party/order-flow-screener/lib/theme';
import { Globe, Palette } from 'lucide-react';
function Preview() {
  const [language, lang] = React.useState<ModuleProps['language']>('zh');
  const [theme, set] = React.useState<ModuleProps['theme']>('dark');
  const [symbol, select] = React.useState('SPY');
  const zh = language === 'zh';
  return (
    <div
      style={{
        ...THEMES[theme],
        background: 'var(--bg-base)',
        color: 'var(--text-primary)',
        minHeight: '100dvh',
      }}
    >
      <style>
        {
          'body{margin:0}.gx-preview{position:absolute;z-index:4;right:2%;top:11px;display:flex;align-items:center;gap:5px;color:var(--text-secondary);font:12px system-ui}.gx-preview>*{font:inherit;background:transparent;color:inherit;border:none;cursor:pointer}.gx-preview option{background:var(--bg-panel)}.gx-tools{padding-right:155px!important}@media(max-width:780px){.gx-tools{padding-right:0!important}.gx-tools h1{width:100%}}'
        }
      </style>
      <div className="gx-preview">
        <Palette size={14} />
        <select aria-label="Theme" value={theme} onChange={(e) => set(themes[e.target.selectedIndex])}>
          {themes.map((v, i) => (
            <option key={v} value={v}>
              {zh ? ['深色', '浅色', '森林', '未来', '柔和深色', '柔和浅色'][i] : v}
            </option>
          ))}
        </select>
        <Globe size={14} />
        <button onClick={() => lang(zh ? 'en' : 'zh')}>{zh ? 'EN' : '中文'}</button>
      </div>
      <Workspace
        language={language}
        theme={theme}
        host={{ openMarket: select }}
        market={{ symbol, venue: 'demo', interval: '5m' }}
      />
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Preview />);
