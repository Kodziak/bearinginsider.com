/**
 * Puts streamed blocks where they belong.
 *
 * A streamed page arrives as a shell with placeholders, then the finished blocks in hidden elements
 * with small scripts that move them into place. For a page that is already whole those moves only
 * cost time: the reader watches skeletons until the last block has arrived. This does the same moves
 * on the text, so a kept page starts with its content, and React finds the DOM it would have found
 * after the scripts ran.
 *
 * It knows only the forms React writes today. Anything else returns null and the page is kept as
 * it was streamed.
 */
const SPOT =
  /<!--\$\?--><template id="B:([0-9a-f]+)"><\/template>|<template id="P:([0-9a-f]+)"><\/template>/g;
const SCRIPT = /<script\b[^>]*>([\s\S]*?)<\/script>/g;
const REVEAL = /\$RC\("B:([0-9a-f]+)","S:([0-9a-f]+)"\)/g;
const FILL = /\$RS\("S:([0-9a-f]+)","P:([0-9a-f]+)"\)/g;
/** Any call of React's that moves, fails or restyles a block. */
const ANY_CALL = /\$R[A-Z]\("/g;

/** How React hides a block, by what it holds: the opening, its tag, and what closes it. */
const HIDDEN: [RegExp, string, string][] = [
  [/<div hidden id="S:([0-9a-f]+)">/g, 'div', '</div>'],
  [/<svg aria-hidden="true" style="display:none" id="S:([0-9a-f]+)">/g, 'svg', '</svg>'],
  [/<table hidden id="S:([0-9a-f]+)">/g, 'table', '</table>'],
  [/<table hidden><tbody id="S:([0-9a-f]+)">/g, 'table', '</tbody></table>'],
  [/<table hidden><tr id="S:([0-9a-f]+)">/g, 'table', '</tr></table>'],
];

/** Where the element opened just before `from` ends, its closing tag included; -1 if it does not. */
function elementEnd(html: string, tag: string, from: number): number {
  const re = new RegExp(
    `<(?:script|style)\\b[\\s\\S]*?</(?:script|style)>|<(/?)${tag}(?=[\\s>/])`,
    'g',
  );
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[1] === undefined) continue;
    depth += m[1] ? -1 : 1;
    if (depth === 0) return html.indexOf('>', m.index) + 1;
  }
  return -1;
}

/** Where the Suspense block whose opening comment ends at `from` closes; -1 if it does not. */
function boundaryEnd(html: string, from: number): number {
  const re = /<!--(\/?)\$[?!~]?-->/g;
  re.lastIndex = from;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return m.index;
  }
  return -1;
}

/**
 * Two texts side by side are two nodes for React, but one for the HTML parser. React's own mark
 * between them keeps them apart.
 */
const gap = (a: string, b: string) =>
  a !== '' && b !== '' && !a.endsWith('>') && !b.startsWith('<') ? '<!-- -->' : '';

export function settleHtml(html: string): string | null {
  if (!html.includes('<!--$?-->')) return html;

  // What the scripts would move, and the scripts themselves, which have nothing left to do.
  const blockFor = new Map<string, string>();
  const cuts: [number, number][] = [];
  for (const s of html.matchAll(SCRIPT)) {
    const code = s[1]!;
    if (code.includes('self.__next_f')) continue;
    const reveals = [...code.matchAll(REVEAL)];
    const fills = [...code.matchAll(FILL)];
    const calls = code.match(ANY_CALL)?.length ?? 0;
    if (calls !== reveals.length + fills.length) return null;
    if (calls === 0) continue;
    for (const [, spot, block] of reveals) blockFor.set(`B:${spot}`, block!);
    for (const [, block, spot] of fills) blockFor.set(`P:${spot}`, block!);
    cuts.push([s.index, s.index + s[0].length]);
  }

  const blocks = new Map<string, string>();
  for (const [opening, tag, close] of HIDDEN) {
    for (const m of html.matchAll(opening)) {
      const start = m.index + m[0].length;
      const end = elementEnd(html, tag, start);
      if (end < 0 || !html.endsWith(close, end)) return null;
      blocks.set(m[1]!, html.slice(start, end - close.length));
      cuts.push([m.index, end]);
    }
  }

  let used = 0;
  let failed = false;
  const fill = (text: string): string => {
    let out = '';
    let at = 0;
    for (const m of text.matchAll(SPOT)) {
      if (m.index < at) continue; // inside a placeholder that is being replaced
      const pending = m[1] !== undefined;
      const block = blocks.get(blockFor.get(pending ? `B:${m[1]}` : `P:${m[2]}`) ?? '');
      const after = m.index + m[0].length;
      const end = pending ? boundaryEnd(text, after) : after;
      if (block === undefined || end < 0) {
        failed = true;
        return text;
      }
      used += 1;
      // A placeholder can itself have arrived in parts; they go with it.
      if (pending) fill(text.slice(after, end));
      const before = text.slice(at, m.index);
      const inside = fill(block);
      out += before;
      if (pending) out += `<!--$-->${inside}`;
      else out += gap(out, inside) + inside + gap(inside, text.slice(end, end + 1));
      at = end;
    }
    return out + text.slice(at);
  };

  let shell = '';
  let at = 0;
  for (const [from, to] of cuts.sort((a, b) => a[0] - b[0])) {
    if (from < at) return null;
    shell += html.slice(at, from);
    at = to;
  }
  shell += html.slice(at);
  const settled = fill(shell);
  // Every block was placed once, or something here is not what it looks like.
  if (failed || used !== blocks.size || used !== blockFor.size) return null;
  return settled;
}
