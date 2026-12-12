import * as db from './db.js?v=6';
import { segment, cabecalho, linhasDoPdf, norm, MOMENTOS } from './parse.js?v=6';
import { renderCifra, lyricsFromCifra, keyOf, normSt, clean } from './chords.js?v=6';

const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtData = d => (d ? d.split('-').reverse().join('/') : '');
const firstLine = t => (t || '').split('\n').find(l => l.trim()) || '';

// ---------- preferências deste aparelho ----------
const pref = {
  get modo() { return localStorage.getItem('modo') || 'musico'; },
  set modo(v) { localStorage.setItem('modo', v); },
  get fs() { return Number(localStorage.getItem('fs') || 17); },
  set fs(v) { localStorage.setItem('fs', v); },
};
function aplicarFonte() {
  document.documentElement.style.setProperty('--fs', pref.fs + 'px');
  document.documentElement.style.setProperty('--fsl', pref.fs + 6 + 'px');
}
aplicarFonte();

// ---------- avisos ----------
let toastT;
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastT); toastT = setTimeout(() => (t.hidden = true), 3200);
}
function erro(e) {
  console.error(e);
  const m = String(e?.message || e);
  if (/invalid login credentials/i.test(m)) return toast('E-mail ou senha errados.');
  if (/email not confirmed/i.test(m)) return toast('Esse login ainda não foi confirmado. Avise quem cuida do app.');
  if (/password should be|weak/i.test(m)) return toast('Senha fraca: use pelo menos 6 caracteres.');
  if (/rate limit/i.test(m)) return toast('Muitos pedidos seguidos. Espere um minuto e tente de novo.');
  toast('Algo deu errado: ' + m);
}

// ---------- cabeçalho ----------
let rerender = () => {};
function ferramentas(on) {
  const el = $('#hdtools');
  if (!on) { el.innerHTML = ''; return; }
  const m = pref.modo;
  el.innerHTML = `<div class="seg"><button data-modo="musico" aria-pressed="${m === 'musico'}" title="Modo músico: com cifra">Cifra</button>`
    + `<button data-modo="cantor" aria-pressed="${m === 'cantor'}" title="Modo cantor: só a letra">Letra</button></div>`
    + `<button class="fs" data-fs="-1" aria-label="Diminuir letra">A−</button><button class="fs" data-fs="1" aria-label="Aumentar letra">A+</button>`;
}

// ---------- menu lateral (☰) ----------
// itens: [{momento, titulo}] da missa aberta; clicar leva ao canto
const drawer = $('#drawer'), shade = $('#shade'), hamb = $('#hamb');
function abrirMenu(abrir) {
  drawer.hidden = shade.hidden = !abrir;
  hamb.setAttribute('aria-expanded', abrir);
  if (abrir) drawer.querySelector('a,button')?.focus();
}
function menuLateral(itens = [], publico = false) {
  hamb.hidden = !db.me && !publico;
  drawer.innerHTML = (itens.length ? `<div class="dh">Cantos da missa</div>${itens.map((x, i) =>
    `<button data-ir="${i}">${esc(x.momento)}<small>${esc(x.titulo)}</small></button>`).join('')}` : '')
    + (publico ? '' : `${itens.length ? '<hr>' : ''}<div class="dh">Ir para</div><a href="#/">Missas</a><a href="#/biblioteca">Biblioteca de cantos</a><a href="#/nova">Nova missa (enviar PDF)</a>`);
}
hamb.onclick = () => abrirMenu(drawer.hidden);
shade.onclick = () => abrirMenu(false);
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !drawer.hidden) abrirMenu(false); });
drawer.addEventListener('click', e => {
  const b = e.target.closest('[data-ir],a'); if (!b) return;
  abrirMenu(false);
  if (b.dataset.ir !== undefined) {
    const s = app.querySelector(`.song[data-i="${b.dataset.ir}"]`);
    if (s) setTimeout(() => s.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  }
});
// "Lc 1,46-48", "Sl 145", "(Sl 24)": referência bíblica não aparece no canto
const ehReferencia = a => /\d+\s*,\s*\d/.test(a || '') || /^\(?\s*(sl|salmo)\s*\d/i.test(a || '');
$('#hdtools').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.modo) { pref.modo = b.dataset.modo; ferramentas(true); rerender(); }
  if (b.dataset.fs) { pref.fs = Math.min(30, Math.max(12, pref.fs + Number(b.dataset.fs))); aplicarFonte(); }
});
const titulo = t => { $('#title').textContent = t || 'Cifras da Missa'; document.title = t ? t + ' · Cifras da Missa' : 'Cifras da Missa'; };

// ---------- modal ----------
function modal(html, onClick) {
  const m = $('#modal');
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}</div>`;
  m.hidden = false;
  return new Promise(res => {
    const fechar = v => { m.hidden = true; m.innerHTML = ''; m.onclick = null; document.removeEventListener('keydown', esc_); res(v); };
    const esc_ = e => { if (e.key === 'Escape') fechar(null); };
    document.addEventListener('keydown', esc_);
    m.onclick = e => { if (e.target === m) return fechar(null); onClick(e, fechar); };
    const f = m.querySelector('input,textarea'); if (f) setTimeout(() => f.focus(), 30);
  });
}

// Escolher um canto da biblioteca (ou criar um novo)
async function escolherCanto(tituloModal = 'Escolher canto') {
  const lib = await db.listCantos();
  const lista = q => {
    const n = norm(q);
    const r = lib.filter(c => !n || c.titulo_norm.includes(n) || norm(c.autor).includes(n) || norm(firstLine(c.letra)).includes(n)).slice(0, 60);
    return r.map(c => `<button class="item" data-id="${c.id}" style="width:100%;text-align:left"><span class="grow"><b>${esc(c.titulo)}</b><span class="muted small">${esc(c.autor)}</span></span><span class="badge ${c.cifra ? '' : 'no'}">${c.cifra ? 'com cifra' : 'sem cifra'}</span></button>`).join('')
      || `<p class="empty">Nada encontrado na biblioteca.</p>`;
  };
  const html = `<h3>${esc(tituloModal)}</h3><label for="q">Procurar pelo nome ou primeira linha</label><input id="q" autocomplete="off">
    <div class="list" id="res" style="margin-top:10px">${lista('')}</div>
    <div class="row"><button data-novo>+ Criar canto novo com esse nome</button><span class="spacer"></span><button data-x>Cancelar</button></div>`;
  setTimeout(() => { const q = $('#q'); q.oninput = () => ($('#res').innerHTML = lista(q.value)); }, 0);
  return modal(html, async (e, fechar) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.x !== undefined) return fechar(null);
    if (b.dataset.id) return fechar(lib.find(c => c.id === b.dataset.id));
    if (b.dataset.novo !== undefined) {
      const t = $('#q').value.trim();
      if (!t) { toast('Digite o nome do canto primeiro.'); return; }
      try { fechar(await db.saveCanto({ titulo: t })); } catch (er) { erro(er); }
    }
  });
}

// Colar ou editar a cifra de um canto (vale para todos)
async function editarCifra(canto) {
  const html = `<h3>Cifra · ${esc(canto.titulo)}</h3>
    <p class="muted small">1) Toque em <b>Procurar no Cifra Club</b>. 2) Lá, copie a cifra (acordes em cima da letra). 3) Volte aqui e toque em <b>Colar o que copiei</b>. Ela fica na biblioteca e serve para todo mundo.</p>
    <div class="links"><a href="${linkCifra(canto)}" target="_blank" rel="noopener">Procurar no Cifra Club</a><a href="${linkYt(canto)}" target="_blank" rel="noopener">Ouvir no YouTube</a></div>
    <textarea id="cf" aria-label="Cifra" placeholder="A cifra aparece aqui">${esc(canto.cifra)}</textarea>
    <div class="row end"><button data-colar>Colar o que copiei</button><button data-x>Cancelar</button><button class="main" data-ok>Salvar cifra</button></div>`;
  return modal(html, async (e, fechar) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.x !== undefined) return fechar(null);
    if (b.dataset.colar !== undefined) {
      try { const t = await navigator.clipboard.readText(); if (t.trim()) $('#cf').value = t; else toast('Nada copiado ainda.'); }
      catch { toast('Toque e segure na caixa e escolha “Colar”.'); $('#cf').focus(); }
      return;
    }
    if (b.dataset.ok !== undefined) {
      try { const c = await db.saveCanto({ ...canto, cifra: clean($('#cf').value) }); toast('Cifra salva.'); fechar(c); } catch (er) { erro(er); }
    }
  });
}

// "L e M: Reginaldo Veloso" / "L: Fulano / M: Beltrano" -> nomes só; referência bíblica fica de fora
const autorBusca = a => /\d+,\d/.test(a || '') ? '' : (a || '').replace(/\b(L\s*e\s*M|L|M)\s*:/gi, ' ').replace(/[\/\[\]()]/g, ' ').replace(/\s+/g, ' ').trim();
const linkCifra = c => 'https://www.google.com/search?q=' + encodeURIComponent(`cifra ${c.titulo} ${autorBusca(c.autor)} site:cifraclub.com.br`);
const linkYt = c => 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`${c.titulo} ${autorBusca(c.autor)} canto missa`);

// ---------- letra organizada para quem canta ----------
// Junta as linhas quebradas do PDF, separa as frases pelo "/", destaca o número
// do verso e marca o refrão (estrofe sem número num canto que tem versos numerados).
function estrofesDe(texto) {
  const est = [];
  let cur = null;
  const comBarras = /\s\/\s|\/\s*$|^\s*\//m.test(texto || '');
  for (const raw of clean(texto).split('\n')) {
    const l = raw.trim();
    if (!l) { cur = null; continue; }
    const num = l.match(/^(\d{1,2})\s*[.)-]\s*(.*)$/);
    const bala = /^[•·]\s*/.test(l); // estrofe do salmo
    // No texto do folheto (com "/"), frase que terminou com ponto e linha nova com maiúscula = outro bloco (ex.: o refrão)
    const ult = cur?.linhas[cur.linhas.length - 1] || '';
    const quebra = comBarras && cur && /[.!?)]$/.test(ult) && /^[A-ZÀ-Ý"“]/.test(l);
    if (num || bala || !cur || quebra) { cur = { num: num ? num[1] : '', verso: !!(num || bala), linhas: [] }; est.push(cur); }
    cur.linhas.push(num ? num[2] : l.replace(/^[•·]\s*/, ''));
  }
  return est.map(e => {
    let linhas = e.linhas;
    if (linhas.some(l => l.includes('/'))) {
      // "//:" e "://" são sinais de repetição: viram ‖: e :‖ para não se confundir com "/"
      const t = linhas.join(' ').replace(/\/\/\s*:/g, '‖:').replace(/:\s*\/\//g, ':‖');
      linhas = t.split(/\s*\/\s*/);
    }
    return { num: e.num, verso: e.verso, linhas: linhas.map(l => l.trim()).filter(Boolean) };
  }).filter(e => e.linhas.length);
}
function letraHtml(texto, fraca = false) {
  const est = estrofesDe(texto);
  if (!est.length) return '';
  const temVerso = est.some(e => e.verso);
  return `<div class="letra${fraca ? ' fromPdf' : ''}">${est.map(e => {
    const refrao = temVerso && !e.verso;
    return `<div class="estrofe${refrao ? ' refrao' : ''}">${e.num ? `<span class="num">${e.num}</span>` : ''}${e.linhas.map(l => `<span class="ln">${esc(l)}</span>`).join('')}</div>`;
  }).join('')}</div>`;
}

// ---------- corpo de um canto (cifra ou letra) ----------
function corpoCanto(c, st, leitura = false) {
  if (!c) return `<p class="empty">Canto não encontrado na biblioteca.</p>`;
  if (pref.modo === 'cantor') {
    const l = c.letra || lyricsFromCifra(c.cifra);
    return l ? letraHtml(l) : `<p class="empty">Ainda sem letra para este canto.</p>`;
  }
  if (c.cifra) {
    return `<pre class="cifra">${renderCifra(c.cifra, st).map(l => (l.chord ? `<span class="c">${esc(l.text)}</span>` : esc(l.text))).join('\n')}</pre>`;
  }
  if (leitura) return c.letra ? letraHtml(c.letra, true) : '<p class="empty">Ainda sem cifra.</p>';
  return `<p class="empty"><b>Sem cifra ainda.</b> Procure no Cifra Club, copie e toque em “Colar cifra”. Depois ela aparece aqui para todo mundo.</p>
    ${c.letra ? letraHtml(c.letra, true) : ''}
    <div class="links"><a href="${linkCifra(c)}" target="_blank" rel="noopener">Procurar no Cifra Club</a><a href="${linkYt(c)}" target="_blank" rel="noopener">Ouvir no YouTube</a></div>`;
}

// Barra compacta: opções (se houver) + tom + editar cifra
function barra(c, st, opcoes = '', leitura = false) {
  let tom = '';
  if (c && !c.cifra) tom = leitura ? '' : `<span class="spacer"></span><button class="main sm ed" data-a="cifra">Colar cifra</button>`;
  else if (c) {
    const k = keyOf(c.cifra, st);
    tom = `<span class="tom"><button data-a="tom" data-d="-1" aria-label="Descer meio tom">−</button><span class="key" title="Tom">${esc(k.atual || '?')}</span><button data-a="tom" data-d="1" aria-label="Subir meio tom">+</button></span>`
      + (st ? `<button class="sm ghost ed" data-a="tom0" title="Voltar ao tom original">Original (${esc(k.original)})</button>` : '')
      + (leitura ? '' : `<span class="spacer"></span><button class="sm ghost ed" data-a="cifra" aria-label="Editar cifra" title="Editar cifra">✎</button>`);
  }
  if (pref.modo === 'cantor' && !opcoes) return '';
  return `<div class="bar">${opcoes}${pref.modo === 'cantor' ? '' : tom}</div>`;
}

// =====================================================================
// Telas
// =====================================================================

// ---------- login ----------
function telaLogin() {
  titulo(''); ferramentas(false); rerender = () => {}; menuLateral();
  app.innerHTML = `<div class="card" style="max-width:460px;margin:30px auto">
    <h2>Entrar</h2>
    <p class="muted">Use o e-mail e a senha que você recebeu de quem cuida do app.</p>
    <form id="f1"><label for="em">E-mail</label><input id="em" type="email" autocomplete="email" required>
      <label for="pw">Senha</label><input id="pw" type="password" autocomplete="current-password" required>
      <div class="row end"><button class="main">Entrar</button></div>
      <p class="muted small">Esqueceu a senha? Peça para quem cuida do app criar uma nova.</p></form>
  </div>`;
  const f1 = $('#f1');
  f1.onsubmit = async e => {
    e.preventDefault();
    const b = f1.querySelector('button'); b.disabled = true;
    try { await db.entrar($('#em').value.trim(), $('#pw').value); location.hash = '#/'; rota(); }
    catch (er) { erro(er); } finally { b.disabled = false; }
  };
}

const abas = atual => `<nav class="tabs"><a href="#/" ${atual === 'missas' ? 'aria-current="page"' : ''}>Missas</a><a href="#/biblioteca" ${atual === 'bib' ? 'aria-current="page"' : ''}>Biblioteca de cantos</a></nav>`;

// ---------- lista de missas ----------
async function telaMissas() {
  titulo(''); ferramentas(false); rerender = () => {}; menuLateral();
  const [missas, nomes] = await Promise.all([db.listMissas(), db.perfis()]);
  app.innerHTML = `${db.DEMO ? '<p class="notice"><b>Modo demonstração.</b> Os dados ficam só neste aparelho até o app ser ligado ao Supabase.</p>' : ''}
    ${abas('missas')}
    <div class="row" style="margin:0 0 14px"><a class="btn main" href="#/nova" style="flex:1">+ Nova missa (enviar PDF)</a></div>
    <div class="list">${missas.map(m => `<a class="item" href="#/missa/${m.id}"><span class="grow"><b>${esc(m.titulo)}</b><span class="muted small">${fmtData(m.data) || 'sem data'}${nomes[m.criada_por] ? ' · enviada por ' + esc(nomes[m.criada_por]) : ''}</span></span><span aria-hidden="true">›</span></a>`).join('')
      || '<p class="empty">Nenhuma missa ainda. Envie o PDF do folheto para começar.</p>'}</div>
    <p class="muted small" style="margin-top:28px">Você entrou como <b>${esc(db.me.nome)}</b>${db.me.email ? ' (' + esc(db.me.email) + ')' : ''}.
      <button id="nome" class="sm ghost">Mudar meu nome</button>${db.DEMO ? '' : ' <button id="senha" class="sm ghost">Mudar minha senha</button> <button id="sair" class="sm ghost">Sair</button>'}</p>`;
  const sn = $('#senha');
  if (sn) sn.onclick = () => {
    let fecharModal;
    modal(`<h3>Mudar minha senha</h3><form id="fs"><label for="ns">Senha nova (pelo menos 6 caracteres)</label><input id="ns" type="password" autocomplete="new-password" minlength="6" required>
      <div class="row end"><button type="button" data-x>Cancelar</button><button class="main">Salvar</button></div></form>`,
      (e, fechar) => { fecharModal = fechar; if (e.target.closest('[data-x]')) fechar(null); });
    $('#fs').onsubmit = async e => {
      e.preventDefault();
      try { await db.trocarSenha($('#ns').value); toast('Senha trocada.'); $('#modal').hidden = true; $('#modal').innerHTML = ''; if (fecharModal) fecharModal(null); }
      catch (er) { erro(er); }
    };
  };
  $('#nome').onclick = async () => {
    const n = prompt('Seu nome (aparece para os outros):', db.me.nome);
    if (n && n.trim()) { try { await db.setNome(n.trim()); telaMissas(); } catch (er) { erro(er); } }
  };
  const s = $('#sair'); if (s) s.onclick = async () => { await db.sair(); location.hash = '#/'; rota(); };
}

// ---------- nova missa: enviar PDF ----------
function telaNova() {
  titulo('Nova missa'); ferramentas(false); rerender = () => {}; menuLateral();
  app.innerHTML = `<h2>Nova missa</h2>
    <div class="card"><div class="drop">
      <p><b>Escolha o PDF do folheto</b></p>
      <p class="muted small">O app lê o arquivo aqui mesmo e separa os cantos. Depois você confere antes de salvar.</p>
      <input type="file" id="pdf" accept="application/pdf,.pdf" aria-label="PDF do folheto"></div>
      <p id="st" class="muted small" role="status"></p></div>
    <details class="card"><summary><b>O PDF é escaneado (foto)? Cole o texto</b></summary>
      <p class="muted small">Copie o texto do folheto (ou digite os cantos) com os nomes dos momentos, por exemplo “Canto de entrada”, “Ofertório”, “Comunhão”.</p>
      <textarea id="txt" aria-label="Texto do folheto"></textarea>
      <div class="row end"><button class="main" id="usarTxt">Separar os cantos</button></div></details>`;
  $('#pdf').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    $('#st').textContent = 'Lendo o PDF…';
    try {
      const linhas = await linhasDoPdf(f);
      if (!linhas.some(l => l.trim())) { $('#st').textContent = 'Esse PDF não tem texto (parece escaneado). Use a opção de colar o texto abaixo.'; return; }
      revisar(linhas, f.name);
    } catch (er) { $('#st').textContent = ''; erro(er); }
  };
  $('#usarTxt').onclick = () => { const t = $('#txt').value; if (t.trim()) revisar(t.split('\n'), ''); };
}

// ---------- conferir o que foi lido ----------
async function revisar(linhas, nomeArquivo) {
  const cab = cabecalho(linhas, nomeArquivo);
  const lib = await db.listCantos();
  const porTitulo = new Map(lib.map(c => [c.titulo_norm, c]));
  const porLinha = new Map(lib.filter(c => c.letra).map(c => [norm(firstLine(c.letra)), c]));
  const achar = o => porTitulo.get(norm(o.titulo)) || (o.letra && porLinha.get(norm(firstLine(o.letra)))) || null;

  const d = {
    titulo: cab.titulo, data: cab.data || '',
    itens: segment(linhas).map(i => ({ momento: i.momento, opcoes: i.opcoes.map(o => ({ ...o, usar: true })) })),
  };
  if (!d.itens.length) toast('Não achei os nomes dos momentos (Entrada, Ofertório…). Adicione os cantos à mão abaixo.');

  const ler = () => {
    d.titulo = $('#mt').value; d.data = $('#md').value;
    app.querySelectorAll('select[data-i],input[data-i],textarea[data-i]').forEach(el => {
      const i = +el.dataset.i;
      if (el.dataset.o === undefined) { d.itens[i].momento = el.value; return; }
      const o = d.itens[i].opcoes[+el.dataset.o];
      if (el.type === 'checkbox') o.usar = el.checked; else o[el.dataset.f] = el.value;
    });
  };
  const opcaoHtml = (o, i, j) => {
    const m = achar(o);
    return `<div class="imp">
      <div class="row" style="margin:0"><b class="small">Opção ${j + 1}</b><span class="spacer"></span><button data-a="rmo" data-i="${i}" data-j="${j}" class="danger" class="sm ghost">Tirar</button></div>
      <label>Nome do canto</label><input data-i="${i}" data-o="${j}" data-f="titulo" value="${esc(o.titulo)}">
      <label>Autor / referência</label><input data-i="${i}" data-o="${j}" data-f="autor" value="${esc(o.autor)}">
      <details><summary class="small">Letra lida do PDF</summary><textarea data-i="${i}" data-o="${j}" data-f="letra">${esc(o.letra)}</textarea></details>
      ${m ? `<label class="match found" style="font-weight:400"><input type="checkbox" data-i="${i}" data-o="${j}" ${o.usar ? 'checked' : ''} style="width:auto"> Já está na biblioteca como “${esc(m.titulo)}”${m.cifra ? ' (com cifra)' : ''}. Usar esse.</label>`
          : '<p class="match muted">Canto novo: vai entrar na biblioteca.</p>'}
    </div>`;
  };
  const desenhar = () => {
    app.innerHTML = `<h2>Conferir a missa</h2>
      <p class="notice">Veja se os cantos foram separados certo. Pode corrigir nomes, tirar o que não é canto ou adicionar o que faltou.</p>
      <div class="card"><label for="mt">Nome da missa</label><input id="mt" value="${esc(d.titulo)}">
        <label for="md">Data</label><input id="md" type="date" value="${esc(d.data)}"></div>
      ${d.itens.map((it, i) => `<div class="card">
        <div class="row" style="margin:0"><select data-i="${i}" aria-label="Momento" style="flex:1">${MOMENTOS.map(m => `<option ${m === it.momento ? 'selected' : ''}>${m}</option>`).join('')}</select>
          <button data-a="up" data-i="${i}" aria-label="Subir">↑</button><button data-a="down" data-i="${i}" aria-label="Descer">↓</button><button data-a="rmi" data-i="${i}" class="danger">Tirar</button></div>
        ${it.opcoes.map((o, j) => opcaoHtml(o, i, j)).join('')}
        <div class="row"><button data-a="addo" data-i="${i}">+ Outra opção para este momento</button><button data-a="libo" data-i="${i}">+ Da biblioteca</button></div>
      </div>`).join('')}
      <div class="row"><button data-a="addi">+ Adicionar momento</button></div>
      <div class="row end" style="margin-top:20px"><a class="btn" href="#/">Cancelar</a><button class="main" data-a="salvar">Salvar missa</button></div>`;
  };
  desenhar();

  app.onclick = async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    ler();
    const i = +b.dataset.i, a = b.dataset.a;
    if (a === 'up' && i > 0) [d.itens[i - 1], d.itens[i]] = [d.itens[i], d.itens[i - 1]];
    if (a === 'down' && i < d.itens.length - 1) [d.itens[i + 1], d.itens[i]] = [d.itens[i], d.itens[i + 1]];
    if (a === 'rmi') d.itens.splice(i, 1);
    if (a === 'rmo') { d.itens[i].opcoes.splice(+b.dataset.j, 1); if (!d.itens[i].opcoes.length) d.itens.splice(i, 1); }
    if (a === 'addo') d.itens[i].opcoes.push({ titulo: '', autor: '', letra: '', usar: true });
    if (a === 'libo') { const c = await escolherCanto(); if (c) { lib.push(c); porTitulo.set(c.titulo_norm, c); d.itens[i].opcoes.push({ titulo: c.titulo, autor: c.autor, letra: c.letra, usar: true }); } }
    if (a === 'addi') d.itens.push({ momento: 'Outro', opcoes: [{ titulo: '', autor: '', letra: '', usar: true }] });
    if (a === 'salvar') return salvar(b);
    desenhar();
  };

  async function salvar(btn) {
    if (!d.titulo.trim()) { toast('Dê um nome para a missa.'); return; }
    for (const it of d.itens) it.opcoes = it.opcoes.filter(o => o.titulo.trim() || o.letra.trim());
    d.itens = d.itens.filter(it => it.opcoes.length);
    if (!d.itens.length) { toast('Nenhum canto para salvar.'); return; }
    btn.disabled = true; btn.textContent = 'Salvando…';
    try {
      const criados = new Map();
      const itens = [];
      for (const it of d.itens) {
        const ids = [];
        for (const o of it.opcoes) {
          if (!o.titulo.trim()) o.titulo = firstLine(o.letra).slice(0, 70);
          const m = achar(o);
          if (m && o.usar) {
            if (!m.letra && o.letra.trim()) await db.saveCanto({ ...m, letra: o.letra });
            ids.push(m.id); continue;
          }
          const k = norm(o.titulo);
          if (!criados.has(k)) criados.set(k, (await db.saveCanto({ titulo: o.titulo, autor: o.autor, letra: o.letra })).id);
          ids.push(criados.get(k));
        }
        itens.push({ momento: it.momento, opcoes: ids });
      }
      const id = await db.createMissa({ titulo: d.titulo.trim(), data: d.data || null, itens });
      app.onclick = null;
      toast('Missa salva.');
      location.hash = '#/missa/' + id;
    } catch (er) { erro(er); btn.disabled = false; btn.textContent = 'Salvar missa'; }
  }
}

// ---------- uma missa: o repertório de cada um ----------
async function telaMissa(id, deQuem) {
  const missa = await db.getMissa(id);
  if (!missa) { app.innerHTML = '<p class="empty">Missa não encontrada.</p>'; return; }
  const meu = !deQuem || deQuem === db.me.id;
  const dono = meu ? db.me.id : deQuem;
  const [salvo, nomes, reps, tons] = await Promise.all([db.getRepertorio(id, dono), db.perfis(), db.listRepertorios(id), db.getTons()]);
  const base = () => missa.itens.map(i => ({ momento: i.momento, opcoes: [...i.opcoes], escolha: 0 }));
  let rep = salvo ? salvo.itens : base();
  let personalizado = !!salvo;
  const cantos = new Map();
  const carregar = async () => {
    const falta = rep.flatMap(i => i.opcoes).filter(x => !cantos.has(x));
    (await db.getCantos(falta)).forEach(c => cantos.set(c.id, c));
  };
  await carregar();
  titulo(missa.titulo); ferramentas(true);

  const guardar = async () => {
    if (!meu) return;
    personalizado = true;
    try { await db.saveRepertorio(id, rep); } catch (er) { erro(er); }
  };

  const outros = reps.map(r => r.user_id).filter(u => u !== db.me.id);
  const desenhar = () => {
    app.classList.toggle('cantor', pref.modo === 'cantor');
    app.innerHTML = `<div class="row" style="margin:0 0 12px">
        <div class="grow" style="flex:1"><h2 style="margin:0;font-size:18px">${esc(missa.titulo)}</h2><span class="muted small">${fmtData(missa.data)}</span></div>
        ${meu ? '<button class="sm" data-a="compartilhar" title="Link para ver sem login">Compartilhar</button>' : ''}
        ${outros.length ? `<select id="quem" aria-label="Repertório de quem" style="width:auto;max-width:60%;padding:5px 9px;font-size:14px"><option value="">Meu repertório</option>${outros.map(u => `<option value="${u}" ${u === deQuem ? 'selected' : ''}>De ${esc(nomes[u] || 'alguém')}</option>`).join('')}</select>` : ''}</div>
      ${meu ? '' : `<p class="notice">Repertório de <b>${esc(nomes[deQuem] || 'outra pessoa')}</b>. <button class="sm" data-a="copiar">Copiar para o meu</button></p>`}
      ${rep.map((it, i) => cartao(it, i)).join('') || '<p class="empty">Nenhum canto no repertório.</p>'}
      ${meu ? `<div class="foot"><button class="sm" data-a="add">+ Adicionar canto</button>${personalizado ? '<button class="sm ghost" data-a="restaurar">Voltar à missa original</button>' : ''}<span class="spacer"></span>${missa.criada_por === db.me.id ? '<button class="sm ghost danger" data-a="apagar">Apagar missa</button>' : ''}</div>
        <p class="notice" style="margin-top:10px">O que você muda aqui vale só para você.</p>` : ''}`;
    const q = $('#quem'); if (q) q.onchange = e => { location.hash = e.target.value ? `#/missa/${id}/de/${e.target.value}` : `#/missa/${id}`; };
    menuLateral(rep.map(it => ({ momento: it.momento, titulo: cantos.get(it.opcoes[it.escolha] ?? it.opcoes[0])?.titulo || '' })));
  };

  const cartao = (it, i) => {
    const cid = it.opcoes[it.escolha] ?? it.opcoes[0];
    const c = cantos.get(cid), st = tons[cid] || 0;
    const opcoes = it.opcoes.length > 1 ? `<div class="seg">${it.opcoes.map((o, j) => `<button data-a="opt" data-j="${j}" aria-pressed="${j === it.escolha}" title="${esc(cantos.get(o)?.titulo || '')}">Opção ${j + 1}</button>`).join('')}</div>` : '';
    return `<section class="card song" data-i="${i}">
      <div class="hd"><div class="grow"><div class="mom">${esc(it.momento)}</div><h3>${esc(c?.titulo || '—')}</h3>${c?.autor && !ehReferencia(c.autor) ? `<div class="sub">${esc(c.autor)}</div>` : ''}</div>
        ${meu ? `<div class="menu"><button data-a="menu" aria-label="Mais opções" aria-expanded="false">⋯</button></div>` : ''}</div>
      ${barra(c, st, opcoes)}
      ${corpoCanto(c, st)}
    </section>`;
  };

  rerender = desenhar;
  desenhar();

  app.onclick = async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const sec = b.closest('.song'), i = sec ? +sec.dataset.i : -1, it = rep[i], a = b.dataset.a;
    const cid = it && (it.opcoes[it.escolha] ?? it.opcoes[0]);
    try {
      if (a === 'opt') { if (!meu) { it.escolha = +b.dataset.j; desenhar(); return; } it.escolha = +b.dataset.j; await guardar(); }
      else if (a === 'tom' || a === 'tom0') {
        const v = a === 'tom0' ? 0 : normSt((tons[cid] || 0) + Number(b.dataset.d));
        tons[cid] = v; desenhar(); await db.setTom(cid, v); return;
      }
      else if (a === 'cifra') { const c = await editarCifra(cantos.get(cid)); if (c) cantos.set(c.id, c); }
      else if (a === 'menu') {
        const m = b.parentElement, aberto = m.querySelector('.pop');
        app.querySelectorAll('.pop').forEach(p => p.remove());
        if (!aberto) {
          m.insertAdjacentHTML('beforeend', `<div class="pop"><button data-a="trocar">Trocar este canto</button>${it.opcoes.length > 1 ? '' : '<button data-a="addopt">Adicionar outra opção</button>'}<button data-a="sobe">Mover para cima</button><button data-a="desce">Mover para baixo</button><button data-a="abrir">Abrir na biblioteca</button><button data-a="tirar" class="danger">Tirar do meu repertório</button></div>`);
        }
        return;
      }
      else if (a === 'trocar') { const c = await escolherCanto('Trocar por qual canto?'); if (!c) return desenhar(); cantos.set(c.id, c); it.opcoes = [c.id]; it.escolha = 0; await guardar(); }
      else if (a === 'addopt') { const c = await escolherCanto('Outra opção para ' + it.momento); if (!c) return desenhar(); cantos.set(c.id, c); it.opcoes.push(c.id); it.escolha = it.opcoes.length - 1; await guardar(); }
      else if (a === 'sobe' && i > 0) { [rep[i - 1], rep[i]] = [rep[i], rep[i - 1]]; await guardar(); }
      else if (a === 'desce' && i < rep.length - 1) { [rep[i + 1], rep[i]] = [rep[i], rep[i + 1]]; await guardar(); }
      else if (a === 'abrir') { location.hash = '#/canto/' + cid; return; }
      else if (a === 'tirar') { rep.splice(i, 1); await guardar(); }
      else if (a === 'add') {
        const c = await escolherCanto('Adicionar canto'); if (!c) return;
        const mom = await escolherMomento(); if (!mom) return;
        cantos.set(c.id, c); rep.push({ momento: mom, opcoes: [c.id], escolha: 0 }); await guardar();
      }
      else if (a === 'restaurar') {
        if (!confirm('Voltar à missa como veio do folheto? Suas mudanças nesta missa somem (os tons continuam).')) return;
        await db.deleteRepertorio(id); rep = base(); personalizado = false; await carregar();
      }
      else if (a === 'compartilhar') { await compartilhar(id, missa.titulo); return; }
      else if (a === 'copiar') {
        rep = JSON.parse(JSON.stringify(rep));
        const eu = await db.getRepertorio(id, db.me.id);
        if (eu && !confirm('Isso substitui o seu repertório desta missa. Continuar?')) return;
        await db.saveRepertorio(id, rep); toast('Copiado para o seu repertório.'); location.hash = '#/missa/' + id; return;
      }
      else if (a === 'apagar') {
        if (!confirm('Apagar esta missa para todo mundo? Os cantos continuam na biblioteca.')) return;
        await db.deleteMissa(id); location.hash = '#/'; return;
      }
      desenhar();
    } catch (er) { erro(er); }
  };
}

function escolherMomento() {
  return modal(`<h3>Em qual momento?</h3><div class="list" style="margin-top:10px">${MOMENTOS.map(m => `<button class="item" data-m="${m}">${m}</button>`).join('')}</div>`,
    (e, fechar) => { const b = e.target.closest('button[data-m]'); if (b) fechar(b.dataset.m); });
}

// ---------- biblioteca ----------
async function telaBiblioteca() {
  titulo('Biblioteca'); ferramentas(false); rerender = () => {}; menuLateral();
  const lib = await db.listCantos();
  const q0 = sessionStorage.getItem('bibq') || '';
  app.innerHTML = `${abas('bib')}
    <div class="row" style="margin:0 0 10px"><input id="bq" placeholder="Procurar canto" value="${esc(q0)}" aria-label="Procurar canto" style="flex:1"><a class="btn main" href="#/canto/novo">+ Novo</a></div>
    <p class="muted small">${lib.length} cantos · ${lib.filter(c => c.cifra).length} com cifra</p>
    <div class="list" id="bl"></div>`;
  const mostrar = q => {
    sessionStorage.setItem('bibq', q);
    const n = norm(q);
    const r = lib.filter(c => !n || c.titulo_norm.includes(n) || norm(c.autor).includes(n) || norm(firstLine(c.letra)).includes(n));
    $('#bl').innerHTML = r.map(c => `<a class="item" href="#/canto/${c.id}"><span class="grow"><b>${esc(c.titulo)}</b><span class="muted small">${esc(c.autor)}</span></span><span class="badge ${c.cifra ? '' : 'no'}">${c.cifra ? 'com cifra' : 'sem cifra'}</span></a>`).join('')
      || '<p class="empty">Nenhum canto encontrado.</p>';
  };
  $('#bq').oninput = e => mostrar(e.target.value);
  mostrar(q0);
}

// ---------- um canto ----------
async function telaCanto(id) {
  let c = id === 'novo' ? { titulo: '', autor: '', letra: '', cifra: '' } : (await db.getCantos([id]))[0];
  if (!c) { app.innerHTML = '<p class="empty">Canto não encontrado.</p>'; return; }
  const tons = id === 'novo' ? {} : await db.getTons();
  let editando = id === 'novo';
  titulo(c.titulo || 'Novo canto'); ferramentas(true); menuLateral();

  const desenhar = () => {
    app.classList.toggle('cantor', pref.modo === 'cantor');
    if (editando) {
      app.innerHTML = `<h2>${c.id ? 'Editar canto' : 'Novo canto'}</h2><div class="card">
        <label for="ct">Nome</label><input id="ct" value="${esc(c.titulo)}">
        <label for="ca">Autor / referência</label><input id="ca" value="${esc(c.autor)}">
        <label for="cc">Cifra (acordes em cima da letra)</label><textarea id="cc">${esc(c.cifra)}</textarea>
        <label for="cl">Letra (para quem canta; se ficar vazia, sai da cifra)</label><textarea id="cl" style="min-height:140px">${esc(c.letra)}</textarea>
        <p class="muted small">Mudanças aqui valem para todo mundo.</p>
        <div class="row end"><button data-a="cancelar">Cancelar</button><button class="main" data-a="salvar">Salvar</button></div></div>`;
      return;
    }
    const st = tons[c.id] || 0;
    app.innerHTML = `<section class="card song"><div class="hd"><div class="grow"><h3>${esc(c.titulo)}</h3>${c.autor && !ehReferencia(c.autor) ? `<div class="sub">${esc(c.autor)}</div>` : ''}</div><button class="sm ghost" data-a="editar">Editar</button></div>
      ${barra(c, st)}${corpoCanto(c, st)}</section>
      <div class="foot"><a class="btn sm" href="#/biblioteca">‹ Biblioteca</a></div>`;
  };
  rerender = desenhar;
  desenhar();

  app.onclick = async e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const a = b.dataset.a;
    try {
      if (a === 'editar') { editando = true; }
      else if (a === 'cancelar') { if (!c.id) { history.back(); return; } editando = false; }
      else if (a === 'salvar') {
        const novo = { ...c, titulo: $('#ct').value.trim(), autor: $('#ca').value.trim(), cifra: clean($('#cc').value), letra: $('#cl').value };
        if (!novo.titulo) { toast('Dê um nome ao canto.'); return; }
        c = await db.saveCanto(novo); editando = false; titulo(c.titulo); toast('Canto salvo.');
        if (id === 'novo') { history.replaceState(null, '', '#/canto/' + c.id); }
      }
      else if (a === 'tom' || a === 'tom0') { const v = a === 'tom0' ? 0 : normSt((tons[c.id] || 0) + Number(b.dataset.d)); tons[c.id] = v; desenhar(); await db.setTom(c.id, v); return; }
      else if (a === 'cifra') { const r = await editarCifra(c); if (r) c = r; }
      desenhar();
    } catch (er) { erro(er); }
  };
}

// ---------- compartilhar: link de leitura sem login ----------
const urlVer = token => location.origin + location.pathname + '#/ver/' + token;
async function compartilhar(missaId, tituloMissa) {
  let token = await db.getLink(missaId);
  const corpo = () => token
    ? `<h3>Link para ver sem login</h3>
       <p class="muted small">Quem abrir este link vê <b>a sua versão</b> desta missa (as opções e os tons que você escolheu), sem precisar de login. Só lê: não muda nada no app. O que você mudar aqui aparece lá na hora.</p>
       <input id="lk" readonly value="${esc(urlVer(token))}" onclick="this.select()">
       <div class="row"><button class="main" data-a="copiar">Copiar link</button><a class="btn" data-a="zap" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(tituloMissa + ' – cantos e cifras: ' + urlVer(token))}">Mandar no WhatsApp</a><span class="spacer"></span><button class="sm ghost danger" data-a="desligar">Desligar link</button></div>
       <div class="row end"><button data-x>Fechar</button></div>`
    : `<h3>Link para ver sem login</h3>
       <p class="muted small">Cria um link desta missa para mandar no grupo. Quem abrir vê os cantos, troca o tom e usa o modo Letra no próprio celular, sem login e sem mexer em nada. Só esta missa fica visível. Se precisar, você desliga o link depois.</p>
       <div class="row end"><button data-x>Cancelar</button><button class="main" data-a="criar">Criar link</button></div>`;
  return modal(corpo(), async (e, fechar) => {
    const b = e.target.closest('[data-a],[data-x]'); if (!b) return;
    if (b.dataset.x !== undefined) return fechar(null);
    try {
      const a = b.dataset.a;
      if (a === 'criar') { token = await db.criarLink(missaId); }
      else if (a === 'copiar') {
        try { await navigator.clipboard.writeText(urlVer(token)); toast('Link copiado.'); }
        catch { $('#lk').select(); toast('Toque e segure no link para copiar.'); }
        return;
      }
      else if (a === 'zap') return;
      else if (a === 'desligar') {
        if (!confirm('Desligar o link? Quem tiver o link antigo não consegue mais abrir. Você pode criar outro depois.')) return;
        await db.desligarLink(missaId); token = null; toast('Link desligado.');
      }
      $('#modal .box').innerHTML = corpo();
    } catch (er) { erro(er); }
  });
}

// ---------- ver pelo link (sem login, só leitura) ----------
async function telaVer(token) {
  app.innerHTML = '<p class="loading">Carregando…</p>';
  const m = await db.missaPublica(token);
  if (!m) {
    titulo(''); ferramentas(false); menuLateral([], true); hamb.hidden = true;
    app.innerHTML = '<div class="card" style="max-width:460px;margin:30px auto"><h3>Link indisponível</h3><p class="muted">Este link foi desligado ou está incompleto. Peça o link novo para quem enviou.</p></div>';
    return;
  }
  const cantos = new Map(m.cantos.map(c => [c.id, c]));
  const chave = 'ver_' + token;
  const local = (() => { try { return JSON.parse(localStorage.getItem(chave)) || {}; } catch { return {}; } })();
  const esc_ = local.escolha || {}, tl = local.tons || {};
  const guardar = () => localStorage.setItem(chave, JSON.stringify({ escolha: esc_, tons: tl }));
  const itens = m.itens.map((it, i) => ({ ...it, escolha: esc_[i] ?? it.escolha ?? 0 }));
  const tom = cid => tl[cid] ?? m.tons[cid] ?? 0;
  titulo(m.titulo); ferramentas(true);

  const desenhar = () => {
    app.classList.toggle('cantor', pref.modo === 'cantor');
    app.innerHTML = `<div class="row" style="margin:0 0 12px"><div style="flex:1"><h2 style="margin:0;font-size:18px">${esc(m.titulo)}</h2><span class="muted small">${fmtData(m.data)}</span></div></div>
      ${itens.map((it, i) => {
        const cid = it.opcoes[it.escolha] ?? it.opcoes[0], c = cantos.get(cid), st = tom(cid);
        const opcoes = it.opcoes.length > 1 ? `<div class="seg">${it.opcoes.map((o, j) => `<button data-a="opt" data-j="${j}" aria-pressed="${j === it.escolha}">Opção ${j + 1}</button>`).join('')}</div>` : '';
        return `<section class="card song" data-i="${i}">
          <div class="mom">${esc(it.momento)}</div><h3>${esc(c?.titulo || '—')}</h3>${c?.autor && !ehReferencia(c.autor) ? `<div class="sub">${esc(c.autor)}</div>` : ''}
          ${barra(c, st, opcoes, true)}${corpoCanto(c, st, true)}</section>`;
      }).join('')}
      <p class="notice" style="text-align:center;margin-top:16px">Só para ver. O tom e as opções que você muda ficam só neste celular.</p>`;
    menuLateral(itens.map(it => ({ momento: it.momento, titulo: cantos.get(it.opcoes[it.escolha] ?? it.opcoes[0])?.titulo || '' })), true);
  };
  rerender = desenhar;
  desenhar();

  app.onclick = e => {
    const b = e.target.closest('button[data-a]'); if (!b) return;
    const i = +b.closest('.song').dataset.i, it = itens[i], a = b.dataset.a;
    const cid = it.opcoes[it.escolha] ?? it.opcoes[0];
    if (a === 'opt') { it.escolha = esc_[i] = +b.dataset.j; }
    if (a === 'tom') tl[cid] = normSt(tom(cid) + Number(b.dataset.d));
    if (a === 'tom0') tl[cid] = 0;
    guardar(); desenhar();
  };
}

// =====================================================================
// Rotas
// =====================================================================
async function rota() {
  app.onclick = null; app.classList.remove('cantor');
  const p = location.hash.replace(/^#\/?/, '').split('/');
  if (p[0] === 'ver' && p[1]) {
    try { return await telaVer(p[1]); }
    catch (er) { erro(er); app.innerHTML = '<p class="empty">Não consegui abrir. Confira a internet e tente de novo.</p>'; return; }
  }
  if (!db.me) return telaLogin();
  try {
    if (p[0] === 'nova') return telaNova();
    if (p[0] === 'missa' && p[1]) return await telaMissa(p[1], p[2] === 'de' ? p[3] : null);
    if (p[0] === 'biblioteca') return await telaBiblioteca();
    if (p[0] === 'canto' && p[1]) return await telaCanto(p[1]);
    return await telaMissas();
  } catch (er) { erro(er); app.innerHTML = '<p class="empty">Não consegui carregar. Confira a internet e tente de novo.</p>'; }
}

window.addEventListener('hashchange', () => { scrollTo(0, 0); rota(); });
document.addEventListener('click', e => { if (!e.target.closest('.menu')) app.querySelectorAll('.pop').forEach(p => p.remove()); });

(async () => {
  try { await db.init(); } catch (er) { erro(er); }
  db.onAuthChange(() => rota());
  rota();
})();
