-- 斗地主 Supabase 初始化脚本
-- 在 Supabase 控制台 SQL Editor 中整段运行即可（可重复运行，会清空旧的房间数据）

drop table if exists public.room_secrets cascade;
drop table if exists public.hands cascade;
drop table if exists public.players cascade;
drop table if exists public.rooms cascade;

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

create table public.room_secrets (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  bottom int[]
);

-- ========== 权限：所有人可读房间和玩家，手牌只能看自己的，写操作全部走函数 ==========
alter table public.rooms enable row level security;
alter table public.players enable row level security;
alter table public.hands enable row level security;
alter table public.room_secrets enable row level security;

create policy rooms_read on public.rooms for select using (true);
create policy players_read on public.players for select using (true);
create policy hands_read_own on public.hands for select using (user_id = auth.uid());

grant usage on schema public to anon, authenticated;
grant select on public.rooms, public.players, public.hands to anon, authenticated;
revoke insert, update, delete on public.rooms, public.players, public.hands, public.room_secrets from anon, authenticated;
revoke select on public.room_secrets from anon, authenticated;

-- ========== 实时推送 ==========
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'rooms') then
    alter publication supabase_realtime add table public.rooms;
  end if;
end $$;

-- ========== 工具函数 ==========
create or replace function public.card_rank(c int) returns int
language sql immutable as $$
  select case when c % 54 = 52 then 16 when c % 54 = 53 then 17 else (c % 54) / 4 + 3 end
$$;

create or replace function public._uid() returns uuid
language plpgsql stable as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception '请先登录'; end if;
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
  r int := (c->>'r')::int;
  n int := coalesce((c->>'n')::int, 1);
  ok boolean := false;
begin
  if total = 0 or t is null then return null; end if;
  foreach x in array cards loop
    if x < 0 or x >= 54 * decks then return null; end if;
    cnt[public.card_rank(x)] := cnt[public.card_rank(x)] + 1;
  end loop;

  if t = 'rocket' then
    ok := (decks = 1 and total = 2 and cnt[16] = 1 and cnt[17] = 1)
       or (decks = 2 and total = 4 and cnt[16] = 2 and cnt[17] = 2);
    if ok then return jsonb_build_object('t', 'rocket', 'r', 17, 'n', 1, 'len', total); end if;
    return null;
  end if;

  if r is null or r < 3 or r > 17 then return null; end if;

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

create or replace function public._beats(a jsonb, b jsonb) returns boolean
language plpgsql immutable as $$
begin
  if b is null then return true; end if;
  if a->>'t' = 'rocket' then return true; end if;
  if b->>'t' = 'rocket' then return false; end if;
  if a->>'t' = 'bomb' then
    if b->>'t' <> 'bomb' then return true; end if;
    return (a->>'len')::int > (b->>'len')::int
        or ((a->>'len')::int = (b->>'len')::int and (a->>'r')::int > (b->>'r')::int);
  end if;
  if b->>'t' = 'bomb' then return false; end if;
  return a->>'t' = b->>'t' and (a->>'n')::int = (b->>'n')::int
     and (a->>'len')::int = (b->>'len')::int and (a->>'r')::int > (b->>'r')::int;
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

  delete from hands where room_id = rid;
  update rooms set status = 'finished', turn_seat = null, multiplier = mult,
    result = jsonb_build_object('winner', case when lwin then 'landlord' else 'farmers' end,
      'winner_seat', winner, 'spring', spring, 'multiplier', mult, 'unit', unit,
      'delta', deltas, 'hands', coalesce(reveal, '{}'::jsonb)),
    ver = ver + 1, updated_at = now()
  where id = rid;
end $$;

-- ========== 对外调用的函数（RPC） ==========
create or replace function public.create_room(p_name text, p_room_name text, p_mode text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := _uid(); rid uuid; nm text := _clean_name(p_name); multi boolean := p_mode = 'multi';
begin
  perform _leave_all(uid);
  delete from rooms where updated_at < now() - interval '6 hours';
  insert into rooms(name, host, decks, min_players, max_players)
  values (coalesce(nullif(left(btrim(coalesce(p_room_name, '')), 20), ''), nm || '的房间'), uid,
          case when multi then 2 else 1 end, case when multi then 4 else 3 end, case when multi then 6 else 3 end)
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
  select count(*) into n from players where room_id = p_room;
  if n >= r.max_players then raise exception '房间已满'; end if;
  select min(g) into s from generate_series(0, r.max_players - 1) g
    where g not in (select seat from players where room_id = p_room);
  insert into players(room_id, user_id, seat, name) values (p_room, uid, s, _clean_name(p_name));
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
  for x in update players set name = _clean_name(p_name) where user_id = uid returning room_id loop
    perform _touch(x);
  end loop;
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
  if r.last_play is not null and (r.last_play->>'seat')::int <> me and not _beats(p, r.last_play) then
    raise exception '管不上';
  end if;

  select count(*) into n from players where room_id = p_room;
  newhand := coalesce(array(select c from unnest(hand) c where c <> all (p_cards)), '{}');
  update hands set cards = newhand where room_id = p_room and user_id = uid;
  p := p || jsonb_build_object('seat', me, 'cards', to_jsonb(p_cards));
  mult := r.multiplier * case when p->>'t' in ('bomb', 'rocket') then 2 else 1 end;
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
declare uid uuid := auth.uid();
begin
  return jsonb_build_object(
    'room', (select to_jsonb(r) from rooms r where r.id = p_room),
    'players', coalesce((select jsonb_agg(to_jsonb(p) order by p.seat) from players p where p.room_id = p_room), '[]'::jsonb),
    'hand', (select to_jsonb(h.cards) from hands h where h.room_id = p_room and h.user_id = uid)
  );
end $$;

-- 前端可调用的函数；内部函数不允许前端直接调用
grant execute on all functions in schema public to anon, authenticated;
revoke execute on function public._deal(uuid), public._abort(uuid, text), public._leave(uuid, uuid),
  public._leave_all(uuid), public._finish(uuid, int), public._touch(uuid) from public, anon, authenticated;
