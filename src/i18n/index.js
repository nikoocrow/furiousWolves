import { useSyncExternalStore } from 'react';
import es from './es.json';
import en from './en.json';

// i18n mínimo, sin librerías. El DOM lo pinta React (useLang); setLang además
// actualiza <html lang>, <title> y la meta description.
const DICTS = { es, en };
const STORAGE_KEY = 'fw-lang';
export const LANGS = ['es', 'en'];

const readStored = () => {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return LANGS.includes(v) ? v : null;
  } catch {
    return null;
  }
};
const detect = () => readStored() || (/^es/i.test(navigator.language || '') ? 'es' : 'en');

let lang = detect();
const listeners = new Set();

const lookup = (dict, key) => key.split('.').reduce((o, k) => (o == null ? o : o[k]), dict);

/** Devuelve el texto (o arreglo) de la clave; cae a español y luego a la clave. */
export function t(key) {
  return lookup(DICTS[lang], key) ?? lookup(DICTS.es, key) ?? key;
}

function applyDom() {
  document.documentElement.lang = lang;
  document.title = t('meta.title');
  let meta = document.querySelector('meta[name="description"]');
  if (!meta) {
    meta = document.createElement('meta');
    meta.name = 'description';
    document.head.appendChild(meta);
  }
  meta.content = t('meta.description');
  // Open Graph / Twitter siguen al idioma activo
  const set = (sel, value) => document.querySelector(sel)?.setAttribute('content', value);
  set('meta[property="og:title"]', t('meta.title'));
  set('meta[property="og:description"]', t('meta.description'));
  set('meta[property="og:locale"]', lang === 'es' ? 'es_CO' : 'en_US');
  set('meta[name="twitter:title"]', t('meta.title'));
  set('meta[name="twitter:description"]', t('meta.description'));
}

export function setLang(next) {
  if (!LANGS.includes(next) || next === lang) return;
  lang = next;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    /* almacenamiento no disponible */
  }
  applyDom();
  listeners.forEach((fn) => fn());
}

export const getLang = () => lang;

/** Hook: re-renderiza el componente cuando cambia el idioma. */
export function useLang() {
  const current = useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    () => lang,
  );
  return { lang: current, t, setLang };
}

applyDom();
