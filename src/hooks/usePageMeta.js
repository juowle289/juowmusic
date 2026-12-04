import { useEffect } from 'react';

/** HTML -> plain text, collapsed and cut to a search-snippet length. */
export function toSnippet(html, max = 160) {
  const text = String(html ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/**
 * Sets the page's description, Open Graph / Twitter preview (title, text,
 * image) and canonical URL while a lyric/artist page is open, and puts the
 * site defaults back on leave. Link previews and search engines that run JS
 * then show the actual song/artist instead of the generic homepage text.
 */
export default function usePageMeta({ title, description, image }) {
  useEffect(() => {
    if (!title && !description && !image) return undefined;
    const undo = [];

    const upsert = (tag, attr, key, valueAttr, value) => {
      if (!value) return;
      let el = document.head.querySelector(`${tag}[${attr}="${key}"]`);
      const existed = Boolean(el);
      const previous = el?.getAttribute(valueAttr);
      if (!el) {
        el = document.createElement(tag);
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute(valueAttr, value);
      undo.push(() => (existed ? el.setAttribute(valueAttr, previous ?? '') : el.remove()));
    };

    upsert('meta', 'name', 'description', 'content', description);
    upsert('meta', 'property', 'og:title', 'content', title);
    upsert('meta', 'property', 'og:description', 'content', description);
    upsert('meta', 'property', 'og:image', 'content', image);
    upsert('meta', 'name', 'twitter:card', 'content', image ? 'summary_large_image' : 'summary');
    upsert('link', 'rel', 'canonical', 'href', `${window.location.origin}${window.location.pathname}`);

    return () => undo.forEach((fn) => fn());
  }, [title, description, image]);
}
