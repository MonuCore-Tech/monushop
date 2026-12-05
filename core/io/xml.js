'use strict';
// Tiny XML parser, good enough for SVG files: elements, attributes, text, CDATA, comments,
// processing instructions / doctype (skipped) and the usual entities.

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Replace XML entities (&amp; &#65; &#x41; ...) with their characters. */
function decodeEntities(s) {
  if (s.indexOf('&') < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e) => {
    if (e[0] === '#') {
      const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return NAMED[e] !== undefined ? NAMED[e] : m;
  });
}

/**
 * Parse an XML string.
 * @returns {{name:string, attrs:Object, children:Array, text:string}} the root element.
 * Each element's `text` is all its direct text/CDATA joined together.
 */
function parseXml(str) {
  const doc = { name: '#document', attrs: {}, children: [], text: '' };
  const stack = [doc];
  let i = 0;
  const n = str.length;
  const top = () => stack[stack.length - 1];
  while (i < n) {
    const lt = str.indexOf('<', i);
    if (lt < 0) { top().text += decodeEntities(str.slice(i)); break; }
    if (lt > i) top().text += decodeEntities(str.slice(i, lt));
    if (str.startsWith('<!--', lt)) {
      const e = str.indexOf('-->', lt + 4);
      i = e < 0 ? n : e + 3;
    } else if (str.startsWith('<![CDATA[', lt)) {
      const e = str.indexOf(']]>', lt + 9);
      top().text += str.slice(lt + 9, e < 0 ? n : e);
      i = e < 0 ? n : e + 3;
    } else if (str.startsWith('<?', lt)) {
      const e = str.indexOf('?>', lt + 2);
      i = e < 0 ? n : e + 2;
    } else if (str.startsWith('<!', lt)) {
      // DOCTYPE, possibly with an internal [subset]
      let j = lt + 2, depth = 0;
      while (j < n) {
        const c = str[j];
        if (c === '[') depth++;
        else if (c === ']') depth--;
        else if (c === '>' && depth <= 0) break;
        j++;
      }
      i = j + 1;
    } else if (str[lt + 1] === '/') {
      const e = str.indexOf('>', lt);
      const name = str.slice(lt + 2, e < 0 ? n : e).trim();
      // pop to the matching element (tolerates small nesting errors)
      for (let k = stack.length - 1; k > 0; k--) {
        if (stack[k].name === name) { stack.length = k; break; }
      }
      i = e < 0 ? n : e + 1;
    } else {
      // start tag
      let j = lt + 1;
      while (j < n && !/[\s/>]/.test(str[j])) j++;
      const el = { name: str.slice(lt + 1, j), attrs: {}, children: [], text: '' };
      let selfClose = false;
      while (j < n) {
        while (j < n && /\s/.test(str[j])) j++;
        if (str[j] === '>') { j++; break; }
        if (str[j] === '/' && str[j + 1] === '>') { selfClose = true; j += 2; break; }
        let k = j;
        while (k < n && !/[\s=/>]/.test(str[k])) k++;
        const an = str.slice(j, k);
        j = k;
        while (j < n && /\s/.test(str[j])) j++;
        let val = '';
        if (str[j] === '=') {
          j++;
          while (j < n && /\s/.test(str[j])) j++;
          const q = str[j];
          if (q === '"' || q === "'") {
            const e = str.indexOf(q, j + 1);
            val = str.slice(j + 1, e < 0 ? n : e);
            j = e < 0 ? n : e + 1;
          } else {
            let e = j;
            while (e < n && !/[\s>]/.test(str[e])) e++;
            val = str.slice(j, e);
            j = e;
          }
        }
        if (an) el.attrs[an] = decodeEntities(val);
        else j++; // guard against stray characters
      }
      top().children.push(el);
      if (!selfClose) stack.push(el);
      i = j;
    }
  }
  return doc.children[0] || doc;
}

module.exports = { parseXml, decodeEntities };
