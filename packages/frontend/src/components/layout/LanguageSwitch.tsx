import { Tooltip } from 'antd';
import { lang, setLang } from '@/lib/i18n';

const OTHER = lang === 'de' ? ({ code: 'en', name: 'English' } as const) : ({ code: 'de', name: 'Deutsch' } as const);

export const LanguageSwitch = () => (
  <Tooltip title={OTHER.name}>
    <button type="button" className="k-icon-btn" lang={OTHER.code} aria-label={OTHER.name} onClick={() => setLang(OTHER.code)}>
      {OTHER.code.toUpperCase()}
    </button>
  </Tooltip>
);
