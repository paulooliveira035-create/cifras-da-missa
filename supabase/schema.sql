-- Cifras da Missa — banco de dados
-- Cole tudo isto no Supabase: SQL Editor > New query > Run.
-- Pode rodar de novo sem problema (não apaga nada).

-- Quem usa o app (nome que aparece para os outros)
create table if not exists perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  nome text not null default ''
);

-- Biblioteca compartilhada de cantos
create table if not exists cantos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  titulo_norm text not null,
  autor text not null default '',
  letra text not null default '',
  cifra text not null default '',
  atualizado_por uuid references auth.users(id) on delete set null,
  atualizado_em timestamptz not null default now()
);
create index if not exists cantos_titulo_norm on cantos (titulo_norm);

-- Missas (montadas a partir do PDF)
-- itens = [{momento, opcoes:[canto_id, ...]}, ...]
create table if not exists missas (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  data date,
  itens jsonb not null default '[]',
  criada_por uuid references auth.users(id) on delete set null,
  criada_em timestamptz not null default now()
);

-- Repertório de cada pessoa em cada missa
-- itens = [{momento, canto_id}, ...] na ordem que a pessoa vai tocar
create table if not exists repertorios (
  user_id uuid not null references auth.users(id) on delete cascade,
  missa_id uuid not null references missas(id) on delete cascade,
  itens jsonb not null default '[]',
  atualizado_em timestamptz not null default now(),
  primary key (user_id, missa_id)
);

-- Tom de cada pessoa para cada canto (em semitons)
create table if not exists tons (
  user_id uuid not null references auth.users(id) on delete cascade,
  canto_id uuid not null references cantos(id) on delete cascade,
  semitons int not null default 0,
  primary key (user_id, canto_id)
);

-- Cria o perfil sozinho quando alguém entra pela primeira vez
create or replace function public.novo_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into perfis (id, nome) values (new.id, split_part(new.email, '@', 1))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users
  for each row execute function public.novo_perfil();
insert into perfis (id, nome)
  select id, split_part(email, '@', 1) from auth.users
  on conflict (id) do nothing;

-- Acesso pela API só para quem fez login (ninguém anônimo)
revoke all on perfis, cantos, missas, repertorios, tons from anon;
grant select, insert, update, delete on perfis, cantos, missas, repertorios, tons to authenticated;

-- Permissões: só quem tem login vê alguma coisa
alter table perfis enable row level security;
alter table cantos enable row level security;
alter table missas enable row level security;
alter table repertorios enable row level security;
alter table tons enable row level security;

drop policy if exists perfis_ler on perfis;
drop policy if exists perfis_editar on perfis;
create policy perfis_ler on perfis for select to authenticated using (true);
create policy perfis_editar on perfis for update to authenticated using (id = auth.uid());

-- Biblioteca: todos leem, criam e corrigem
drop policy if exists cantos_ler on cantos;
drop policy if exists cantos_criar on cantos;
drop policy if exists cantos_editar on cantos;
create policy cantos_ler on cantos for select to authenticated using (true);
create policy cantos_criar on cantos for insert to authenticated with check (true);
create policy cantos_editar on cantos for update to authenticated using (true);

-- Missas: todos leem e criam; só quem criou altera ou apaga
drop policy if exists missas_ler on missas;
drop policy if exists missas_criar on missas;
drop policy if exists missas_editar on missas;
drop policy if exists missas_apagar on missas;
create policy missas_ler on missas for select to authenticated using (true);
create policy missas_criar on missas for insert to authenticated with check (criada_por = auth.uid());
create policy missas_editar on missas for update to authenticated using (criada_por = auth.uid());
create policy missas_apagar on missas for delete to authenticated using (criada_por = auth.uid());

-- Repertório: todos podem ver o dos outros; cada um só mexe no seu
drop policy if exists rep_ler on repertorios;
drop policy if exists rep_criar on repertorios;
drop policy if exists rep_editar on repertorios;
drop policy if exists rep_apagar on repertorios;
create policy rep_ler on repertorios for select to authenticated using (true);
create policy rep_criar on repertorios for insert to authenticated with check (user_id = auth.uid());
create policy rep_editar on repertorios for update to authenticated using (user_id = auth.uid());
create policy rep_apagar on repertorios for delete to authenticated using (user_id = auth.uid());

-- Tons: cada um só vê e mexe nos seus
drop policy if exists tons_tudo on tons;
create policy tons_tudo on tons for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
