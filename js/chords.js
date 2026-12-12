// Reconhece linhas de acordes, transpõe o tom e tira os acordes (modo cantor).

const SH = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
const FL = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
const IDX = {C:0,'B#':0,'C#':1,Db:1,D:2,'D#':3,Eb:3,E:4,Fb:4,F:5,'E#':5,'F#':6,Gb:6,G:7,'G#':8,Ab:8,A:9,'A#':10,Bb:10,B:11,Cb:11};
const FLATKEYS = new Set(['F','Bb','Eb','Ab','Db','Gb','Dm','Gm','Cm','Fm','Bbm','Ebm']);
const CH = /^([A-G])([#b]?)((?:m(?!a)|maj|M|dim|aug|º|°|\+|-)?(?:\d+|sus\d*|add\d+|M|\+|-|º|°|b\d+|#\d+)*(?:\([^)]*\))?)(?:\/([A-G])([#b]?))?$/;
const EXTRA = /^(\(?\d+x\)?|x\d+|\|+|-+|\/|%|\.\.\.?|intro:?|final:?|solo:?|refrão:?|ponte:?|riff:?|tom:?|\(|\))$/i;

const core = t => t.replace(/^[(\[]+/, '').replace(/[)\]|*,.]+$/, '');
export const isChord = t => CH.test(core(t));

export function isChordLine(l) {
  const tk = clean(l).trim().split(/\s+/).filter(Boolean);
  if (!tk.length) return false;
  let n = 0;
  for (const t of tk) {
    if (isChord(t)) n++;
    else if (!EXTRA.test(t)) return false;
  }
  return n > 0;
}

const note = (i, flat) => (flat ? FL : SH)[((i % 12) + 12) % 12];

function tChord(tok, st, flat) {
  const pre = tok.match(/^[(\[]*/)[0], post = tok.match(/[)\]|*,.]*$/)[0];
  const m = core(tok).match(CH);
  if (!m) return tok;
  let out = note(IDX[m[1] + m[2]] + st, flat) + m[3];
  if (m[4]) out += '/' + note(IDX[m[4] + m[5]] + st, flat);
  return pre + out + post;
}

export function transposeLine(l, st, flat) {
  if (!st) return l;
  let out = '', x;
  const re = /\S+/g;
  while ((x = re.exec(l))) {
    const nt = isChord(x[0]) ? tChord(x[0], st, flat) : x[0];
    let col = x.index;
    if (out.length >= col && out.length) col = out.length + 1;
    out = out.padEnd(col, ' ') + nt;
  }
  return out;
}

function firstChord(txt) {
  for (const l of clean(txt).split('\n')) {
    if (isChordLine(l)) for (const t of l.trim().split(/\s+/)) if (isChord(t)) return core(t);
  }
  return '';
}

function keyName(c) {
  const m = c.match(CH);
  return m ? m[1] + m[2] + (/^m(?!a)/.test(m[3]) ? 'm' : '') : '';
}

function shiftKey(k, st) {
  const m = k && k.match(/^([A-G][#b]?)(m?)$/);
  if (!m) return '';
  const sharp = note(IDX[m[1]] + st, false) + m[2], flat = note(IDX[m[1]] + st, true) + m[2];
  return FLATKEYS.has(flat) ? flat : sharp;
}

// Tom original e tom atual de uma cifra
export function keyOf(cifra, st = 0) {
  const k0 = keyName(firstChord(cifra || ''));
  return { original: k0, atual: shiftKey(k0, st) };
}

// Cifra transposta, linha a linha: [{chord:true|false, text}]
export function renderCifra(cifra, st = 0) {
  const { atual } = keyOf(cifra, st);
  const flat = FLATKEYS.has(atual);
  return clean(cifra).split('\n').map(l =>
    isChordLine(l) ? { chord: true, text: transposeLine(l, st, flat) } : { chord: false, text: l });
}

// Só a letra (para quem canta): tira as linhas de acordes
export function lyricsFromCifra(cifra) {
  return clean(cifra).split('\n')
    .filter(l => !isChordLine(l) && !/^\s*(intro|tom)\s*:/i.test(l))
    .map(l => l.replace(/\s+$/, ''))
    .join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Texto copiado de sites vem com caracteres invisíveis (espaço de largura zero, espaço fixo)
const INVIS = new RegExp('[\\u200B-\\u200F\\u2060\\uFEFF\\u00AD]', 'g');
const ESPACOS = new RegExp('[\\u00A0\\u2000-\\u200A\\u202F\\u205F\\u3000]', 'g');
export const clean = t => (t || '').replace(/\r/g, '').replace(/\t/g, '    ').replace(INVIS, '').replace(ESPACOS, ' ');

export const normSt = st => ((((st + 6) % 12) + 12) % 12) - 6;
