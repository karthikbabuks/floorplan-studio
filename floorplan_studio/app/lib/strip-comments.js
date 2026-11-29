'use strict';
/**
 * strip-comments.js — JavaScript source without its comments, for the card
 * bundle (card-build.js).
 *
 * The shared renderer files are written to be read: about a third of them is
 * comment. The editor serves them as they are; the dashboard card only runs
 * them, on wall tablets and phones that download and parse every byte, so
 * the bundle takes them without.
 *
 * A comment can only be told from code by reading the code: "//" and "/*"
 * also turn up inside strings, template literals and regular expressions.
 * So this is a tokenizer, not a pattern: it walks the source and copies
 * string, template and regex literals byte for byte, and drops only real
 * comments. Whether a "/" opens a regex or divides is decided by what came
 * before it, the way the language does.
 *
 * KNOWN LIMIT: "/" after ")" is read as division, and after "}" as the
 * start of a regex. That is right for every source this strips today, but a
 * regex straight after `if (…)` with no braces — `if (x) /re/.test(s)` — or
 * a division straight after an object literal's "}" would be misread. test/strip-comments.js parses every stripped file and
 * draws the golden scenes with the stripped modules, so such a change fails
 * the suite rather than the bundle; if it does, wrap the regex in parens.
 *
 * Whitespace outside literals is tidied too — indentation, trailing spaces,
 * blank lines — but a line break is never removed where one was, so automatic
 * semicolon insertion sees the same program. A block comment that spanned
 * lines leaves a line break behind; one that did not leaves a space.
 */

const WORD = /[A-Za-z0-9_$\u0080-￿]/;
/* After one of these words a "/" opens a regex, not a division. */
const BEFORE_REGEX = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void',
  'throw', 'case', 'do', 'else', 'yield', 'await']);

function stripComments(src) {
  const n = src.length;
  /* Output pieces. Whitespace goes in as its own one-character piece, so
   * the end of the output can be read and trimmed without rescanning it. */
  const out = [];
  const emit = (t) => { if (t) out.push(t); };
  const lastPiece = () => (out.length ? out[out.length - 1] : '');
  let i = 0;
  /* What the last significant token was, for "/": 'value' (a name, a
   * number, a literal, ")" or "]") divides; anything else starts a regex. */
  let last = 'op';
  /* Template literals nest through `${ … }`: the brace depth at which each
   * open substitution returns to its template. */
  const templates = [];
  let depth = 0;

  const trimEnd = () => { while (lastPiece() === ' ') out.pop(); };
  const newline = () => {
    trimEnd();
    if (out.length && lastPiece() !== '\n') out.push('\n');
  };
  const space = () => { if (out.length && lastPiece() !== '\n' && lastPiece() !== ' ') out.push(' '); };
  /* Copies a quoted string, escapes and all. */
  const quoted = (q) => {
    const start = i;
    i++;
    while (i < n && src[i] !== q) { if (src[i] === '\\') i++; i++; }
    i++;
    emit(src.slice(start, i));
  };
  /* Copies template text from `i` until its closing backtick (done) or a
   * `${` (back into code, one level deeper). */
  const templateText = () => {
    const start = i;
    while (i < n) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { i++; emit(src.slice(start, i)); last = 'value'; return; }
      if (c === '$' && src[i + 1] === '{') {
        i += 2;
        emit(src.slice(start, i));
        depth++;
        templates.push(depth);
        last = 'op';
        return;
      }
      i++;
    }
    emit(src.slice(start, i));
  };
  const regex = () => {
    const start = i;
    i++;
    let inClass = false;
    while (i < n) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '\n') break;                 // not a regex after all; give up safely
      if (inClass) { if (c === ']') inClass = false; }
      else if (c === '[') inClass = true;
      else if (c === '/') { i++; break; }
      i++;
    }
    while (i < n && /[a-z]/i.test(src[i])) i++;  // flags
    emit(src.slice(start, i));
    last = 'value';
  };
  /* The last character written that is not space — "." before a word makes
   * it a property name, never a keyword. */
  const prevChar = () => {
    for (let k = out.length - 1; k >= 0; k--) {
      const t = out[k];
      if (t !== ' ' && t !== '\n') return t[t.length - 1];
    }
    return '';
  };

  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '\n') { newline(); i++; continue; }
    if (c === ' ' || c === '\t' || c === '\r') {
      /* Indentation and runs of spaces go; one space stays between tokens. */
      while (i < n && (src[i] === ' ' || src[i] === '\t' || src[i] === '\r')) i++;
      space();
      continue;
    }
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? n : end + 2;
      if (src.slice(i, stop).includes('\n')) newline();
      else space();
      i = stop;
      continue;
    }
    if (c === '"' || c === "'") { quoted(c); last = 'value'; continue; }
    if (c === '`') { out.push('`'); i++; templateText(); continue; }
    if (c === '/') {
      if (last === 'value') { out.push('/'); i++; last = 'op'; continue; }
      regex();
      continue;
    }
    if (c === '{') { depth++; out.push(c); i++; last = 'op'; continue; }
    if (c === '}') {
      if (templates.length && templates[templates.length - 1] === depth) {
        templates.pop();
        depth--;
        out.push('}');
        i++;
        templateText();
        continue;
      }
      depth--;
      out.push(c);
      i++;
      last = 'op';
      continue;
    }
    if (c === ')' || c === ']') { out.push(c); i++; last = 'value'; continue; }
    if (WORD.test(c)) {
      const start = i;
      while (i < n && WORD.test(src[i])) i++;
      const word = src.slice(start, i);
      const property = prevChar() === '.';
      out.push(word);
      last = !property && BEFORE_REGEX.has(word) ? 'op' : 'value';
      continue;
    }
    out.push(c);
    i++;
    last = 'op';
  }
  trimEnd();
  return out.join('') + '\n';
}

module.exports = { stripComments };
