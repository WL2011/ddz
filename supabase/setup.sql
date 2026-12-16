-- 斗地主 Supabase 初始化脚本
-- 在 Supabase 控制台 SQL Editor 中整段运行即可（可重复运行，会清空旧的房间数据）

drop table if exists public.spectators cascade;
drop table if exists public.messages cascade;
drop table if exists public.room_secrets cascade;
drop table if exists public.hands cascade;
drop table if exists public.players cascade;
drop table if exists public.rooms cascade;

-- ========== 访问控制（密钥只存哈希；重复运行脚本不会清掉） ==========
create table if not exists public.app_config (
  id int primary key default 1 check (id = 1),
  salt text not null default md5(random()::text || clock_timestamp()::text),
  access_hash text
);
alter table public.app_config drop column if exists admin_hash;
-- 全站公告（重复运行脚本不会清掉）
alter table public.app_config add column if not exists announcement text;
alter table public.app_config add column if not exists announcement_at timestamptz;
alter table public.app_config add column if not exists rooms_locked boolean not null default false; -- 管理员暂停创建房间
alter table public.app_config add column if not exists rooms_lock_msg text;
alter table public.app_config add column if not exists names_locked boolean not null default false;   -- 禁止改名（管理员除外）
alter table public.app_config add column if not exists signups_locked boolean not null default false; -- 禁止注册新号（管理员除外）
insert into public.app_config(id) values (1) on conflict (id) do nothing;
create table if not exists public.allowed_users (
  user_id uuid primary key,
  created_at timestamptz not null default now()
);
-- 管理员名单（按 UID，重复运行脚本不会清掉）
create table if not exists public.admins (
  user_id uuid primary key,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
alter table public.allowed_users add column if not exists ip text;
alter table public.allowed_users add column if not exists last_seen timestamptz;
-- 封禁（重复运行脚本不会清掉）
create table if not exists public.bans (
  id bigserial primary key,
  user_id uuid,
  ip text,
  name text,
  reason text,
  until timestamptz,                -- 为空表示永久
  created_at timestamptz not null default now()
);
create index if not exists bans_user_idx on public.bans(user_id);
create index if not exists bans_ip_idx on public.bans(ip);
create table if not exists public.auth_failures (
  id bigserial primary key,
  user_id uuid,
  kind text not null,
  at timestamptz not null default now()
);
alter table public.app_config enable row level security;
alter table public.allowed_users enable row level security;
alter table public.auth_failures enable row level security;
alter table public.bans enable row level security;
revoke all on public.app_config, public.allowed_users, public.auth_failures, public.bans, public.admins from anon, authenticated;

create or replace function public._hash(k text) returns text
language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to((select salt from app_config where id = 1) || coalesce(k, ''), 'UTF8')), 'hex')
$$;

-- 请求者的 IP（Supabase 会把请求头传进来）
create or replace function public._req_ip() returns text
language plpgsql stable as $$
declare h json;
begin
  h := nullif(current_setting('request.headers', true), '')::json;
  if h is null then return null; end if;
  return nullif(btrim(coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), h->>'x-real-ip')), '');
exception when others then
  return null;
end $$;

-- 当前用户是否被封禁；被封返回提示文字，没被封返回 null
create or replace function public._ban_msg() returns text
language plpgsql stable security definer set search_path = public as $$
declare b bans; v_ip text := public._req_ip();
begin
  select * into b from bans
  where (bans.user_id = auth.uid() or (v_ip is not null and bans.ip = v_ip))
    and (until is null or until > now())
  order by until desc nulls first limit 1;
  if not found or exists (select 1 from admins where user_id = auth.uid()) then return null; end if;
  return '你已被封禁' || coalesce('，原因：' || nullif(b.reason, ''), '')
    || case when b.until is null then '（永久）'
            else '，解封时间：' || to_char(b.until at time zone 'Asia/Shanghai', 'MM-DD HH24:MI') end;
end $$;

create or replace function public._allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from allowed_users where user_id = auth.uid()) and public._ban_msg() is null
$$;

-- 欢乐豆钱包（重复运行脚本不会清掉）
create table if not exists public.wallets (
  user_id uuid primary key,
  name text,
  beans int not null default 1000,
  last_claim date,
  updated_at timestamptz not null default now()
);
alter table public.wallets add column if not exists name_reset boolean not null default false; -- 名字被管理员重置过，等本人下次上线同步
alter table public.wallets enable row level security;
revoke all on public.wallets from anon, authenticated;

-- 禁止改名开着、而且这个人已经有名字（管理员不受限）
create or replace function public._name_locked(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select names_locked from app_config where id = 1), false)
     and not exists (select 1 from admins where user_id = u)
     and exists (select 1 from wallets where user_id = u and nullif(btrim(coalesce(name, '')), '') is not null)
$$;
-- 在房间里用的名字：禁止改名时一律用已经登记的名字
create or replace function public._name_for(u uuid, p text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  if public._name_locked(u) then return (select name from wallets where user_id = u); end if;
  return public._clean_name(p);
end $$;

create or replace function public._wallet(u uuid, nm text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into wallets(user_id, name) values (u, nm)
  on conflict (user_id) do update set
    name = case when wallets.name_reset or public._name_locked(u) then wallets.name else coalesce(excluded.name, wallets.name) end;
end $$;

-- ========== 表 ==========
create table public.rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  host uuid not null,
  decks int not null default 1,
  min_players int not null,
  max_players int not null,
  status text not null default 'waiting',   -- waiting / bidding / playing / finished
  ver int not null default 0,
  round int not null default 0,
  turn_seat int,
  bid int not null default 0,
  bid_seat int,
  bid_count int not null default 0,
  landlord_seat int,
  bottom int[],
  last_play jsonb,
  multiplier int not null default 1,
  bean_rate int not null default 100,         -- 每分多少欢乐豆
  allow_special boolean not null default true, -- 是否允许 67、78、6767、AK47 等特殊牌
  result jsonb,
  message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.players (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null,
  seat int not null,
  name text not null,
  score int not null default 0,
  card_count int not null default 0,
  plays int not null default 0,
  last_action jsonb,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index players_user_idx on public.players(user_id);

create table public.hands (
  room_id uuid not null,
  user_id uuid not null,
  cards int[] not null,
  primary key (room_id, user_id),
  foreign key (room_id, user_id) references public.players(room_id, user_id) on delete cascade
);

-- 观战者（只看不打，看不到任何人的手牌）
create table public.spectators (
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table public.messages (
  id bigserial primary key,
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  text text not null,
  spectator boolean not null default false,
  created_at timestamptz not null default now()
);
create index messages_room_idx on public.messages(room_id, id);

create table public.room_secrets (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  bottom int[]
);

-- ========== 权限：所有人可读房间和玩家，手牌只能看自己的，写操作全部走函数 ==========
alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.hands enable row level security;
alter table public.room_secrets enable row level security;

create policy rooms_read on public.rooms for select using (public._allowed());
create policy players_read on public.players for select using (public._allowed());
create policy hands_read_own on public.hands for select using (user_id = auth.uid());
alter table public.messages enable row level security;
create policy messages_read on public.messages for select using (public._allowed());
alter table public.spectators enable row level security;
revoke all on public.spectators from anon, authenticated;

grant usage on schema public to anon, authenticated;
grant select on public.rooms, public.players, public.hands, public.messages to anon, authenticated;
revoke insert, update, delete on public.messages from anon, authenticated;
revoke insert, update, delete on public.rooms, public.players, public.hands, public.room_secrets from anon, authenticated;
revoke select on public.room_secrets from anon, authenticated;

-- ========== 实时推送 ==========
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms') then
    alter publication supabase_realtime add table public.rooms;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

-- ========== 工具函数 ==========
create or replace function public.card_rank(c int) returns int
language sql immutable as $$
  select case when c % 54 = 52 then 16 when c % 54 = 53 then 17 else (c % 54) / 4 + 3 end
$$;

create or replace function public._uid() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare u uuid := auth.uid(); m text;
begin
  if u is null then raise exception '请先登录'; end if;
  m := public._ban_msg();
  if m is not null then raise exception '%', m; end if;
  if not exists (select 1 from public.allowed_users where user_id = u) then raise exception '请先输入访问密钥'; end if;
  return u;
end $$;

create or replace function public._clean_name(p text) returns text
language sql immutable as $$
  select coalesce(nullif(left(btrim(coalesce(p, '')), 12), ''), '玩家')
$$;

create or replace function public._touch(rid uuid) returns void
language sql as $$
  update public.rooms set ver = ver + 1, updated_at = now() where id = rid
$$;

-- 校验出牌：cards 是否符合客户端声明的牌型 c，合法则返回规范化后的 {t,r,n,len}，否则返回 null
create or replace function public._norm_play(cards int[], c jsonb, decks int) returns jsonb
language plpgsql immutable as $$
declare
  cnt int[] := array_fill(0, array[17]);
  x int; i int; w int;
  total int := coalesce(array_length(cards, 1), 0);
  t text := c->>'t';
  rn numeric;
  r int;
  n int := coalesce((c->>'n')::int, 1);
  ok boolean := false;
begin
  if total = 0 or t is null then return null; end if;
  foreach x in array cards loop
    if x < 0 or x >= 54 * decks then return null; end if;
    cnt[public.card_rank(x)] := cnt[public.card_rank(x)] + 1;
  end loop;

  if t = 'rocket' then
    -- 一张小王 + 一张大王（几副牌都一样）；两副牌的四张王是更大的王炸
    ok := (total = 2 and cnt[16] = 1 and cnt[17] = 1)
       or (decks = 2 and total = 4 and cnt[16] = 2 and cnt[17] = 2);
    if ok then return jsonb_build_object('t', 'rocket', 'r', 17, 'n', 1, 'len', total); end if;
    return null;
  end if;

  begin
    rn := (c->>'r')::numeric;
  exception when others then
    return null;
  end;

  -- 特殊牌：6767 / 676767 / 67676767（k 张 6 + k 张 7）
  if t = 'b67' then
    if rn in (2, 3, 4) and total = 2 * rn and cnt[6] = rn and cnt[7] = rn then
      return jsonb_build_object('t', 'b67', 'r', rn::int, 'n', 1, 'len', total);
    end if;
    return null;
  end if;
  -- 特殊牌：AK47（A、K、4、7 各一张）
  if t = 'ak47' then
    if total = 4 and cnt[14] = 1 and cnt[13] = 1 and cnt[4] = 1 and cnt[7] = 1 then
      return jsonb_build_object('t', 'ak47', 'r', 14, 'n', 1, 'len', 4);
    end if;
    return null;
  end if;

  -- 自定义：一张 6 + 一张 7（6.5）、一张 7 + 一张 8（7.5）算对子
  if t = 'pair' and rn in (6.5, 7.5) then
    if total = 2 and cnt[floor(rn)::int] = 1 and cnt[floor(rn)::int + 1] = 1 then
      return jsonb_build_object('t', 'pair', 'r', rn, 'n', 1, 'len', 2);
    end if;
    return null;
  end if;

  if rn is null or rn <> floor(rn) then return null; end if;
  r := rn::int;
  if r < 3 or r > 17 then return null; end if;

  if t = 'single' then ok := total = 1 and cnt[r] = 1;
  elsif t = 'pair' then ok := total = 2 and cnt[r] = 2;
  elsif t = 'triple' then ok := total = 3 and cnt[r] = 3;
  elsif t = 'triple1' then ok := total = 4 and cnt[r] = 3;
  elsif t = 'triple2' then
    ok := total = 5 and cnt[r] = 3 and exists (select 1 from generate_series(3, 17) s where cnt[s] = 2);
  elsif t = 'bomb' then ok := total >= 4 and r <= 15 and cnt[r] = total;
  elsif t = 'four2' then ok := decks = 1 and total = 6 and cnt[r] = 4;
  elsif t = 'four22' then
    ok := decks = 1 and total = 8 and cnt[r] = 4
          and not exists (select 1 from generate_series(3, 17) s where cnt[s] % 2 = 1);
  elsif t in ('straight', 'pairs', 'plane', 'plane1', 'plane2') then
    if r > 14 or r - n + 1 < 3 then return null; end if;
    if t = 'straight' and n < 5 then return null; end if;
    if t = 'pairs' and n < 3 then return null; end if;
    if t in ('plane', 'plane1', 'plane2') and n < 2 then return null; end if;
    w := case t when 'straight' then 1 when 'pairs' then 2 else 3 end;
    for i in (r - n + 1)..r loop
      if cnt[i] <> w then return null; end if;
    end loop;
    ok := case t
      when 'straight' then total = n
      when 'pairs' then total = 2 * n
      when 'plane' then total = 3 * n
      when 'plane1' then total = 4 * n
      else total = 5 * n and not exists (
        select 1 from generate_series(3, 17) s
        where cnt[s] % 2 = 1 and not (s between r - n + 1 and r))
    end;
    return case when ok then jsonb_build_object('t', t, 'r', r, 'n', n, 'len', total) end;
  else
    return null;
  end if;

  if ok then return jsonb_build_object('t', t, 'r', r, 'n', 1, 'len', total); end if;
  return null;
end $$;

-- 牌型等级：等级高的直接压等级低的
-- 普通牌（含 AK47、6767）0 < 炸弹 3 < 676767 4 < 王炸 5 < 67676767 6
create or replace function public._power(p jsonb) returns int
language sql immutable as $$
  select case
    when p->>'t' = 'bomb' then 3
    when p->>'t' = 'b67' and p->>'r' = '3' then 4
    when p->>'t' = 'rocket' then 5
    when p->>'t' = 'b67' and p->>'r' = '4' then 6
    else 0 end
$$;

-- 是不是特殊牌（房间关掉特殊牌时不能出）
create or replace function public._is_special(p jsonb) returns boolean
language sql immutable as $$
  select p->>'t' in ('b67', 'ak47') or (p->>'t' = 'pair' and (p->>'r')::numeric <> floor((p->>'r')::numeric))
$$;

create or replace function public._beats(a jsonb, b jsonb) returns boolean
language plpgsql immutable as $$
declare pa int := public._power(a); pb int := public._power(b); ga int; gb int;
begin
  if b is null then return true; end if;
  -- 管理员自定义出的牌谁都管不上
  if b->>'t' = 'custom' then return false; end if;
  if pa <> pb then return pa > pb; end if;
  if a->>'t' = 'bomb' then
    return (a->>'len')::int > (b->>'len')::int
        or ((a->>'len')::int = (b->>'len')::int and (a->>'r')::numeric > (b->>'r')::numeric);
  end if;
  -- AK47 和 6767：能压单张、对子、三张、三带一、三带二（大小王除外），大小王能压它们；6767 压 AK47，同样的能互压
  ga := case when a->>'t' = 'ak47' then 1 when a->>'t' = 'b67' and a->>'r' = '2' then 2 else 0 end;
  gb := case when b->>'t' = 'ak47' then 1 when b->>'t' = 'b67' and b->>'r' = '2' then 2 else 0 end;
  if ga > 0 then
    if gb > 0 then return ga >= gb; end if;
    return b->>'t' in ('single', 'pair', 'triple', 'triple1', 'triple2')
       and not (b->>'t' in ('single', 'pair') and (b->>'r')::numeric >= 16);
  end if;
  if gb > 0 then return a->>'t' in ('single', 'pair') and (a->>'r')::numeric >= 16; end if;
  -- 同级的 676767 / 67676767 互压
  if a->>'t' = 'b67' then return true; end if;
  -- 四张王压两张王
  if a->>'t' = 'rocket' then return (a->>'len')::int > (b->>'len')::int; end if;
  if pa > 0 then return false; end if;
  -- 自定义：67 可以压 67，78 可以压 78
  if a->>'t' = 'pair' and b->>'t' = 'pair' and (a->>'r')::numeric = (b->>'r')::numeric
     and (a->>'r')::numeric in (6.5, 7.5) then return true; end if;
  return a->>'t' = b->>'t' and (a->>'n')::int = (b->>'n')::int
     and (a->>'len')::int = (b->>'len')::int and (a->>'r')::numeric > (b->>'r')::numeric;
end $$;

-- 取消本局，回到等待状态
create or replace function public._abort(rid uuid, msg text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from hands where room_id = rid;
  delete from room_secrets where room_id = rid;
  update players set card_count = 0, plays = 0, last_action = null where room_id = rid;
  update rooms set status = 'waiting', turn_seat = null, bid = 0, bid_seat = null, bid_count = 0,
    landlord_seat = null, bottom = null, last_play = null, multiplier = 1, result = null,
    message = msg, ver = ver + 1, updated_at = now()
  where id = rid;
end $$;

-- 洗牌发牌，进入叫分阶段
create or replace function public._deal(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r rooms; n int; deck int[]; bcount int; per int; pl record;
begin
  select * into r from rooms where id = rid;
  select count(*) into n from players where room_id = rid;
  select array_agg(c order by random()) into deck from generate_series(0, 54 * r.decks - 1) c;
  bcount := case n when 3 then 3 when 4 then 8 when 5 then 8 else 6 end;
  per := (54 * r.decks - bcount) / n;
  delete from hands where room_id = rid;
  for pl in select user_id, seat from players where room_id = rid order by seat loop
    insert into hands(room_id, user_id, cards) values (rid, pl.user_id, deck[pl.seat * per + 1 : (pl.seat + 1) * per]);
  end loop;
  insert into room_secrets(room_id, bottom) values (rid, deck[n * per + 1 : n * per + bcount])
    on conflict (room_id) do update set bottom = excluded.bottom;
  update players set card_count = per, plays = 0, last_action = null where room_id = rid;
  update rooms set status = 'bidding', round = round + 1, turn_seat = floor(random() * n)::int,
    bid = 0, bid_seat = null, bid_count = 0, landlord_seat = null, bottom = null, last_play = null,
    multiplier = 1, result = null, message = null, ver = ver + 1, updated_at = now()
  where id = rid;
end $$;

create or replace function public._leave(rid uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms; p players;
begin
  select * into r from rooms where id = rid for update;
  if not found then return; end if;
  select * into p from players where room_id = rid and user_id = uid;
  if not found then return; end if;
  if r.status in ('bidding', 'playing') then
    perform _abort(rid, p.name || ' 离开了房间，本局取消');
  end if;
  delete from players where room_id = rid and user_id = uid;
  if not exists (select 1 from players where room_id = rid) then
    delete from rooms where id = rid;
    return;
  end if;
  if r.host = uid then
    update rooms set host = (select user_id from players where room_id = rid order by seat limit 1) where id = rid;
  end if;
  perform _touch(rid);
end $$;

create or replace function public._leave_all(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x uuid;
begin
  for x in select room_id from players where user_id = uid loop
    perform _leave(x, uid);
  end loop;
end $$;

create or replace function public._finish(rid uuid, winner int) returns void
language plpgsql security definer set search_path = public as $$
declare
  r rooms; n int; lwin boolean; spring boolean; mult int; unit int; deltas jsonb; reveal jsonb;
  pl record; d int; oldb int; newb int; bd jsonb := '{}'::jsonb;
begin
  select * into r from rooms where id = rid;
  select count(*) into n from players where room_id = rid;
  lwin := winner = r.landlord_seat;
  if lwin then
    spring := not exists (select 1 from players where room_id = rid and seat <> r.landlord_seat and plays > 0);
  else
    spring := (select plays from players where room_id = rid and seat = r.landlord_seat) = 1;
  end if;
  mult := r.multiplier * case when spring then 2 else 1 end;
  unit := greatest(r.bid, 1) * mult;

  update players set score = score + case
      when seat = r.landlord_seat then (case when lwin then unit * (n - 1) else -unit * (n - 1) end)
      else (case when lwin then -unit else unit end) end
  where room_id = rid;

  select jsonb_object_agg(seat::text, case
      when seat = r.landlord_seat then (case when lwin then unit * (n - 1) else -unit * (n - 1) end)
      else (case when lwin then -unit else unit end) end)
    into deltas from players where room_id = rid;
  select jsonb_object_agg(p.seat::text, to_jsonb(h.cards)) into reveal
    from players p join hands h on h.room_id = p.room_id and h.user_id = p.user_id
    where p.room_id = rid;

  -- 欢乐豆：每分 bean_rate 豆（房主设置），最多输光
  for pl in select user_id, seat, name from players where room_id = rid loop
    d := coalesce((deltas->>(pl.seat::text))::int, 0) * r.bean_rate;
    perform _wallet(pl.user_id, pl.name);
    select beans into oldb from wallets where user_id = pl.user_id for update;
    newb := greatest(0, oldb + d);
    update wallets set beans = newb, updated_at = now() where user_id = pl.user_id;
    bd := bd || jsonb_build_object(pl.seat::text, newb - oldb);
  end loop;

  delete from hands where room_id = rid;
  update rooms set status = 'finished', turn_seat = null, multiplier = mult,
    result = jsonb_build_object('winner', case when lwin then 'landlord' else 'farmers' end,
      'winner_seat', winner, 'spring', spring, 'multiplier', mult, 'unit', unit, 'bean_rate', r.bean_rate,
      'delta', deltas, 'beans', bd, 'hands', coalesce(reveal, '{}'::jsonb)),
    ver = ver + 1, updated_at = now()
  where id = rid;
end $$;

-- ========== 对外调用的函数（RPC） ==========
drop function if exists public.create_room(text, text, text);
create or replace function public.create_room(p_name text, p_room_name text, p_mode text, p_special boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); rid uuid; nm text := _name_for(uid, p_name); multi boolean := p_mode = 'multi'; lk app_config;
begin
  -- 管理员暂停了创建房间（管理员自己不受限制）
  select * into lk from app_config where id = 1;
  if lk.rooms_locked and not _is_admin() then
    raise exception '%', coalesce(nullif(btrim(coalesce(lk.rooms_lock_msg, '')), ''), '管理员暂时关闭了创建房间');
  end if;
  perform _leave_all(uid);
  delete from spectators where user_id = uid;
  perform _wallet(uid, nm);
  delete from rooms where updated_at < now() - interval '6 hours';
  insert into rooms(name, host, decks, min_players, max_players, allow_special)
  values (coalesce(nullif(left(btrim(coalesce(p_room_name, '')), 20), ''), nm || '的房间'), uid,
          case when multi then 2 else 1 end, case when multi then 4 else 3 end, case when multi then 6 else 3 end,
          coalesce(p_special, true))
  returning id into rid;
  insert into players(room_id, user_id, seat, name) values (rid, uid, 0, nm);
  return rid;
end $$;

create or replace function public.join_room(p_room uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); r rooms; n int; s int;
begin
  if exists (select 1 from players where room_id = p_room and user_id = uid) then
    return;
  end if;
  perform _leave_all(uid);
  select * into r from rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.status in ('bidding', 'playing') then raise exception '游戏进行中，无法加入'; end if;
  delete from spectators where user_id = uid;
  select count(*) into n from players where room_id = p_room;
  if n >= r.max_players then raise exception '房间已满'; end if;
  select min(g) into s from generate_series(0, r.max_players - 1) g
    where g not in (select seat from players where room_id = p_room);
  insert into players(room_id, user_id, seat, name) values (p_room, uid, s, _name_for(uid, p_name));
  perform _wallet(uid, _clean_name(p_name));
  perform _touch(p_room);
end $$;

create or replace function public.leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _leave(p_room, _uid());
end $$;

create or replace function public.kick_player(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where id = p_room;
  if not found or r.host <> _uid() then raise exception '只有房主可以踢人'; end if;
  if p_user = r.host then raise exception '不能踢自己'; end if;
  perform _leave(p_room, p_user);
end $$;

create or replace function public.set_name(p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); x uuid;
begin
  if _name_locked(uid) then raise exception '管理员暂时禁止修改名字'; end if;
  perform _wallet(uid, _clean_name(p_name));
  update wallets set name = _clean_name(p_name) where user_id = uid;
  for x in update players set name = _clean_name(p_name) where user_id = uid returning room_id loop
    perform _touch(x);
  end loop;
end $$;

-- 房主开关特殊牌（等待中或一局结束后）
create or replace function public.set_special(p_room uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _uid() then raise exception '只有房主可以设置'; end if;
  if r.status in ('bidding', 'playing') then raise exception '对局进行中，不能修改'; end if;
  update rooms set allow_special = coalesce(p_on, true), ver = ver + 1, updated_at = now() where id = p_room;
end $$;

create or replace function public.set_bean_rate(p_room uuid, p_rate int) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms;
begin
  select * into r from rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _uid() then raise exception '只有房主可以设置'; end if;
  if r.status in ('bidding', 'playing') then raise exception '对局进行中，不能修改'; end if;
  if p_rate is null or p_rate < 1 or p_rate > 10000 then raise exception '每分欢乐豆需要在 1 到 10000 之间'; end if;
  update rooms set bean_rate = p_rate, ver = ver + 1, updated_at = now() where id = p_room;
end $$;

create or replace function public.start_game(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r rooms; n int;
begin
  select * into r from rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _uid() then raise exception '只有房主可以开始'; end if;
  if r.status not in ('waiting', 'finished') then raise exception '游戏已经开始'; end if;
  select count(*) into n from players where room_id = p_room;
  if n < r.min_players or n > r.max_players then
    raise exception '需要 % - % 名玩家才能开始', r.min_players, r.max_players;
  end if;
  with o as (select user_id, (row_number() over (order by seat) - 1)::int as s from players where room_id = p_room)
  update players p set seat = o.s from o where p.room_id = p_room and p.user_id = o.user_id;
  perform _deal(p_room);
end $$;

create or replace function public.bid(p_room uuid, p_amount int) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); r rooms; me int; n int; b int[]; lid uuid;
begin
  select * into r from rooms where id = p_room for update;
  if not found or r.status <> 'bidding' then raise exception '现在不是叫分阶段'; end if;
  select seat into me from players where room_id = p_room and user_id = uid;
  if me is null or me <> r.turn_seat then raise exception '还没轮到你'; end if;
  if p_amount not in (0, 1, 2, 3) then raise exception '叫分无效'; end if;
  if p_amount > 0 and p_amount <= r.bid then raise exception '必须比当前叫分高'; end if;
  select count(*) into n from players where room_id = p_room;

  update players set last_action = jsonb_build_object('bid', p_amount) where room_id = p_room and user_id = uid;
  if p_amount > 0 then r.bid := p_amount; r.bid_seat := me; end if;
  r.bid_count := r.bid_count + 1;

  if p_amount = 3 or r.bid_count >= n then
    if r.bid_seat is null then
      perform _deal(p_room);
      update rooms set message = '没有人叫地主，重新发牌' where id = p_room;
      return;
    end if;
    select bottom into b from room_secrets where room_id = p_room;
    select user_id into lid from players where room_id = p_room and seat = r.bid_seat;
    update hands set cards = cards || b where room_id = p_room and user_id = lid;
    update players set card_count = card_count + coalesce(array_length(b, 1), 0) where room_id = p_room and user_id = lid;
    update players set last_action = null where room_id = p_room;
    update rooms set status = 'playing', bid = r.bid, bid_seat = r.bid_seat, bid_count = r.bid_count,
      landlord_seat = r.bid_seat, bottom = b, turn_seat = r.bid_seat, last_play = null, message = null,
      ver = ver + 1, updated_at = now()
    where id = p_room;
  else
    update rooms set bid = r.bid, bid_seat = r.bid_seat, bid_count = r.bid_count, turn_seat = (me + 1) % n,
      message = null, ver = ver + 1, updated_at = now()
    where id = p_room;
  end if;
end $$;

create or replace function public.play_cards(p_room uuid, p_cards int[], p_claim jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); r rooms; me int; n int; hand int[]; newhand int[]; p jsonb; nxt int; mult int;
begin
  select * into r from rooms where id = p_room for update;
  if not found or r.status <> 'playing' then raise exception '现在不能出牌'; end if;
  select seat into me from players where room_id = p_room and user_id = uid;
  if me is null or me <> r.turn_seat then raise exception '还没轮到你'; end if;
  if p_cards is null or coalesce(array_length(p_cards, 1), 0) = 0 then raise exception '请选择要出的牌'; end if;
  if (select count(distinct c) from unnest(p_cards) c) <> array_length(p_cards, 1) then raise exception '牌有重复'; end if;
  select cards into hand from hands where room_id = p_room and user_id = uid;
  if hand is null or not (p_cards <@ hand) then raise exception '你没有这些牌'; end if;

  p := _norm_play(p_cards, p_claim, r.decks);
  if p is null then raise exception '牌型不合法'; end if;
  if not r.allow_special and _is_special(p) then raise exception '这个房间没有开启特殊牌'; end if;
  if r.last_play is not null and (r.last_play->>'seat')::int <> me and not _beats(p, r.last_play) then
    raise exception '管不上';
  end if;

  select count(*) into n from players where room_id = p_room;
  newhand := coalesce(array(select c from unnest(hand) c where c <> all (p_cards)), '{}');
  update hands set cards = newhand where room_id = p_room and user_id = uid;
  p := p || jsonb_build_object('seat', me, 'cards', to_jsonb(p_cards));
  -- 炸弹、王炸、676767 翻倍，67676767 翻 4 倍；AK47、6767 不翻倍
  mult := r.multiplier * case
    when p->>'t' in ('bomb', 'rocket') then 2
    when p->>'t' = 'b67' and p->>'r' = '3' then 2
    when p->>'t' = 'b67' and p->>'r' = '4' then 4
    else 1 end;
  update players set card_count = coalesce(array_length(newhand, 1), 0), plays = plays + 1,
    last_action = jsonb_build_object('cards', to_jsonb(p_cards), 't', p->>'t')
  where room_id = p_room and user_id = uid;

  nxt := (me + 1) % n;
  update rooms set last_play = p, multiplier = mult, turn_seat = nxt, message = null,
    ver = ver + 1, updated_at = now() where id = p_room;

  if coalesce(array_length(newhand, 1), 0) = 0 then
    perform _finish(p_room, me);
  else
    update players set last_action = null where room_id = p_room and seat = nxt;
  end if;
end $$;

-- 管理员自定义出牌：牌和牌型名字自己填，谁都管不上（不消耗真实手牌）
create or replace function public.admin_custom_play(p_room uuid, p_cards text, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := _uid(); r rooms; me int; n int; nxt int; p jsonb;
  labels text[]; nm text := left(btrim(coalesce(p_name, '')), 12);
begin
  if not _is_admin() then raise exception '只有管理员可以自定义出牌'; end if;
  select * into r from rooms where id = p_room for update;
  if not found or r.status <> 'playing' then raise exception '现在不能出牌'; end if;
  select seat into me from players where room_id = p_room and user_id = uid;
  if me is null or me <> r.turn_seat then raise exception '还没轮到你'; end if;
  labels := array(select left(x, 4) from regexp_split_to_table(btrim(coalesce(p_cards, '')), '[\s,，、]+') x where x <> '' limit 20);
  if coalesce(array_length(labels, 1), 0) = 0 then raise exception '请填写要出的牌'; end if;
  if nm = '' then raise exception '请填写牌型名字'; end if;
  select count(*) into n from players where room_id = p_room;
  p := jsonb_build_object('t', 'custom', 'name', nm, 'labels', to_jsonb(labels), 'seat', me,
                          'r', 999, 'n', 1, 'len', array_length(labels, 1));
  nxt := (me + 1) % n;
  update players set last_action = jsonb_build_object('custom', to_jsonb(labels), 'name', nm)
    where room_id = p_room and user_id = uid;
  update players set last_action = null where room_id = p_room and seat = nxt;
  update rooms set last_play = p, turn_seat = nxt, message = null, ver = ver + 1, updated_at = now() where id = p_room;
end $$;

create or replace function public.pass_turn(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); r rooms; me int; n int; nxt int; lp jsonb;
begin
  select * into r from rooms where id = p_room for update;
  if not found or r.status <> 'playing' then raise exception '现在不能操作'; end if;
  select seat into me from players where room_id = p_room and user_id = uid;
  if me is null or me <> r.turn_seat then raise exception '还没轮到你'; end if;
  if r.last_play is null or (r.last_play->>'seat')::int = me then raise exception '你需要出牌'; end if;
  select count(*) into n from players where room_id = p_room;
  nxt := (me + 1) % n;
  lp := case when nxt = (r.last_play->>'seat')::int then null else r.last_play end;
  update players set last_action = '{"pass": true}'::jsonb where room_id = p_room and user_id = uid;
  update players set last_action = null where room_id = p_room and seat = nxt;
  update rooms set turn_seat = nxt, last_play = lp, ver = ver + 1, updated_at = now() where id = p_room;
end $$;

-- 一次性取得房间、玩家和自己的手牌
create or replace function public.get_state(p_room uuid) returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare uid uuid := _uid();
  -- 管理员观战（不是这个房间的玩家）时可以看到所有人的手牌
  see_all boolean := _is_admin() and not exists (select 1 from players where room_id = p_room and user_id = uid);
begin
  return jsonb_build_object(
    'room', (select to_jsonb(r) from rooms r where r.id = p_room),
    'all_hands', case when see_all then
      coalesce((select jsonb_object_agg(p.seat::text, to_jsonb(h.cards))
                from players p join hands h on h.room_id = p.room_id and h.user_id = p.user_id
                where p.room_id = p_room), '{}'::jsonb) end,
    'players', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('beans', coalesce(w.beans, 1000),
                           'is_admin', exists (select 1 from admins ad where ad.user_id = p.user_id)) order by p.seat)
                         from players p left join wallets w on w.user_id = p.user_id where p.room_id = p_room), '[]'::jsonb),
    'hand', (select to_jsonb(h.cards) from hands h where h.room_id = p_room and h.user_id = uid),
    'spectators', coalesce((select jsonb_agg(jsonb_build_object('user_id', sp.user_id, 'name', sp.name) order by sp.last_seen)
                            from spectators sp where sp.room_id = p_room and sp.last_seen > now() - interval '60 seconds'), '[]'::jsonb)
  );
end $$;


-- ========== 观战 ==========
-- 进入观战（也用作心跳：观战页面每 20 秒调用一次）。返回 'player' 表示你本来就是这个房间的玩家
create or replace function public.spectate_room(p_room uuid, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); nm text := _name_for(uid, p_name); fresh boolean;
begin
  if not exists (select 1 from rooms where id = p_room) then raise exception '房间不存在'; end if;
  if exists (select 1 from players where room_id = p_room and user_id = uid) then return 'player'; end if;
  delete from spectators where user_id = uid and room_id <> p_room;
  delete from spectators where last_seen < now() - interval '10 minutes';
  fresh := not exists (select 1 from spectators where room_id = p_room and user_id = uid and last_seen > now() - interval '60 seconds');
  insert into spectators(room_id, user_id, name) values (p_room, uid, nm)
    on conflict (room_id, user_id) do update set name = excluded.name, last_seen = now();
  if fresh then perform _touch(p_room); end if;
  return 'ok';
end $$;

create or replace function public.leave_spectate(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from spectators where room_id = p_room and user_id = _uid();
  if found then perform _touch(p_room); end if;
end $$;

-- ========== 聊天 ==========
create or replace function public.send_message(p_room uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); nm text; t text := btrim(coalesce(p_text, '')); m messages; spec boolean := false;
begin
  select name into nm from players where room_id = p_room and user_id = uid;
  if nm is null then
    select name into nm from spectators where room_id = p_room and user_id = uid;
    spec := nm is not null;
  end if;
  if nm is null then raise exception '你不在这个房间'; end if;
  if t = '' then raise exception '消息不能为空'; end if;
  if length(t) > 100 then raise exception '消息最多 100 个字'; end if;
  -- 防刷屏：10 秒内最多 5 条（管理员不受限制）
  if not _is_admin() and (select count(*) from messages where user_id = uid and created_at > now() - interval '10 seconds') >= 5 then
    raise exception '发太快了，歇一会儿';
  end if;
  insert into messages(room_id, user_id, name, text, spectator) values (p_room, uid, nm, t, spec) returning * into m;
  -- 每个房间只保留最近 200 条
  delete from messages where room_id = p_room
    and id < (select id from messages where room_id = p_room order by id desc offset 199 limit 1);
  return to_jsonb(m);
end $$;

-- ========== 欢乐豆 ==========
drop function if exists public.my_wallet();
create or replace function public.my_wallet(p_name text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); v_reset boolean;
begin
  perform _wallet(uid, case when p_name is null then null else _clean_name(p_name) end);
  update allowed_users set ip = coalesce(_req_ip(), ip), last_seen = now() where user_id = uid;
  -- 名字被管理员重置过：告诉本人新名字，之后可以自己再改
  select name_reset into v_reset from wallets where user_id = uid;
  if v_reset then update wallets set name_reset = false where user_id = uid; end if;
  return (select jsonb_build_object('beans', beans,
            'can_claim', last_claim is distinct from (now() at time zone 'Asia/Shanghai')::date,
            'name_reset', coalesce(v_reset, false), 'name', name, 'names_locked', public._name_locked(uid))
          from wallets where user_id = uid);
end $$;

create or replace function public.claim_beans() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); today date := (now() at time zone 'Asia/Shanghai')::date; b int;
begin
  perform _wallet(uid);
  update wallets set beans = beans + 500, last_claim = today, updated_at = now()
  where user_id = uid and last_claim is distinct from today
  returning beans into b;
  if b is null then raise exception '今天已经领过了，明天再来吧'; end if;
  return jsonb_build_object('beans', b, 'added', 500);
end $$;

create or replace function public.bean_rank() returns jsonb
language plpgsql security definer set search_path = public stable as $$
begin
  perform _uid();
  return coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(name, '玩家'), 'beans', beans, 'me', user_id = auth.uid(),
                                       'admin', exists (select 1 from admins ad where ad.user_id = w.user_id),
                                       'banned', not exists (select 1 from admins ad where ad.user_id = w.user_id) and exists (
                                         select 1 from bans b left join allowed_users au on au.user_id = w.user_id
                                         where (b.user_id = w.user_id or (au.ip is not null and b.ip = au.ip))
                                           and (b.until is null or b.until > now()))) order by beans desc)
    from (select * from wallets order by beans desc limit 10) w), '[]'::jsonb);
end $$;

-- ========== 访问密钥 ==========
-- 旧版本留下的函数（管理员改成按 UID 认定后不再需要）
drop function if exists public.set_keys(text, text);
drop function if exists public._admin_ok(text);
drop function if exists public.admin_check(text);
drop function if exists public.admin_overview(text);
drop function if exists public.admin_room_action(text, uuid, text, uuid);
drop function if exists public.admin_cleanup(text, int);
drop function if exists public.admin_revoke_access(text);
drop function if exists public.admin_set_key(text, text, text, boolean);
drop function if exists public.admin_users(text, text);
drop function if exists public.admin_bans(text);
drop function if exists public.admin_ban(text, uuid, text, int, boolean);
drop function if exists public.admin_unban(text, bigint, uuid);
drop function if exists public.admin_sql(text, text);

-- 只能在 SQL Editor 里调用：select public.set_access_key('访问密钥');
create or replace function public.set_access_key(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into app_config(id) values (1) on conflict (id) do nothing;
  update app_config set access_hash = _hash(p_key) where id = 1;
end $$;

-- 只能在 SQL Editor 里调用：select public.add_admin('用户 UID');
create or replace function public.add_admin(p_user uuid) returns void
language sql security definer set search_path = public as $$
  insert into admins(user_id) values (p_user) on conflict do nothing
$$;

-- 不再限制密钥尝试次数（错误记录仍保存在 auth_failures，用于后台统计）
drop function if exists public._throttled(text);

create or replace function public.access_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'allowed', exists (select 1 from allowed_users where user_id = auth.uid()),
    'ban', public._ban_msg())
$$;

create or replace function public.has_access() returns boolean
language sql stable security definer set search_path = public as $$
  select public._allowed()
$$;

create or replace function public.verify_access(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); h text;
begin
  if u is null then return jsonb_build_object('ok', false, 'msg', '请先登录'); end if;
  if _ban_msg() is not null then return jsonb_build_object('ok', false, 'banned', true, 'msg', _ban_msg()); end if;
  delete from auth_failures where at < now() - interval '1 day';
  select access_hash into h from app_config where id = 1;
  if h is not null and h = _hash(p_key) then
    -- 禁止注册新号：只有以前来过的人（有欢乐豆账户）和管理员能进
    if (select signups_locked from app_config where id = 1)
       and not exists (select 1 from wallets where user_id = u)
       and not exists (select 1 from admins where user_id = u) then
      return jsonb_build_object('ok', false, 'msg', '暂时不开放新账号');
    end if;
    insert into allowed_users(user_id, ip, last_seen) values (u, _req_ip(), now())
      on conflict (user_id) do update set ip = coalesce(excluded.ip, allowed_users.ip), last_seen = now();
    perform _wallet(u);
    return jsonb_build_object('ok', true);
  end if;
  insert into auth_failures(user_id, kind) values (u, 'access');
  return jsonb_build_object('ok', false, 'msg', case when h is null then '管理员还没有设置访问密钥' else '密钥错误' end);
end $$;

-- ========== 管理后台 ==========
create or replace function public._is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from admins where user_id = auth.uid())
$$;

create or replace function public.am_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public._is_admin()
$$;

create or replace function public.admin_overview() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  return jsonb_build_object(
    'stats', jsonb_build_object(
      'rooms', (select count(*) from rooms),
      'players', (select count(*) from players),
      'playing', (select count(*) from rooms where status in ('bidding', 'playing')),
      'allowed', (select count(*) from allowed_users),
      'admins', (select count(*) from admins),
      'banned', (select count(*) from bans where until is null or until > now()),
      'beans', (select coalesce(sum(beans), 0) from wallets),
      'failures', (select count(*) from auth_failures where at > now() - interval '10 minutes')),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'decks', r.decks, 'status', r.status, 'round', r.round,
        'host', r.host, 'max_players', r.max_players, 'bean_rate', r.bean_rate, 'created_at', r.created_at, 'updated_at', r.updated_at,
        'players', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'name', p.name, 'seat', p.seat,
                    'score', p.score, 'card_count', p.card_count) order by p.seat) from players p where p.room_id = r.id), '[]'::jsonb)
      ) order by r.updated_at desc) from rooms r), '[]'::jsonb)
  );
end $$;

create or replace function public.admin_room_action(p_room uuid, p_action text, p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_action = 'delete' then
    delete from rooms where id = p_room;
  elsif p_action = 'abort' then
    perform _abort(p_room, '管理员重置了本局');
  elsif p_action = 'reset_scores' then
    update players set score = 0 where room_id = p_room;
    perform _touch(p_room);
  elsif p_action = 'kick' then
    perform _leave(p_room, p_user);
  else
    return jsonb_build_object('error', '未知操作');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_cleanup(p_hours int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  delete from rooms where p_hours <= 0 or updated_at < now() - make_interval(hours => p_hours);
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;

create or replace function public.admin_revoke_access() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  delete from allowed_users where user_id not in (select user_id from admins);
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'revoked', n);
end $$;

create or replace function public.admin_set_access_key(p_new text, p_reset boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_new is null or length(p_new) < 6 then return jsonb_build_object('error', '新密钥至少 6 位'); end if;
  update app_config set access_hash = _hash(p_new) where id = 1;
  -- 撤销授权时保留管理员自己的设备
  if p_reset then delete from allowed_users where user_id not in (select user_id from admins); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_admins() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  return jsonb_build_object('admins', coalesce((
    select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'name', coalesce(w.name, '玩家'), 'created_at', a.created_at,
                                        'me', a.user_id = auth.uid()) order by a.created_at)
    from admins a left join wallets w on w.user_id = a.user_id), '[]'::jsonb));
end $$;

create or replace function public.admin_add_admin(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_user is null then return jsonb_build_object('error', 'UID 不能为空'); end if;
  insert into admins(user_id) values (p_user) on conflict do nothing;
  delete from bans where user_id = p_user;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_remove_admin(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if (select count(*) from admins) <= 1 then return jsonb_build_object('error', '至少要保留一个管理员'); end if;
  delete from admins where user_id = p_user;
  return jsonb_build_object('ok', true);
end $$;

-- ========== 全站公告 ==========
-- 任何人都能读（包括还没输密钥、被封禁的人），只有管理员能改
create or replace function public.get_announcement() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when nullif(btrim(coalesce(announcement, '')), '') is null then null
              else jsonb_build_object('text', announcement, 'at', announcement_at) end
  from app_config where id = 1
$$;

-- 创建房间是否被暂停
create or replace function public.room_lock() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('locked', rooms_locked, 'msg', rooms_lock_msg, 'names_locked', names_locked, 'signups_locked', signups_locked) from app_config where id = 1
$$;

create or replace function public.admin_set_room_lock(p_on boolean, p_msg text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  update app_config set rooms_locked = coalesce(p_on, false),
    rooms_lock_msg = left(nullif(btrim(coalesce(p_msg, '')), ''), 60) where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- 禁止改名 / 禁止注册新号
create or replace function public.admin_set_account_locks(p_names boolean, p_signups boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  update app_config set names_locked = coalesce(p_names, names_locked), signups_locked = coalesce(p_signups, signups_locked) where id = 1;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_set_announcement(p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  update app_config set announcement = left(nullif(btrim(coalesce(p_text, '')), ''), 200), announcement_at = now() where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- ========== 封禁管理 ==========
create or replace function public.admin_users(p_q text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  return jsonb_build_object('users', coalesce((
    select jsonb_agg(u order by u.last_seen desc nulls last) from (
      select a.user_id, coalesce(w.name, '玩家') as name, a.ip, coalesce(a.last_seen, a.created_at) as last_seen,
             coalesce(w.beans, 0) as beans,
             exists (select 1 from admins ad where ad.user_id = a.user_id) as is_admin,
             (select r.name from players p join rooms r on r.id = p.room_id where p.user_id = a.user_id limit 1) as room,
             exists (select 1 from bans b where (b.user_id = a.user_id or (a.ip is not null and b.ip = a.ip))
                     and (b.until is null or b.until > now())) as banned
      from allowed_users a left join wallets w on w.user_id = a.user_id
      where q is null or w.name ilike '%' || q || '%' or a.user_id::text ilike q || '%' or a.ip ilike '%' || q || '%'
      order by coalesce(a.last_seen, a.created_at) desc nulls last
      limit 200) u), '[]'::jsonb));
end $$;

create or replace function public.admin_bans() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  return jsonb_build_object('bans', coalesce((
    select jsonb_agg(to_jsonb(b) order by b.created_at desc) from bans b
    where b.until is null or b.until > now()), '[]'::jsonb));
end $$;

create or replace function public.admin_ban(p_user uuid, p_reason text, p_hours int, p_ip boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text; v_name text; x uuid;
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if exists (select 1 from admins where user_id = p_user) then return jsonb_build_object('error', '不能封禁管理员'); end if;
  select ip into v_ip from allowed_users where user_id = p_user;
  select name into v_name from wallets where user_id = p_user;
  insert into bans(user_id, ip, name, reason, until)
  values (p_user, case when p_ip then v_ip end, coalesce(v_name, '玩家'), left(nullif(btrim(coalesce(p_reason, '')), ''), 100),
          case when p_hours is null or p_hours <= 0 then null else now() + make_interval(hours => p_hours) end);
  -- 重置名字（原名字保存在封禁记录里）
  update wallets set name = '玩家' || upper(left(replace(p_user::text, '-', ''), 6)), name_reset = true where user_id = p_user;
  -- 把被封的人踢出房间（封 IP 时，同 IP 的其他设备也一起）
  perform _leave_all(p_user);
  if p_ip and v_ip is not null then
    for x in select user_id from allowed_users where ip = v_ip and user_id <> p_user loop
      perform _leave_all(x);
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'ip', case when p_ip then v_ip end);
end $$;

create or replace function public.admin_unban(p_ban bigint default null, p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text; n int;
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_ban is not null then
    delete from bans where id = p_ban;
  else
    select ip into v_ip from allowed_users where user_id = p_user;
    delete from bans where user_id = p_user or (v_ip is not null and ip = v_ip);
  end if;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'removed', n);
end $$;

-- ========== 数据管理（不用写 SQL 的表格界面） ==========
-- 允许在页面上修改的列和类型
create or replace function public._admin_cols(p_table text) returns jsonb
language sql immutable as $$
  select (case p_table
    when 'wallets' then '{"name":"text","beans":"int","last_claim":"date"}'
    when 'rooms' then '{"name":"text","bean_rate":"int"}'
    when 'players' then '{"name":"text","score":"int"}'
    when 'messages' then '{"text":"text"}'
    when 'bans' then '{"reason":"text","until":"timestamptz"}'
    when 'allowed_users' then '{}'
  end)::jsonb
$$;

create or replace function public.admin_table(p_table text, p_q text default null, p_offset int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q text := '%' || coalesce(btrim(p_q), '') || '%'; rows jsonb; total int; off int := greatest(coalesce(p_offset, 0), 0);
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_table = 'wallets' then
    select count(*) into total from wallets w where coalesce(w.name, '') ilike q or w.user_id::text ilike q;
    select jsonb_agg(x) into rows from (
      select w.user_id::text as key, coalesce(w.name, '玩家') as name, w.beans, w.last_claim, w.updated_at
      from wallets w where coalesce(w.name, '') ilike q or w.user_id::text ilike q
      order by w.beans desc, w.updated_at desc limit 50 offset off) x;
  elsif p_table = 'rooms' then
    select count(*) into total from rooms r where r.name ilike q;
    select jsonb_agg(x) into rows from (
      select r.id::text as key, r.name, r.status, r.decks, r.bean_rate, r.round,
             (select count(*) from players p where p.room_id = r.id) as player_count, r.updated_at
      from rooms r where r.name ilike q order by r.updated_at desc limit 50 offset off) x;
  elsif p_table = 'players' then
    select count(*) into total from players p join rooms r on r.id = p.room_id where p.name ilike q or r.name ilike q;
    select jsonb_agg(x) into rows from (
      select p.room_id::text || ':' || p.user_id::text as key, p.name, r.name as room, p.seat, p.score, p.card_count, p.joined_at
      from players p join rooms r on r.id = p.room_id where p.name ilike q or r.name ilike q
      order by r.updated_at desc, p.seat limit 50 offset off) x;
  elsif p_table = 'messages' then
    select count(*) into total from messages m where m.text ilike q or m.name ilike q;
    select jsonb_agg(x) into rows from (
      select m.id::text as key, m.created_at, r.name as room, m.name, m.text
      from messages m join rooms r on r.id = m.room_id where m.text ilike q or m.name ilike q
      order by m.id desc limit 50 offset off) x;
  elsif p_table = 'bans' then
    select count(*) into total from bans b where coalesce(b.name, '') ilike q or coalesce(b.reason, '') ilike q or coalesce(b.ip, '') ilike q;
    select jsonb_agg(x) into rows from (
      select b.id::text as key, coalesce(b.name, '玩家') as name, b.reason, b.ip, b.until, b.created_at,
             (b.until is null or b.until > now()) as active
      from bans b where coalesce(b.name, '') ilike q or coalesce(b.reason, '') ilike q or coalesce(b.ip, '') ilike q
      order by b.created_at desc limit 50 offset off) x;
  elsif p_table = 'allowed_users' then
    select count(*) into total from allowed_users a left join wallets w on w.user_id = a.user_id
      where coalesce(w.name, '') ilike q or coalesce(a.ip, '') ilike q or a.user_id::text ilike q;
    select jsonb_agg(x) into rows from (
      select a.user_id::text as key, coalesce(w.name, '玩家') as name, a.ip, a.last_seen, a.created_at,
             exists (select 1 from admins ad where ad.user_id = a.user_id) as is_admin
      from allowed_users a left join wallets w on w.user_id = a.user_id
      where coalesce(w.name, '') ilike q or coalesce(a.ip, '') ilike q or a.user_id::text ilike q
      order by a.last_seen desc nulls last limit 50 offset off) x;
  else
    return jsonb_build_object('error', '没有这个表');
  end if;
  return jsonb_build_object('rows', coalesce(rows, '[]'::jsonb), 'total', total);
end $$;

create or replace function public.admin_edit(p_table text, p_key text, p_col text, p_val text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare typ text := _admin_cols(p_table)->>p_col; v text := nullif(btrim(coalesce(p_val, '')), ''); n int; rid uuid;
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if typ is null then return jsonb_build_object('error', '这一列不能修改'); end if;
  if v is null and p_col in ('name', 'text', 'beans', 'bean_rate', 'score') then return jsonb_build_object('error', '不能为空'); end if;
  begin
    if p_col = 'beans' and v::int < 0 then return jsonb_build_object('error', '欢乐豆不能是负数'); end if;
    if p_col = 'bean_rate' and (v::int < 1 or v::int > 10000) then return jsonb_build_object('error', '每分欢乐豆需要在 1 到 10000 之间'); end if;
    if p_table = 'players' then
      execute format('update players set %I = $1::%s where room_id = $2::uuid and user_id = $3::uuid', p_col, typ)
        using v, split_part(p_key, ':', 1), split_part(p_key, ':', 2);
      get diagnostics n = row_count;
      perform _touch(split_part(p_key, ':', 1)::uuid);
    else
      execute format('update %I set %I = $1::%s where %I = $2::%s', p_table, p_col, typ,
        case p_table when 'wallets' then 'user_id' else 'id' end,
        case p_table when 'wallets' then 'uuid' when 'rooms' then 'uuid' else 'bigint' end)
        using v, p_key;
      get diagnostics n = row_count;
      if p_table = 'rooms' then perform _touch(p_key::uuid); end if;
    end if;
  exception when others then
    return jsonb_build_object('error', case when sqlstate in ('22P02', '22007', '22008', '22003')
      then '格式不对，请检查输入（数字只能填整数，日期像 2026-01-31）' else sqlerrm end);
  end;
  if n = 0 then return jsonb_build_object('error', '这条记录已经不存在了'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_delete(p_table text, p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  begin
    if p_table = 'wallets' then delete from wallets where user_id = p_key::uuid;
    elsif p_table = 'rooms' then delete from rooms where id = p_key::uuid;
    elsif p_table = 'players' then
      perform _leave(split_part(p_key, ':', 1)::uuid, split_part(p_key, ':', 2)::uuid); n := 1;
    elsif p_table = 'messages' then delete from messages where id = p_key::bigint;
    elsif p_table = 'bans' then delete from bans where id = p_key::bigint;
    elsif p_table = 'allowed_users' then
      if exists (select 1 from admins where user_id = p_key::uuid) then return jsonb_build_object('error', '不能撤销管理员的授权'); end if;
      delete from allowed_users where user_id = p_key::uuid;
    else
      return jsonb_build_object('error', '没有这个表');
    end if;
    if n = 0 then get diagnostics n = row_count; end if;
  exception when others then
    return jsonb_build_object('error', sqlerrm);
  end;
  return jsonb_build_object('ok', true, 'deleted', n);
end $$;

-- 发/扣欢乐豆；p_user 为空表示所有玩家
create or replace function public.admin_add_beans(p_user uuid, p_delta int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_delta is null or p_delta = 0 then return jsonb_build_object('error', '数量不能是 0'); end if;
  if abs(p_delta) > 100000000 then return jsonb_build_object('error', '数量太大了'); end if;
  update wallets set beans = greatest(0, beans + p_delta), updated_at = now()
  where p_user is null or user_id = p_user;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'count', n);
end $$;

-- 管理员 SQL 控制台：以数据库所有者身份执行，SELECT 最多返回 500 行
create or replace function public.admin_sql(p_sql text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q text; res jsonb; n bigint;
begin
  if not _is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  q := regexp_replace(btrim(coalesce(p_sql, '')), ';\s*$', '');
  if q = '' then return jsonb_build_object('error', 'SQL 为空'); end if;
  begin
    if q ~* '^\s*(select|with|values|table)\M' then
      execute format('select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (select * from (%s) s limit 500) t', q) into res;
      return jsonb_build_object('rows', res);
    end if;
    execute q;
    get diagnostics n = row_count;
    return jsonb_build_object('message', '执行成功，影响 ' || n || ' 行');
  exception when others then
    return jsonb_build_object('error', sqlerrm);
  end;
end $$;

-- 前端可调用的函数；内部函数不允许前端直接调用
grant execute on all functions in schema public to anon, authenticated;
revoke execute on function public._deal(uuid), public._abort(uuid, text), public._leave(uuid, uuid),
  public._leave_all(uuid), public._finish(uuid, int), public._touch(uuid),
  public._hash(text), public.set_access_key(text), public.add_admin(uuid), public._wallet(uuid, text), public._req_ip()
  from public, anon, authenticated;

-- 最后设置访问密钥和管理员（换成你自己的）：
-- select public.set_access_key('访问密钥');
-- select public.add_admin('你的 UID');
