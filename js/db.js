// Acesso aos dados. Usa o Supabase quando config.js está preenchido;
// senão, um modo demonstração que guarda tudo no próprio aparelho.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js?v=5';
import { norm } from './parse.js?v=5';

export const DEMO = !SUPABASE_URL || !SUPABASE_ANON_KEY;

let sb = null;
export let me = null; // {id, email, nome}

// ---------- modo demonstração ----------
const LS = 'cifras_demo_v1';
const demo = {
  load() { try { return JSON.parse(localStorage.getItem(LS)) || null; } catch { return null; } },
  get d() {
    if (!this._d) this._d = this.load() || { perfis: { demo: 'Você' }, cantos: [], missas: [], repertorios: [], tons: {} };
    return this._d;
  },
  save() { localStorage.setItem(LS, JSON.stringify(this.d)); },
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

// ---------- login ----------
export async function init() {
  if (DEMO) { me = { id: 'demo', email: '', nome: demo.d.perfis.demo }; return me; }
  const { createClient } = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
  sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
  const { data } = await sb.auth.getSession();
  await carregarMe(data.session);
  return me;
}

async function carregarMe(session) {
  if (!session) { me = null; return; }
  const u = session.user;
  const { data } = await sb.from('perfis').select('nome').eq('id', u.id).maybeSingle();
  me = { id: u.id, email: u.email, nome: data?.nome || u.email.split('@')[0] };
}

export function onAuthChange(fn) {
  if (DEMO) return;
  sb.auth.onAuthStateChange(async (ev, session) => {
    if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') { await carregarMe(session); fn(me); }
  });
}

export async function entrar(email, password) {
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error) throw error;
  await carregarMe(data.session);
  return me;
}

export async function trocarSenha(password) {
  if (DEMO) return;
  const { error } = await sb.auth.updateUser({ password });
  if (error) throw error;
}

export async function sair() { if (!DEMO) await sb.auth.signOut(); me = null; }

const ok = ({ data, error }) => { if (error) throw error; return data; };

// ---------- link de leitura (sem login) ----------
const novoToken = () => {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = new Uint8Array(14);
  crypto.getRandomValues(b);
  return [...b].map(x => abc[x % abc.length]).join('');
};
export async function getLink(missaId) {
  if (DEMO) return null;
  return ok(await sb.from('links').select('token').eq('missa_id', missaId).eq('user_id', me.id).maybeSingle())?.token || null;
}
export async function criarLink(missaId) {
  const atual = await getLink(missaId);
  if (atual) return atual;
  const token = novoToken();
  ok(await sb.from('links').insert({ token, missa_id: missaId, user_id: me.id }));
  return token;
}
export async function desligarLink(missaId) {
  ok(await sb.from('links').delete().eq('missa_id', missaId).eq('user_id', me.id));
}
// Funciona sem login: devolve só a missa daquele link
export async function missaPublica(token) {
  return ok(await sb.rpc('missa_publica', { p_token: token }));
}

// ---------- perfis ----------
export async function setNome(nome) {
  me.nome = nome;
  if (DEMO) { demo.d.perfis.demo = nome; demo.save(); return; }
  ok(await sb.from('perfis').update({ nome }).eq('id', me.id));
}

export async function perfis() {
  if (DEMO) return { ...demo.d.perfis };
  const rows = ok(await sb.from('perfis').select('id,nome'));
  return Object.fromEntries(rows.map(r => [r.id, r.nome]));
}

// ---------- missas ----------
export async function listMissas() {
  if (DEMO) return [...demo.d.missas].sort(porData);
  return ok(await sb.from('missas').select('id,titulo,data,criada_por,criada_em')
    .order('data', { ascending: false, nullsFirst: false }).order('criada_em', { ascending: false }));
}
const porData = (a, b) => (b.data || '').localeCompare(a.data || '') || (b.criada_em || '').localeCompare(a.criada_em || '');

export async function getMissa(id) {
  if (DEMO) return demo.d.missas.find(m => m.id === id) || null;
  return ok(await sb.from('missas').select('*').eq('id', id).maybeSingle());
}

export async function createMissa({ titulo, data, itens }) {
  if (DEMO) {
    const m = { id: uid(), titulo, data, itens, criada_por: 'demo', criada_em: new Date().toISOString() };
    demo.d.missas.push(m); demo.save(); return m.id;
  }
  return ok(await sb.from('missas').insert({ titulo, data, itens, criada_por: me.id }).select('id').single()).id;
}

export async function updateMissa(id, patch) {
  if (DEMO) { Object.assign(demo.d.missas.find(m => m.id === id), patch); demo.save(); return; }
  ok(await sb.from('missas').update(patch).eq('id', id));
}

export async function deleteMissa(id) {
  if (DEMO) {
    demo.d.missas = demo.d.missas.filter(m => m.id !== id);
    demo.d.repertorios = demo.d.repertorios.filter(r => r.missa_id !== id);
    demo.save(); return;
  }
  ok(await sb.from('missas').delete().eq('id', id));
}

// ---------- biblioteca de cantos ----------
export async function listCantos() {
  if (DEMO) return [...demo.d.cantos].sort((a, b) => a.titulo.localeCompare(b.titulo));
  const out = [];
  for (let de = 0; ; de += 1000) {
    const rows = ok(await sb.from('cantos').select('*').order('titulo').range(de, de + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

export async function getCantos(ids) {
  ids = [...new Set(ids.filter(Boolean))];
  if (!ids.length) return [];
  if (DEMO) return demo.d.cantos.filter(c => ids.includes(c.id));
  return ok(await sb.from('cantos').select('*').in('id', ids));
}

export async function saveCanto(c) {
  const row = { titulo: c.titulo.trim(), titulo_norm: norm(c.titulo), autor: c.autor || '', letra: c.letra || '', cifra: c.cifra || '' };
  if (DEMO) {
    if (c.id) { const x = demo.d.cantos.find(k => k.id === c.id); Object.assign(x, row, { atualizado_em: new Date().toISOString() }); demo.save(); return x; }
    const x = { id: uid(), ...row, atualizado_por: 'demo', atualizado_em: new Date().toISOString() };
    demo.d.cantos.push(x); demo.save(); return x;
  }
  row.atualizado_por = me.id;
  row.atualizado_em = new Date().toISOString();
  if (c.id) return ok(await sb.from('cantos').update(row).eq('id', c.id).select('*').single());
  return ok(await sb.from('cantos').insert(row).select('*').single());
}

// ---------- repertório de cada um ----------
export async function getRepertorio(missaId, userId = me.id) {
  if (DEMO) return demo.d.repertorios.find(r => r.missa_id === missaId && r.user_id === userId) || null;
  return ok(await sb.from('repertorios').select('*').eq('missa_id', missaId).eq('user_id', userId).maybeSingle());
}

export async function saveRepertorio(missaId, itens) {
  const row = { user_id: me.id, missa_id: missaId, itens, atualizado_em: new Date().toISOString() };
  if (DEMO) {
    demo.d.repertorios = demo.d.repertorios.filter(r => !(r.missa_id === missaId && r.user_id === me.id));
    demo.d.repertorios.push(row); demo.save(); return;
  }
  ok(await sb.from('repertorios').upsert(row));
}

export async function deleteRepertorio(missaId) {
  if (DEMO) { demo.d.repertorios = demo.d.repertorios.filter(r => !(r.missa_id === missaId && r.user_id === me.id)); demo.save(); return; }
  ok(await sb.from('repertorios').delete().eq('missa_id', missaId).eq('user_id', me.id));
}

export async function listRepertorios(missaId) {
  if (DEMO) return demo.d.repertorios.filter(r => r.missa_id === missaId).map(r => ({ user_id: r.user_id }));
  return ok(await sb.from('repertorios').select('user_id').eq('missa_id', missaId));
}

// ---------- tom de cada um ----------
export async function getTons() {
  if (DEMO) return { ...demo.d.tons };
  const rows = ok(await sb.from('tons').select('canto_id,semitons'));
  return Object.fromEntries(rows.map(r => [r.canto_id, r.semitons]));
}

export async function setTom(cantoId, semitons) {
  if (DEMO) { demo.d.tons[cantoId] = semitons; demo.save(); return; }
  ok(await sb.from('tons').upsert({ user_id: me.id, canto_id: cantoId, semitons }));
}
