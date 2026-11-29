// Minimal XML reader for workout files (.zwo). Handles elements, attributes, self-closing tags,
// text, comments, CDATA, processing instructions and standard entities. No namespaces/DTDs.
// Exists so parsing works without a DOM (unit tests in Node, workers).

export interface XmlElement {
  tagName: string;
  attrs: Record<string, string>;
  children: XmlElement[];
  text: string;
  getAttribute(name: string): string | null;
  readonly textContent: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === '#') {
      const code =
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e] ?? m;
  });
}

function makeElement(tagName: string, attrs: Record<string, string>): XmlElement {
  const el: XmlElement = {
    tagName,
    attrs,
    children: [],
    text: '',
    getAttribute(name: string) {
      if (name in attrs) return attrs[name] ?? null;
      const lower = name.toLowerCase();
      for (const k of Object.keys(attrs)) if (k.toLowerCase() === lower) return attrs[k] ?? null;
      return null;
    },
    get textContent(): string {
      return el.text + el.children.map((c) => c.textContent).join('');
    },
  };
  return el;
}

const ATTR = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;

/** Parse an XML string and return the root element. Throws on malformed structure. */
export function parseXml(xml: string): XmlElement {
  const src = xml.charCodeAt(0) === 0xfeff ? xml.slice(1) : xml; // strip BOM
  const stack: XmlElement[] = [];
  let root: XmlElement | undefined;
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    const textEnd = lt === -1 ? src.length : lt;
    if (textEnd > i && stack.length) {
      const top = stack[stack.length - 1] as XmlElement;
      top.text += decodeEntities(src.slice(i, textEnd));
    }
    if (lt === -1) break;
    if (src.startsWith('<!--', lt)) {
      const end = src.indexOf('-->', lt + 4);
      if (end === -1) throw new Error('Unterminated comment');
      i = end + 3;
    } else if (src.startsWith('<![CDATA[', lt)) {
      const end = src.indexOf(']]>', lt + 9);
      if (end === -1) throw new Error('Unterminated CDATA');
      if (stack.length) (stack[stack.length - 1] as XmlElement).text += src.slice(lt + 9, end);
      i = end + 3;
    } else if (src.startsWith('<?', lt) || src.startsWith('<!', lt)) {
      const end = src.indexOf('>', lt);
      if (end === -1) throw new Error('Unterminated declaration');
      i = end + 1;
    } else if (src.startsWith('</', lt)) {
      const end = src.indexOf('>', lt);
      if (end === -1) throw new Error('Unterminated closing tag');
      const name = src.slice(lt + 2, end).trim();
      const top = stack.pop();
      if (!top || top.tagName !== name) throw new Error(`Mismatched closing tag </${name}>`);
      i = end + 1;
    } else {
      // Find the end of the start tag, skipping '>' inside quoted attribute values.
      let j = lt + 1;
      let quote = '';
      for (; j < src.length; j++) {
        const c = src[j];
        if (quote) {
          if (c === quote) quote = '';
        } else if (c === '"' || c === "'") quote = c;
        else if (c === '>') break;
      }
      if (j >= src.length) throw new Error('Unterminated tag');
      let inner = src.slice(lt + 1, j);
      const selfClosing = inner.endsWith('/');
      if (selfClosing) inner = inner.slice(0, -1);
      const m = /^([^\s/>]+)/.exec(inner);
      if (!m) throw new Error('Invalid tag');
      const tagName = m[1] as string;
      const attrs: Record<string, string> = {};
      for (const a of inner.slice(tagName.length).matchAll(ATTR)) {
        attrs[a[1] as string] = decodeEntities(a[3] ?? a[4] ?? '');
      }
      const el = makeElement(tagName, attrs);
      const parent = stack[stack.length - 1];
      if (parent) parent.children.push(el);
      else if (!root) root = el;
      else throw new Error('Multiple root elements');
      if (!selfClosing) stack.push(el);
      i = j + 1;
    }
  }
  if (stack.length)
    throw new Error(`Unclosed <${(stack[stack.length - 1] as XmlElement).tagName}>`);
  if (!root) throw new Error('No root element');
  return root;
}
