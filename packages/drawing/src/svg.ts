// Mini-DOM for drawing SVG on the server. The drawing code uses only createElementNS / setAttribute / appendChild /
// textContent: here they become virtual nodes that serialize to a string with the same rules as a browser's innerHTML
// (elements always opened and closed, attributes in the order they were set).
export class SvgNode {
  tag: string;
  attrs: Array<[string, string]> = [];
  children: Array<SvgNode | string> = [];

  constructor(tag: string) {
    this.tag = tag;
  }

  setAttribute(name: string, value: unknown) {
    const v = String(value);
    const entry = this.attrs.find((a) => a[0] === name);
    if (entry) entry[1] = v;
    else this.attrs.push([name, v]);
  }

  appendChild(node: SvgNode) {
    this.children.push(node);
    return node;
  }

  set textContent(text: unknown) {
    const t = String(text);
    this.children = t === '' ? [] : [t];
  }
}

const escapeText = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/\xa0/g, '&nbsp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeValue = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/\xa0/g, '&nbsp;').replace(/"/g, '&quot;');

export function serializeChildren(node: SvgNode) {
  let out = '';
  for (const c of node.children) out += typeof c === 'string' ? escapeText(c) : serialize(c);
  return out;
}

export function serialize(node: SvgNode) {
  let attrs = '';
  for (const [k, v] of node.attrs) attrs += ` ${k}="${escapeValue(v)}"`;
  return `<${node.tag}${attrs}>${serializeChildren(node)}</${node.tag}>`;
}
