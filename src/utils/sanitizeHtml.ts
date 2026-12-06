/**
 * Client-side HTML sanitizer for rendering rich educational content
 * (question stimulus, question text, discussion, tables, formulas, and safe images)
 * without risking script execution.
 */

const ALLOWED_TAGS = new Set([
  'P', 'BR', 'B', 'STRONG', 'I', 'EM', 'U', 'S', 'SUB', 'SUP', 'SPAN', 'DIV',
  'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'CAPTION',
  'BLOCKQUOTE', 'PRE', 'CODE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HR', 'IMG', 'A'
]);

const ALLOWED_ATTRS: Record<string, Set<string>> = {
  IMG: new Set(['src', 'alt', 'title', 'width', 'height', 'class']),
  A: new Set(['href', 'title', 'target', 'rel', 'class']),
  TD: new Set(['colspan', 'rowspan', 'class']),
  TH: new Set(['colspan', 'rowspan', 'class']),
  TABLE: new Set(['class']),
  '*': new Set(['class'])
};

function isSafeUrl(url: string, allowDataImage: boolean): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/') || trimmed.startsWith('#') || trimmed.startsWith('./')) return true;
  const normalized = trimmed.replace(/[\u0000-\u001F\s]+/g, '').toLowerCase();
  if (normalized.startsWith('http://') || normalized.startsWith('https://')) return true;
  if (allowDataImage && /^data:image\/(png|jpeg|jpg|gif|webp);base64,/i.test(normalized)) return true;
  return false;
}

export function sanitizeHtml(dirty: string | null | undefined): string {
  if (!dirty) return '';
  if (typeof window === 'undefined' || typeof DOMParser === 'undefined') {
    return String(dirty).replace(/<script[\s\S]*?<\/script>/gi, '');
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(String(dirty), 'text/html');

  const cleanNode = (node: Node) => {
    const children = Array.from(node.childNodes);
    for (const child of children) {
      if (child.nodeType === Node.ELEMENT_NODE) {
        const el = child as Element;
        const tag = el.tagName.toUpperCase();

        if (!ALLOWED_TAGS.has(tag)) {
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED' || tag === 'SVG') {
            el.remove();
          } else {
            // Unwrap disallowed formatting tag but keep safe text content
            const textNode = doc.createTextNode(el.textContent || '');
            el.replaceWith(textNode);
          }
          continue;
        }

        const tagAllowed = ALLOWED_ATTRS[tag] || ALLOWED_ATTRS['*'];
        for (const attr of Array.from(el.attributes)) {
          const name = attr.name.toLowerCase();
          if (name.startsWith('on') || !tagAllowed.has(name)) {
            el.removeAttribute(attr.name);
            continue;
          }
          if (name === 'href' && !isSafeUrl(attr.value, false)) {
            el.removeAttribute(attr.name);
          } else if (name === 'src' && !isSafeUrl(attr.value, tag === 'IMG')) {
            el.removeAttribute(attr.name);
          }
        }

        if (tag === 'A' && el.getAttribute('target') === '_blank') {
          el.setAttribute('rel', 'noopener noreferrer');
        }

        cleanNode(el);
      } else if (child.nodeType === Node.COMMENT_NODE) {
        child.remove();
      }
    }
  };

  cleanNode(doc.body);
  return doc.body.innerHTML;
}
