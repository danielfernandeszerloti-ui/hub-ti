-- =====================================================================
-- Hub de TI: permissões por usuário
-- Cada pessoa da lista hub_acesso passa a ter os sistemas liberados para ela, e os
-- administradores cuidam da lista pela própria tela do hub (aba Permissões).
-- Vale para o que o hub mostra. O acesso dentro de cada sistema continua nas regras dele.
-- Pode ser aplicada antes de publicar o site: a versão atual continua funcionando.
-- =====================================================================
alter table public.hub_acesso
  add column if not exists sistemas text[] not null default '{}',
  add column if not exists admin boolean not null default false,
  add column if not exists atualizado_em timestamptz not null default now(),
  add column if not exists atualizado_por text;
alter table public.hub_acesso drop constraint if exists hub_acesso_sistemas_ok;
alter table public.hub_acesso add constraint hub_acesso_sistemas_ok
  check (sistemas <@ array['helpdesk','ativos','compras','fornecedores','metricas','reenvios']::text[]);

-- quem já usava o hub continua vendo tudo; a conta corporativa vira administradora
update public.hub_acesso set
  sistemas = array['helpdesk','ativos','compras','fornecedores','metricas','reenvios'],
  admin = email like '%@grupozerbini.com.br'
where atualizado_por is null and sistemas = '{}';

create or replace function public.hub_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select admin from public.hub_acesso where email = lower(coalesce(auth.jwt()->>'email',''))), false)
$$;

create or replace function public.hub_meus_sistemas() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce((select sistemas from public.hub_acesso where email = lower(coalesce(auth.jwt()->>'email',''))), '{}')
$$;

-- lista da tela Permissões: quem tem acesso e quem já tem conta mas ainda não foi liberado
create or replace function public.hub_acessos_listar() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.hub_admin() then raise exception 'Só administradores do Hub podem ver as permissões'; end if;
  return jsonb_build_object(
    'acessos', coalesce((select jsonb_agg(x order by x.nome, x.email) from (
        select h.email, h.sistemas, h.admin,
               coalesce((select nullif(u.nome,'') from usuarios u where lower(u.login) = split_part(h.email,'@',1) limit 1), '') nome,
               exists (select 1 from auth.users a where lower(a.email) = h.email) tem_conta
          from hub_acesso h) x), '[]'),
    'pessoas', coalesce((select jsonb_agg(x order by x.email) from (
        select lower(a.email) email,
               coalesce((select nullif(u.nome,'') from usuarios u where lower(u.login) = split_part(lower(a.email),'@',1) limit 1), '') nome
          from auth.users a
         where lower(a.email) like '%@grupozerbini.com.br'
           and not exists (select 1 from hub_acesso h where h.email = lower(a.email))) x), '[]'));
end $$;

create or replace function public.hub_acesso_salvar(p_email text, p_sistemas text[], p_admin boolean) returns void
language plpgsql security definer set search_path = public as $$
declare v_eu text := lower(coalesce(auth.jwt()->>'email','')); v_email text := lower(btrim(coalesce(p_email,'')));
begin
  if not public.hub_admin() then raise exception 'Só administradores do Hub podem mudar as permissões'; end if;
  if v_email !~ '^[^@[:space:]]+@grupozerbini[.]com[.]br$' and not exists (select 1 from hub_acesso where email = v_email) then
    raise exception 'Use um e-mail @grupozerbini.com.br';
  end if;
  -- evita que o hub fique sem administrador
  if v_email = v_eu and not coalesce(p_admin, false) then raise exception 'Você não pode tirar a sua própria administração'; end if;
  insert into hub_acesso(email, sistemas, admin, atualizado_em, atualizado_por)
  values (v_email, coalesce(p_sistemas, '{}'), coalesce(p_admin, false), now(), v_eu)
  on conflict (email) do update set sistemas = excluded.sistemas, admin = excluded.admin,
    atualizado_em = excluded.atualizado_em, atualizado_por = excluded.atualizado_por;
end $$;

create or replace function public.hub_acesso_remover(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare v_email text := lower(btrim(coalesce(p_email,'')));
begin
  if not public.hub_admin() then raise exception 'Só administradores do Hub podem mudar as permissões'; end if;
  if v_email = lower(coalesce(auth.jwt()->>'email','')) then raise exception 'Você não pode remover o seu próprio acesso'; end if;
  delete from hub_acesso where email = v_email;
end $$;

revoke execute on function public.hub_admin(), public.hub_meus_sistemas(), public.hub_acessos_listar(),
  public.hub_acesso_salvar(text, text[], boolean), public.hub_acesso_remover(text) from public, anon;
grant execute on function public.hub_admin(), public.hub_meus_sistemas(), public.hub_acessos_listar(),
  public.hub_acesso_salvar(text, text[], boolean), public.hub_acesso_remover(text) to authenticated;

-- resumo: igual ao anterior, mas só com os sistemas liberados para a pessoa
create or replace function public.hub_resumo() returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare v_eu text := lower(coalesce(auth.jwt()->>'email','')); v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r jsonb := '{}'; v_sis text[] := public.hub_meus_sistemas();
begin
  if not public.hub_pode() then raise exception 'Sem acesso ao Hub de TI'; end if;

  if 'helpdesk' = any(v_sis) then
  -- Helpdesk -----------------------------------------------------------
  r := r || jsonb_build_object('helpdesk', (
    with c as (select * from hd_chamados where status not in ('resolvido','cancelado'))
    select jsonb_build_object(
      'abertos', (select count(*) from c),
      'novos', (select count(*) from c where status = 'novo'),
      'nao_lidos', (select count(*) from c where not lido_agente),
      'sla_vencido', (select count(*) from c where prazo_sla < now() and status not in ('em_espera','pausado') and coalesce(aprovacao,'') <> 'pendente'),
      'sla_hoje', (select count(*) from c where prazo_sla >= now() and (prazo_sla at time zone 'America/Sao_Paulo')::date = v_hoje and status not in ('em_espera','pausado')),
      'aguardando', (select count(*) from c where status in ('em_espera','pausado')),
      'aprovacao', (select count(*) from c where aprovacao = 'pendente'),
      'meus', (select count(*) from c where atribuido_email = v_eu),
      'resolvidos_7d', (select count(*) from hd_chamados where status = 'resolvido' and resolvido_em > now() - interval '7 days'),
      'abertos_7d', (select count(*) from hd_chamados where criado_em > now() - interval '7 days'),
      'lista', coalesce((select jsonb_agg(x) from (
          select id, titulo, coalesce(nullif(solicitante_nome,''), solicitante_email) solicitante, setor, status, prioridade,
                 prazo_sla, lido_agente, atribuido_email, aprovacao, criado_em
            from c
           order by (prazo_sla < now() and status not in ('em_espera','pausado')) desc, (not lido_agente) desc,
                    case prioridade when 'urgente' then 0 when 'alta' then 1 when 'media' then 2 else 3 end,
                    prazo_sla nulls last, id
           limit 8) x), '[]'),
      'serie', coalesce((select jsonb_agg(jsonb_build_object('dia', d, 'abertos', a, 'resolvidos', s) order by d) from (
          select g::date d,
            (select count(*) from hd_chamados where (criado_em at time zone 'America/Sao_Paulo')::date = g::date) a,
            (select count(*) from hd_chamados where status = 'resolvido' and (resolvido_em at time zone 'America/Sao_Paulo')::date = g::date) s
          from generate_series(v_hoje - 13, v_hoje, interval '1 day') g) y), '[]')
    )));

  -- Minhas tarefas (Helpdesk → Hoje) ----------------------------------------
  r := r || jsonb_build_object('tarefas', (
    with t as (select * from hd_tarefas where not feita and responsavel_email = v_eu)
    select jsonb_build_object(
      'atrasadas', (select count(*) from t where prazo < v_hoje),
      'hoje', (select count(*) from t where prazo = v_hoje),
      'lista', coalesce((select jsonb_agg(x) from (
          select id, chamado_id, texto, prazo, prazo_hora, prioridade from t
           where prazo is null or prazo <= v_hoje + 7
           order by prazo nulls last, prazo_hora nulls last, id limit 8) x), '[]'))));
  end if;

  if 'ativos' = any(v_sis) then
  -- Gestão de Ativos ----------------------------------------------------
  r := r || jsonb_build_object('ativos', jsonb_build_object(
    'total', (select count(*) from ativos where status <> 'Descartado'),
    'por_status', coalesce((select jsonb_object_agg(status, n) from (select status, count(*) n from ativos group by status) s), '{}'),
    'compras_aprovar', (select count(*) from onboarding_compras where excluido_em is null and status in ('solicitada','enviada')),
    'compras_andamento', (select count(*) from onboarding_compras where excluido_em is null and status in ('aprovada','comprada')),
    'onboardings', (select count(*) from onboardings where excluido_em is null and status not in ('entregue','concluido','cancelado')),
    'onb_lista', coalesce((select jsonb_agg(x) from (
        select numero, nome, departamento, status, data_admissao from onboardings
         where excluido_em is null and status not in ('entregue','concluido','cancelado')
         order by data_admissao nulls last, numero limit 5) x), '[]'),
    'compras_lista', coalesce((select jsonb_agg(x) from (
        select id, item, quantidade, status, origem, valor_unit, criado_em from onboarding_compras
         where excluido_em is null and status in ('solicitada','enviada','aprovada','comprada')
         order by case when status in ('solicitada','enviada') then 0 else 1 end, criado_em limit 6) x), '[]'),
    'vencimentos', coalesce((select jsonb_agg(x order by x.data) from (
        select a.dispositivo, a.tipo, k.campo, (a.specs->>k.campo)::date data
          from ativos a cross join (values ('garantia_ate'),('licenca_ate'),('troca_bateria')) k(campo)
         where a.status <> 'Descartado' and coalesce(a.specs->>k.campo,'') ~ '^\d{4}-\d{2}-\d{2}$'
           and (a.specs->>k.campo)::date between v_hoje - 30 and v_hoje + 60
         order by 4 limit 10) x), '[]'),
    'estoque_baixo', coalesce((select jsonb_agg(x) from (
        select m.tipo_ativo, coalesce(m.subtipo,'') subtipo, m.minimo,
               (select count(*) from ativos a where a.tipo = m.tipo_ativo and a.status = 'Disponível'
                  and (coalesce(m.subtipo,'') = '' or lower(coalesce(a.specs->>'subtipo','')) = lower(m.subtipo))) disponiveis
          from estoque_minimos m where m.minimo > 0) x where x.disponiveis < x.minimo), '[]')
  ));
  end if;

  if 'compras' = any(v_sis) then
  -- Solicitações de Compra ----------------------------------------------
  r := r || jsonb_build_object('compras', jsonb_build_object(
    'aprovar', (select count(*) from fc_solicitacoes where status = 'aguardando_aprovacao'),
    'para_comprar', (select count(*) from fc_solicitacoes where status = 'aprovada' and quem_compra = 'financeiro'),
    'aguardando_comprovante', (select count(*) from fc_solicitacoes where (status = 'aprovada' and quem_compra = 'solicitante') or status = 'comprada'),
    'conferir', (select count(*) from fc_solicitacoes where status = 'comprovante_enviado'),
    'assinaturas', (select count(*) from fc_solicitacoes where recorrencia in ('mensal','anual') and status = 'finalizada' and assinatura_encerrada_em is null),
    'valor_aberto', (select coalesce(sum(valor_estimado),0) from fc_solicitacoes where status in ('aguardando_aprovacao','aprovada','comprada')),
    'lista', coalesce((select jsonb_agg(x) from (
        select id, titulo, coalesce(nullif(solicitante_nome,''), solicitante_email) solicitante, setor, status, urgente, valor_estimado, necessario_ate, criado_em
          from fc_solicitacoes where status in ('aguardando_aprovacao','aprovada','comprada','comprovante_enviado')
         order by urgente desc, case status when 'aguardando_aprovacao' then 0 when 'comprovante_enviado' then 1 else 2 end, necessario_ate nulls last, id
         limit 6) x), '[]')
  ));
  end if;

  return r || jsonb_build_object('gerado_em', now(), 'eu', v_eu, 'sistemas', to_jsonb(v_sis), 'admin', public.hub_admin(),
    'nome', coalesce((select nullif(nome,'') from usuarios where lower(login) = split_part(v_eu,'@',1) limit 1), ''));
end $$;
revoke execute on function public.hub_resumo() from public, anon;
grant execute on function public.hub_resumo() to authenticated;
