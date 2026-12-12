// Lê o PDF do folheto e separa os cantos por momento da missa.
// A leitura é feita no navegador; nada é enviado a lugar nenhum.

export const MOMENTOS = [
  'Entrada', 'Acendimento da vela', 'Aspersão', 'Ato penitencial', 'Glória', 'Salmo',
  'Aclamação ao Evangelho', 'Ofertório', 'Santo', 'Cordeiro de Deus', 'Comunhão',
  'Ação de graças', 'Final', 'Outro',
];

export const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// [momento, regex sobre a linha normalizada]. O regex casa o começo da linha.
const HEADERS = [
  ['Entrada', /^(canto (de |da )?(entrada|abertura)|canto inicial|entrada|abertura)\b/],
  ['Acendimento da vela', /^(canto (do |de |para o )?)?acendimento d[ae]s? vela|^(canto da )?coroa do advento/],
  ['Aspersão', /^(rito d[ae] |canto d[ae] )?aspersao\b/],
  ['Ato penitencial', /^(canto (do |de )?)?ato penitencial\b|^kyrie\b/],
  ['Glória', /^(hino (de louvor|do gloria)|gloria)$|^hino de louvor\b|^canto do gloria\b/],
  ['Salmo', /^salmo( responsorial)?\b|^sl \d/],
  ['Aclamação ao Evangelho', /^(canto de )?aclamacao( ao evangelho)?\b/],
  ['Ofertório', /^(canto (de |do |das |da )?)?(ofertorio|apresentacao d[aeo]s (oferendas|dons)|preparacao das oferendas)\b/],
  ['Santo', /^(canto do )?santo$/],
  ['Cordeiro de Deus', /^(canto do )?cordeiro de deus$/],
  ['Comunhão', /^(canto (de |da )?)?comunhao\b/],
  ['Ação de graças', /^(canto (de |da )?)?(acao de gracas|pos comunhao)\b/],
  ['Final', /^(canto (de |do )?)?(final|encerramento|despedida|envio)\b/],
];

// Partes do folheto que não são canto: encerram o canto anterior
const STOPS = /^(1a |2a |primeira |segunda )?leitura\b|^evangelho\b|^homilia\b|^profissao de fe\b|^creio\b|^oracao\b|^preces\b|^prefacio\b|^ritos? (iniciais|finais)\b|^liturgia (da palavra|eucaristica)\b|^bencao\b|^saudacao\b|^antifona\b|^oferta(s)? (das|dos)|^comentario\b|^avisos\b|^leitura do\b|^liturgia semanal\b|^rito da comunhao\b|^ritos? da paz\b|^abraco da paz\b|^abc liturgico\b|^servico realizado\b|^responsavel\b/;
// Falas do sacerdote, do comentarista e do leitor ("S. ...", "A. ...", "L. ...") não são canto
const FALAS = /^(S|A|L|P|D)\.\s?\S/;
const dialogo = l => /^(S|A|L|P|D|T)\.\s?\S/.test(l);

const OPCAO = /^(ou|opcao \d|\d a? opcao|outra opcao|ou ainda)$/;
const AUTOR = /^\(?\s*(l\s*e\s*m\b|l e m\b|l m\b|letra( e musica)?\b|musica\b|autor|comp\b|compositor|l\s|m\s)/;

const isUpper = s => { const l = s.replace(/\([^)]*\)/g, '').replace(/[^A-Za-zÀ-ÿ]/g, ''); return l.length > 2 && l === l.toUpperCase(); };

// "12. APRESENTAÇÃO DOS DONS" -> "APRESENTAÇÃO DOS DONS" (só títulos em maiúsculas, não versos "1. O Senhor...")
const semNumero = line => {
  const m = line.match(/^\d{1,2}\s*[.)-]\s*(.+)$/);
  return m && isUpper(m[1].split(/[:–—]/)[0]) ? m[1] : line;
};

function header(line) {
  line = semNumero(line);
  if (!norm(line) || line.length > 110) return null;
  // "CANTO DE ENTRADA: Título" ou "Canto de entrada – Título"
  const sep = line.match(/^(.*?)\s*(?::|\s[-–—]\s|[–—])\s*(.+)$/);
  const cands = sep ? [[sep[1], sep[2].trim(), true], [line, '', false]] : [[line, '', false]];
  for (const [parte, titulo, comSep] of cands) {
    const n = norm(parte);
    for (const [m, re] of HEADERS) {
      const hit = n.match(re);
      if (!hit) continue;
      // Linha que só começa com a palavra ("Entrada do Senhor em Jerusalém") não conta,
      // a não ser que esteja em maiúsculas, tenha ":" / "–", a palavra "canto" ou seja só a palavra.
      const forte = comSep || /^canto\b/.test(n) || isUpper(parte) || n === hit[0];
      if (forte) return { momento: m, titulo };
    }
  }
  return null;
}

// Linhas de texto -> [{momento, opcoes:[{titulo, autor, letra}]}]
export function segment(lines) {
  const out = [];
  let cur = null, song = null;
  const fechar = () => { song = null; };
  const novaOpcao = (titulo = '') => { song = { titulo, autor: '', linhas: [] }; cur.opcoes.push(song); };

  for (let raw of lines) {
    const line = raw.replace(/\s+/g, ' ').trim();
    const n = norm(line);
    if (/^\d{1,3}$/.test(n) || /^(www|https?)\b/.test(n) || /\d{1,2}\/\d{1,2}\/\d{4}/.test(line)) continue;

    const h = header(line);
    if (h) {
      const prev = out[out.length - 1];
      if (prev && prev.momento === h.momento && (song === null || cur === prev)) {
        cur = prev;
        if (song && !song.linhas.length && !song.titulo) song.titulo = h.titulo;
        else novaOpcao(h.titulo);
      } else {
        cur = { momento: h.momento, opcoes: [] };
        out.push(cur);
        novaOpcao(h.titulo);
      }
      continue;
    }
    const ns = norm(semNumero(line));
    if ((STOPS.test(ns) && ns.length < 80) || FALAS.test(line)) { fechar(); continue; }
    if (!song) continue;
    if (OPCAO.test(n)) { if (song.linhas.length || song.titulo) novaOpcao(); continue; }
    const entre = /^[\[(].{2,90}[\])]$/.test(line);
    if (!song.autor && line.length < 100 && (entre || (AUTOR.test(n) && /[:.]/.test(line)))) {
      song.autor = line.replace(/^[\[(]|[\])]$/g, '').trim();
      continue;
    }
    song.linhas.push(line);
  }

  return out.map(c => ({
    momento: c.momento,
    // opção que é só diálogo rezado (ex.: ato penitencial falado) não é canto
    opcoes: c.opcoes.filter(s => {
      const ls = s.linhas.filter(l => l.trim());
      return !ls.length || ls.filter(dialogo).length / ls.length < 0.5;
    }).map(s => {
      const letra = s.linhas.join('\n').replace(/\n{3,}/g, '\n\n').trim();
      // Salmo: "Sl 145" vai para a referência e o refrão vira o título
      if (/^sl\s*\d/i.test(s.titulo)) return { titulo: tituloDe(letra) || s.titulo, autor: s.autor || s.titulo, letra };
      return { titulo: s.titulo || tituloDe(letra), autor: s.autor, letra };
    }).filter(s => s.titulo || s.letra),
  })).filter(c => c.opcoes.length);
}

function tituloDe(letra) {
  const l = (letra.split('\n').find(x => x.trim()) || '')
    .replace(/^(\d+[.)-]?|r[.:]|refr[aã]o:?|solo:?|todos:?|t[.:])\s*/i, '');
  let t = l.split(/[.!?/]/)[0].replace(/[,;:\s]+$/, '').trim();
  if (t.length > 60) t = t.split(/[,;]/)[0].trim();
  return t.slice(0, 70);
}

// Título e data da missa a partir do começo do folheto
export function cabecalho(lines, nomeArquivo = '') {
  const topo = lines.slice(0, 40).map(l => l.trim()).filter(Boolean);
  const longe = lines.slice(0, 250).map(l => l.trim()).filter(Boolean);
  const t = topo.find(l => /domingo|solenidade|festa|missa|natal|p[aá]scoa|pentecostes|quarta-feira de cinzas/i.test(l) && l.length < 90);
  let data = null;
  const meses = ['janeiro','fevereiro','marco','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  for (const l of longe) {
    let m = l.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
    if (m) { data = iso(m[3], m[2], m[1]); break; }
    m = norm(l).match(/(\d{1,2}) de ([a-z]+) de (\d{4})/);
    if (m && meses.includes(m[2])) { data = iso(m[3], meses.indexOf(m[2]) + 1, m[1]); break; }
  }
  return { titulo: (t || nomeArquivo.replace(/\.pdf$/i, '') || 'Missa').trim(), data };
}
const iso = (y, m, d) => `${String(y).length === 2 ? '20' + y : y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

// ---------- Leitura do PDF (navegador) ----------
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs';
const WORKER = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';

export async function linhasDoPdf(file) {
  const pdfjs = await import(PDFJS);
  pdfjs.GlobalWorkerOptions.workerSrc = WORKER;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const todas = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const { width } = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    todas.push(...linhasDaPagina(tc.items.filter(i => i.str !== undefined), width));
  }
  return todas;
}

// Junta os pedaços de texto em linhas e respeita folhetos em colunas
function linhasDaPagina(items, width) {
  // 1) pedaços na mesma altura viram segmentos; um vão grande separa segmentos
  const its = items.filter(i => i.str.trim() || i.hasEOL)
    .map(i => ({ x: i.transform[4], y: i.transform[5], w: i.width, h: Math.abs(i.transform[3]) || 10, s: i.str }))
    .filter(i => i.s.trim())
    .sort((a, b) => b.y - a.y || a.x - b.x);
  if (!its.length) return [];

  // 1) colunas: faixas verticais onde quase não há texto (medido nos pedaços originais,
  //    antes de juntar, para o vão entre colunas não sumir)
  const W = Math.ceil(width) + 1, cov = new Array(W).fill(0);
  for (const s of its) for (let x = Math.max(0, Math.floor(s.x)); x < Math.min(W, Math.ceil(s.x + s.w)); x++) cov[x]++;
  const lim = Math.max(1, Math.round(its.length * 0.03));
  const minX = Math.floor(Math.min(...its.map(s => s.x))), maxX = Math.ceil(Math.max(...its.map(s => s.x + s.w)));
  const cortes = [];
  let ini = -1;
  for (let x = minX; x <= maxX; x++) {
    const vazio = cov[x] < lim;
    if (vazio && ini < 0) ini = x;
    if (!vazio && ini >= 0) { if (x - ini >= 6 && ini - minX > 40 && maxX - x > 40) cortes.push((ini + x) / 2); ini = -1; }
  }
  const colX = x => cortes.filter(c => x >= c).length;

  // 2) pedaços na mesma altura e na mesma coluna viram segmentos
  const segs = [];
  for (const it of its) {
    const last = segs[segs.length - 1];
    const tol = Math.max(2, it.h * 0.4);
    if (last && Math.abs(last.y - it.y) <= tol && it.x - last.x1 < Math.max(18, it.h * 1.6) && it.x >= last.x0 && colX(it.x) === colX(last.x0)) {
      const gap = it.x - last.x1;
      last.s += (gap > it.h * 0.15 && !last.s.endsWith(' ') && !it.s.startsWith(' ') ? ' ' : '') + it.s;
      last.x1 = Math.max(last.x1, it.x + it.w);
    } else {
      segs.push({ x0: it.x, x1: it.x + it.w, y: it.y, h: it.h, s: it.s });
    }
  }
  const col = s => colX(s.x0);
  segs.sort((a, b) => col(a) - col(b) || b.y - a.y || a.x0 - b.x0);

  // 3) segmentos da mesma coluna e mesma altura viram uma linha
  const linhas = [];
  let prev = null;
  for (const s of segs) {
    if (prev && col(prev) === col(s) && Math.abs(prev.y - s.y) <= Math.max(2, s.h * 0.4)) {
      linhas[linhas.length - 1] += ' ' + s.s;
    } else {
      // linha em branco quando o espaço vertical é grande (separa estrofes)
      if (prev && col(prev) === col(s) && prev.y - s.y > s.h * 2.1) linhas.push('');
      linhas.push(s.s);
    }
    prev = s;
  }
  return linhas.map(l => l.replace(/\s+/g, ' ').trim());
}
