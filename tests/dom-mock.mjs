/**
 * Minimal in-memory DOM mock for testing content scripts in Node without external dependencies.
 */

function parseSimpleSelector(part) {
  const tokens = { tag: null, id: null, classes: [], attrs: [] };
  let rest = part.trim();

  const tagMatch = rest.match(/^[a-zA-Z0-9-]+/);
  if (tagMatch) {
    tokens.tag = tagMatch[0].toLowerCase();
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m) break;
      tokens.id = m[1];
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m) break;
      tokens.classes.push(m[1]);
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const end = rest.indexOf(']');
      if (end === -1) break;
      const inside = rest.slice(1, end).trim();
      rest = rest.slice(end + 1);
      const attrMatch = inside.match(/^([a-zA-Z0-9_-]+)(?:(\^=|\*=|=)["']([^"']*)["'](?:\s+i)?)?$/);
      if (attrMatch) {
        tokens.attrs.push({
          name: attrMatch[1],
          op: attrMatch[2] || null,
          value: attrMatch[3] ?? null,
          caseInsensitive: /\s+i\s*$/.test(inside),
        });
      }
    } else {
      break;
    }
  }
  return tokens;
}

function matchesSimple(el, part) {
  if (!el || el.nodeType !== 1) return false;
  const spec = parseSimpleSelector(part);
  if (spec.tag && el.tagName.toLowerCase() !== spec.tag) return false;
  if (spec.id && el.getAttribute('id') !== spec.id) return false;
  if (spec.classes.length > 0) {
    const elClasses = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
    for (const c of spec.classes) {
      if (!elClasses.includes(c)) return false;
    }
  }
  for (const attr of spec.attrs) {
    const val = el.getAttribute(attr.name);
    if (val === null) return false;
    if (!attr.op) continue;
    const actual = attr.caseInsensitive ? val.toLowerCase() : val;
    const target = attr.caseInsensitive ? attr.value.toLowerCase() : attr.value;
    if (attr.op === '=' && actual !== target) return false;
    if (attr.op === '^=' && !actual.startsWith(target)) return false;
    if (attr.op === '*=' && !actual.includes(target)) return false;
  }
  return true;
}

function splitCommaSelectors(selector) {
  const parts = [];
  let current = '';
  let inBracket = false;
  let quote = null;
  for (const ch of selector) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
    } else if (ch === '[') {
      inBracket = true;
      current += ch;
    } else if (ch === ']') {
      inBracket = false;
      current += ch;
    } else if (ch === ',' && !inBracket) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function matchesSelector(el, selector) {
  const alternatives = splitCommaSelectors(selector);
  for (const alt of alternatives) {
    const segments = alt.trim().split(/\s+/);
    if (segments.length === 1) {
      if (matchesSimple(el, segments[0])) return true;
    } else if (segments.length >= 2) {
      const last = segments[segments.length - 1];
      if (!matchesSimple(el, last)) continue;
      let cursor = el.parentElement;
      let idx = segments.length - 2;
      while (cursor && idx >= 0) {
        if (matchesSimple(cursor, segments[idx])) {
          idx--;
        }
        cursor = cursor.parentElement;
      }
      if (idx < 0) return true;
    }
  }
  return false;
}

export class MockElement {
  constructor(tagName, ownerDocument) {
    this.nodeType = 1;
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.children = [];
    this.parentElement = null;
    this.listeners = new Map();
    this.shadowRoot = null;
    this._textContent = '';
    this.disabled = false;
    this.hidden = false;
    this.type = '';
    this.title = '';
  }

  get className() {
    return this.getAttribute('class') || '';
  }

  set className(val) {
    this.setAttribute('class', val);
  }

  get id() {
    return this.getAttribute('id') || '';
  }

  set id(val) {
    this.setAttribute('id', val);
  }

  get textContent() {
    if (this.children.length === 0) {
      return this._textContent;
    }
    return this._textContent + this.children.map((c) => c.textContent).join(' ');
  }

  set textContent(val) {
    this.children = [];
    this._textContent = String(val ?? '');
  }

  get firstChild() {
    return this.children[0] || null;
  }

  get nextSibling() {
    if (!this.parentElement) return null;
    const idx = this.parentElement.children.indexOf(this);
    return idx >= 0 ? this.parentElement.children[idx + 1] || null : null;
  }

  get nextElementSibling() {
    return this.nextSibling;
  }

  get isConnected() {
    let cur = this;
    while (cur) {
      if (cur === this.ownerDocument.body || cur === this.ownerDocument.documentElement) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  removeAttribute(name) {
    this.attributes.delete(name);
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  appendChild(child) {
    if (child.parentElement) {
      child.remove();
    }
    child.parentElement = this;
    this.children.push(child);
    return child;
  }

  prepend(child) {
    if (child.parentElement) {
      child.remove();
    }
    child.parentElement = this;
    this.children.unshift(child);
    return child;
  }

  insertBefore(newNode, refNode) {
    if (!refNode) {
      return this.appendChild(newNode);
    }
    if (newNode.parentElement) {
      newNode.remove();
    }
    const idx = this.children.indexOf(refNode);
    if (idx === -1) {
      return this.appendChild(newNode);
    }
    newNode.parentElement = this;
    this.children.splice(idx, 0, newNode);
    return newNode;
  }

  removeChild(child) {
    const idx = this.children.indexOf(child);
    if (idx !== -1) {
      this.children.splice(idx, 1);
      child.parentElement = null;
    }
    return child;
  }

  remove() {
    if (this.parentElement) {
      this.parentElement.removeChild(this);
    }
  }

  contains(other) {
    let cur = other;
    while (cur) {
      if (cur === this) return true;
      cur = cur.parentElement;
    }
    return false;
  }

  closest(selector) {
    let cur = this;
    while (cur) {
      if (matchesSelector(cur, selector)) return cur;
      cur = cur.parentElement;
    }
    return null;
  }

  querySelectorAll(selector) {
    const results = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (matchesSelector(child, selector)) {
          results.push(child);
        }
        walk(child);
      }
    };
    walk(this);
    return results;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }

  attachShadow({ mode }) {
    this.shadowRoot = new MockShadowRoot(this.ownerDocument, mode);
    return this.shadowRoot;
  }

  addEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  click() {
    if (this.disabled) return;
    const list = this.listeners.get('click') || [];
    for (const fn of list) {
      fn({ type: 'click', target: this });
    }
  }
}

class MockShadowRoot extends MockElement {
  constructor(ownerDocument, mode) {
    super('#shadow-root', ownerDocument);
    this.mode = mode;
  }
}

export class MockDocument {
  constructor() {
    this.documentElement = new MockElement('html', this);
    this.body = new MockElement('body', this);
    this.documentElement.appendChild(this.body);
    this.visibilityState = 'visible';
    this.listeners = new Map();
  }

  createElement(tag) {
    return new MockElement(tag, this);
  }

  createElementNS(_ns, tag) {
    return new MockElement(tag, this);
  }

  querySelector(selector) {
    return this.documentElement.querySelector(selector);
  }

  getElementById(id) {
    if (!id) return null;
    return this.documentElement.querySelector(`#${id}`);
  }

  querySelectorAll(selector) {
    return this.documentElement.querySelectorAll(selector);
  }

  addEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  removeEventListener(type, fn) {
    const list = this.listeners.get(type) || [];
    this.listeners.set(type, list.filter((f) => f !== fn));
  }
}

export function buildEl(doc, tag, attrs = {}, text = '', children = []) {
  const el = doc.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, v);
  }
  if (text) el.textContent = text;
  for (const child of children) {
    el.appendChild(child);
  }
  return el;
}
