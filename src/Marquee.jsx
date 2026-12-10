import data from './data/marquee.json';
import { useLang } from './i18n/index.js';

export default function Marquee() {
  const { separator = '', speed = 30 } = data;
  const { t } = useLang();
  const items = t('marquee.items');
  // Dos copias idénticas para un bucle continuo sin saltos
  const group = (hidden) => (
    <ul className="marquee-group" aria-hidden={hidden || undefined}>
      {items.map((text, i) => (
        <li key={i}>
          <span>{text}</span>
          {separator && <span className="marquee-sep">{separator}</span>}
        </li>
      ))}
    </ul>
  );

  return (
    <div className="marquee" style={{ '--marquee-speed': `${speed}s` }}>
      <div className="marquee-track">
        {group(false)}
        {group(true)}
      </div>
    </div>
  );
}
