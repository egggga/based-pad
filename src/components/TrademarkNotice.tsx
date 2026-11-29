import { labels } from '../lib/i18n';
import type { Lang } from '../lib/i18n';

interface TrademarkNoticeProps {
  lang?: Lang;
  compact?: boolean;
}

export default function TrademarkNotice({ lang = 'ru', compact = false }: TrademarkNoticeProps) {
  return (
    <p className={`trademark-notice ${compact ? 'trademark-compact' : ''}`}>
      {labels[lang].trademark}
    </p>
  );
}
