-- 小游戏合集（斗地主 + 狼人杀）Supabase 初始化脚本
-- 在 Supabase 控制台 SQL Editor 中整段运行即可（可重复运行：进行中的房间、账号、欢乐豆、封禁、管理员都会保留）
-- 命名：hub_ 是几个游戏共用的（账号、欢乐豆、封禁、管理员、设置），ddz_ 是斗地主，lls_ 是狼人杀，spy_ 是谁是卧底

-- 以后给已有的表加列：create table 里加上之后，还要在表后面写一句 alter table ... add column if not exists（带默认值），
-- 因为表已经存在时 create table if not exists 什么都不做

-- ========== 升级：旧表改名（保留数据），删掉没有前缀的旧房间表和旧函数 ==========
do $$
declare t text[]; f record;
begin
  foreach t slice 1 in array array[
    ['app_config', 'hub_config'], ['allowed_users', 'hub_allowed_users'], ['admins', 'hub_admins'],
    ['bans', 'hub_bans'], ['auth_failures', 'hub_auth_failures'], ['wallets', 'hub_wallets']] loop
    if to_regclass('public.' || t[1]) is not null and to_regclass('public.' || t[2]) is null then
      execute format('alter table public.%I rename to %I', t[1], t[2]);
    end if;
  end loop;
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = any (array['_uid', '_allowed', '_ban_msg', '_clean_name', '_hash', '_is_admin', '_req_ip', '_wallet', '_name_for', '_name_locked', '_admin_cols', 'access_status', 'add_admin', 'admin_add_admin', 'admin_add_beans', 'admin_admins', 'admin_ban', 'admin_bans', 'admin_cleanup', 'admin_delete', 'admin_edit', 'admin_overview', 'admin_remove_admin', 'admin_revoke_access', 'admin_set_access_key', 'admin_set_account_locks', 'admin_set_announcement', 'admin_set_room_lock', 'admin_sql', 'admin_table', 'admin_unban', 'admin_users', 'am_admin', 'bean_rank', 'claim_beans', 'get_announcement', 'has_access', 'my_wallet', 'room_lock', 'set_access_key', 'set_name', 'verify_access', '_abort', '_beats', '_deal', '_finish', '_is_special', '_leave', '_leave_all', '_norm_play', '_power', '_touch', 'admin_custom_play', 'admin_room_action', 'bid', 'card_rank', 'create_room', 'get_state', 'join_room', 'kick_player', 'leave_room', 'leave_spectate', 'pass_turn', 'play_cards', 'send_message', 'set_bean_rate', 'set_special', 'spectate_room', 'start_game']) loop
    execute 'drop function if exists ' || f.sig || ' cascade';
  end loop;
end $$;
drop table if exists public.spectators cascade;
drop table if exists public.messages cascade;
drop table if exists public.room_secrets cascade;
drop table if exists public.hands cascade;
drop table if exists public.players cascade;
drop table if exists public.rooms cascade;


-- ========== 访问控制（密钥只存哈希；重复运行脚本不会清掉） ==========
create table if not exists public.hub_config (
  id int primary key default 1 check (id = 1),
  salt text not null default md5(random()::text || clock_timestamp()::text),
  access_hash text
);
alter table public.hub_config drop column if exists admin_hash;
-- 全站公告（重复运行脚本不会清掉）
alter table public.hub_config add column if not exists announcement text;
alter table public.hub_config add column if not exists announcement_at timestamptz;
alter table public.hub_config add column if not exists rooms_locked boolean not null default false; -- 管理员暂停创建房间
alter table public.hub_config add column if not exists rooms_lock_msg text;
alter table public.hub_config add column if not exists names_locked boolean not null default false;   -- 禁止改名（管理员除外）
alter table public.hub_config add column if not exists signups_locked boolean not null default false; -- 禁止注册新号（管理员除外）
insert into public.hub_config(id) values (1) on conflict (id) do nothing;
-- 新号要管理员同意才能进。第一次加上时直接打开；以前「禁止注册新号」的也改成要同意，反正没同意都进不来
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'hub_config' and column_name = 'signups_review') then
    alter table public.hub_config add column signups_review boolean not null default true;
    update public.hub_config set signups_locked = false;
  end if;
end $$;
create table if not exists public.hub_signups (  -- 注册申请：同意后删掉，拒绝的留着
  user_id uuid primary key,
  name text not null,
  note text,                                    -- 申请人写给管理员的话
  ip text,
  rejected boolean not null default false,
  at timestamptz not null default now()
);
alter table public.hub_signups enable row level security;
revoke all on public.hub_signups from anon, authenticated;
create table if not exists public.hub_allowed_users (
  user_id uuid primary key,
  created_at timestamptz not null default now()
);
-- 管理员名单（按 UID，重复运行脚本不会清掉）
create table if not exists public.hub_admins (
  user_id uuid primary key,
  created_at timestamptz not null default now()
);
alter table public.hub_admins enable row level security;
alter table public.hub_allowed_users add column if not exists ip text;
alter table public.hub_allowed_users add column if not exists last_seen timestamptz;
-- 封禁（重复运行脚本不会清掉）
create table if not exists public.hub_bans (
  id bigserial primary key,
  user_id uuid,
  ip text,
  name text,
  reason text,
  until timestamptz,                -- 为空表示永久
  created_at timestamptz not null default now()
);
create index if not exists bans_user_idx on public.hub_bans(user_id);
create index if not exists bans_ip_idx on public.hub_bans(ip);
create table if not exists public.hub_auth_failures (
  id bigserial primary key,
  user_id uuid,
  kind text not null,
  at timestamptz not null default now()
);
alter table public.hub_config enable row level security;
alter table public.hub_allowed_users enable row level security;
alter table public.hub_auth_failures enable row level security;
alter table public.hub_bans enable row level security;
revoke all on public.hub_config, public.hub_allowed_users, public.hub_auth_failures, public.hub_bans, public.hub_admins from anon, authenticated;

-- 账号同步：别的设备输入同步码后，device_id（那台设备自己的登录 ID）就代表 user_id 这个账号
create table if not exists public.hub_links (
  device_id uuid primary key,
  user_id uuid not null,
  created_at timestamptz not null default now()
);
create index if not exists links_user_idx on public.hub_links(user_id);
-- 同步码：每个账号同时只有一个，用一次就删，10 分钟过期，只存哈希
create table if not exists public.hub_sync_codes (
  user_id uuid primary key,
  code_hash text not null unique,
  expires_at timestamptz not null
);
alter table public.hub_links enable row level security;
alter table public.hub_sync_codes enable row level security;
revoke all on public.hub_links, public.hub_sync_codes from anon, authenticated;

-- 成就：hub_stats 是累计次数，达到条件就记一条 hub_achievements；title 是名字旁边戴的称号
create table if not exists public.hub_stats (
  user_id uuid primary key,
  s jsonb not null default '{}',
  title text,
  title_set boolean not null default false  -- 自己选过称号（包括选了不戴），就不再自动戴
);
create table if not exists public.hub_achievements (
  user_id uuid not null,
  key text not null,
  at timestamptz not null default now(),
  seen boolean not null default false,
  primary key (user_id, key)
);
alter table public.hub_stats enable row level security;
alter table public.hub_achievements enable row level security;
revoke all on public.hub_stats, public.hub_achievements from anon, authenticated;
-- 78 和它的成就去掉了
update public.hub_stats set title = null where title = 'se78';
delete from public.hub_achievements where key = 'se78';

-- 当前是哪个账号（所有地方都用它认人，不要直接用 auth.uid()）
create or replace function public._hub_me() returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce((select user_id from hub_links where device_id = auth.uid()), auth.uid())
$$;

create or replace function public._hub_hash(k text) returns text
language sql stable security definer set search_path = public as $$
  select encode(sha256(convert_to((select salt from hub_config where id = 1) || coalesce(k, ''), 'UTF8')), 'hex')
$$;

-- 请求者的 IP（Supabase 会把请求头传进来）
create or replace function public._hub_req_ip() returns text
language plpgsql stable as $$
declare h json;
begin
  h := nullif(current_setting('request.headers', true), '')::json;
  if h is null then return null; end if;
  return nullif(btrim(coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), h->>'x-real-ip')), '');
exception when others then
  return null;
end $$;

-- 当前用户正在生效的封禁（没有就是一行空的；管理员不受封禁影响）
create or replace function public._hub_my_ban() returns public.hub_bans
language sql stable security definer set search_path = public as $$
  select b.* from hub_bans b
  where (b.user_id in (public._hub_me(), auth.uid()) or b.ip = public._hub_req_ip())
    and (b.until is null or b.until > now())
    and not exists (select 1 from hub_admins where user_id = public._hub_me())
  order by b.until desc nulls first limit 1
$$;

-- 被封返回提示文字，没被封返回 null
create or replace function public._hub_ban_msg() returns text
language plpgsql stable security definer set search_path = public as $$
declare b hub_bans := public._hub_my_ban();
begin
  if b.id is null then return null; end if;
  return '你已被封禁' || coalesce('，原因：' || nullif(b.reason, ''), '')
    || case when b.until is null then '（永久）'
            else '，解封时间：' || to_char(b.until at time zone 'America/Los_Angeles', 'MM-DD HH24:MI') end;
end $$;

create or replace function public._hub_allowed() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from hub_allowed_users where user_id = public._hub_me()) and public._hub_ban_msg() is null
$$;

-- 欢乐豆钱包（重复运行脚本不会清掉）
create table if not exists public.hub_wallets (
  user_id uuid primary key,
  name text,
  beans int not null default 10000,
  last_claim date,
  updated_at timestamptz not null default now()
);
alter table public.hub_wallets alter column beans set default 10000;
alter table public.hub_config add column if not exists beans_10k_done boolean not null default false;
-- 一次性：低于 10000 豆的账户补到 10000（只执行一次，之后重复运行脚本不会再补）
do $$ begin
  if not (select beans_10k_done from public.hub_config where id = 1) then
    update public.hub_wallets set beans = 10000, updated_at = now() where beans < 10000;
    update public.hub_config set beans_10k_done = true where id = 1;
  end if;
end $$;
alter table public.hub_wallets add column if not exists name_reset boolean not null default false; -- 名字被管理员重置过，等本人下次上线同步
alter table public.hub_wallets add column if not exists relief_at timestamptz; -- 上次领救济金的时间
alter table public.hub_wallets enable row level security;
revoke all on public.hub_wallets from anon, authenticated;

-- 禁止改名开着、而且这个人已经有名字（管理员不受限）
create or replace function public._hub_name_locked(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select names_locked from hub_config where id = 1), false)
     and not exists (select 1 from hub_admins where user_id = u)
     and exists (select 1 from hub_wallets where user_id = u and nullif(btrim(coalesce(name, '')), '') is not null)
$$;
-- 在房间里用的名字：禁止改名时一律用已经登记的名字
create or replace function public._hub_name_for(u uuid, p text) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  -- 名字以账号登记的为准（一个账号可能在几台设备上），第一次来的人才用传进来的名字
  return coalesce((select name from hub_wallets where user_id = u), public._hub_clean_name(p));
end $$;

create or replace function public._hub_wallet(u uuid, nm text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into hub_wallets(user_id, name) values (u, nm)
  on conflict (user_id) do update set
    name = case when hub_wallets.name_reset or public._hub_name_locked(u) then hub_wallets.name else coalesce(excluded.name, hub_wallets.name) end;
end $$;

-- ========== 表 ==========
create table if not exists public.ddz_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  host uuid not null,
  decks int not null default 1,             -- 1 / 2 副牌；14 = 娱乐模式（每局随机玩法，不翻倍，房主决定算不算欢乐豆）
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
  bean_rate int not null default 500,         -- 每分多少欢乐豆；娱乐模式里 0 = 这个房间不算豆
  allow_special boolean not null default true, -- 是否允许 67、6767、AK47 等特殊牌
  result jsonb,
  message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.ddz_rooms alter column bean_rate set default 500;
-- 上一版的每分豆数会跟着资产自动变，现在改回固定的：没开局的房间回到 500，正在打的保持这局的数
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ddz_rooms' and column_name = 'rate_auto') then
    drop trigger if exists ddz_sync_rate on public.ddz_rooms;
    update public.ddz_rooms set bean_rate = 500 where rate_auto and bean_rate > 0 and status in ('waiting', 'finished');
    update public.ddz_rooms set bean_rate = play_rate where play_rate > 0 and status in ('bidding', 'playing');
    alter table public.ddz_rooms drop column rate_auto, drop column play_rate;
  end if;
end $$;
drop function if exists public._ddz_sync_rate();
alter table public.ddz_rooms add column if not exists timer boolean not null default false; -- 出牌倒计时：20 秒没动就自动不要
alter table public.ddz_rooms alter column timer set default true; -- 已经开着的房间先不开，新房间默认开
alter table public.ddz_rooms add column if not exists turn_at timestamptz not null default now(); -- 轮到现在这个人是从什么时候开始的
alter table public.ddz_rooms add column if not exists fun text; -- 娱乐模式这一局的玩法，见 _ddz_deal
alter table public.ddz_rooms add column if not exists wild int; -- 「万能牌」这一局哪个点数是万能牌
alter table public.ddz_rooms add column if not exists fx jsonb; -- 「技能牌」「赢家送礼」最近一次谁对谁做了什么，只用来放动画
alter table public.ddz_rooms add column if not exists taboo text; -- 「禁牌令」这一局不准出哪类牌，见 _ddz_kind
-- 旧版的「禁牌令」是一轮换一次，还可能禁单张：没打完的局改成整局禁对子，免得卡住
update public.ddz_rooms set taboo = 'pair' where fun = 'taboo' and status in ('bidding', 'playing') and coalesce(taboo, 'single') = 'single';
drop function if exists public._ddz_roll_taboo(uuid, int);
alter table public.ddz_rooms add column if not exists gift boolean not null default false; -- 「赢家送礼」现在轮到的人能不能先塞一张牌给别人

create table if not exists public.ddz_players (
  room_id uuid not null references public.ddz_rooms(id) on delete cascade,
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
create index if not exists players_user_idx on public.ddz_players(user_id);
alter table public.ddz_players add column if not exists bot boolean not null default false; -- 机器人，user_id 是随便生成的

create table if not exists public.ddz_hands (
  room_id uuid not null,
  user_id uuid not null,
  cards int[] not null,
  primary key (room_id, user_id),
  foreign key (room_id, user_id) references public.ddz_players(room_id, user_id) on delete cascade
);

-- 观战者（只看不打，看不到任何人的手牌）
create table if not exists public.ddz_spectators (
  room_id uuid not null references public.ddz_rooms(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.ddz_messages (
  id bigserial primary key,
  room_id uuid not null references public.ddz_rooms(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  text text not null,
  spectator boolean not null default false,
  photo boolean not null default false, -- 管理员发的照片，内容在 ddz_photos
  created_at timestamptz not null default now()
);
alter table public.ddz_messages add column if not exists photo boolean not null default false;
alter table public.ddz_messages add column if not exists bub text; -- 发的时候戴着哪个聊天气泡
create index if not exists messages_room_idx on public.ddz_messages(room_id, id);

-- 照片内容单独放，实时推送只带消息本身，不带大图
create table if not exists public.ddz_photos (
  message_id bigint primary key references public.ddz_messages(id) on delete cascade,
  room_id uuid not null references public.ddz_rooms(id) on delete cascade,
  data text not null
);
create index if not exists photos_room_idx on public.ddz_photos(room_id, message_id);

create table if not exists public.ddz_room_secrets (
  room_id uuid primary key references public.ddz_rooms(id) on delete cascade,
  bottom int[]
);
alter table public.ddz_room_secrets add column if not exists seen int[];     -- 这一局已经打出来的牌，机器人记牌用

alter table public.ddz_room_secrets add column if not exists pile int[]; -- 娱乐模式「不要就摸牌」剩下的牌
alter table public.ddz_room_secrets add column if not exists mole int;      -- 「暗地主」的座位，只有他自己和地主知道
alter table public.ddz_room_secrets add column if not exists skills jsonb;  -- 「技能牌」每个座位的技能 {"0": {"k": "peek", "used": false}}
alter table public.ddz_room_secrets add column if not exists skip int;      -- 被「定身术」定住、下一次要跳过的座位
alter table public.ddz_room_secrets add column if not exists giveup int[]; -- 想投降的农民座位，只告诉农民

-- ========== 权限：所有人可读房间和玩家，手牌只能看自己的，写操作全部走函数 ==========
alter table public.ddz_rooms enable row level security;
alter table public.ddz_players enable row level security;
alter table public.ddz_hands enable row level security;
alter table public.ddz_room_secrets enable row level security;

drop policy if exists rooms_read on public.ddz_rooms;
create policy rooms_read on public.ddz_rooms for select using (public._hub_allowed());
drop policy if exists players_read on public.ddz_players;
create policy players_read on public.ddz_players for select using (public._hub_allowed());
drop policy if exists hands_read_own on public.ddz_hands;
create policy hands_read_own on public.ddz_hands for select using (user_id = public._hub_me());
alter table public.ddz_messages enable row level security;
drop policy if exists messages_read on public.ddz_messages;
create policy messages_read on public.ddz_messages for select using (public._hub_allowed());
alter table public.ddz_photos enable row level security;
revoke all on public.ddz_photos from anon, authenticated;
alter table public.ddz_spectators enable row level security;
revoke all on public.ddz_spectators from anon, authenticated;

grant usage on schema public to anon, authenticated;
grant select on public.ddz_rooms, public.ddz_players, public.ddz_hands, public.ddz_messages to anon, authenticated;
revoke insert, update, delete on public.ddz_messages from anon, authenticated;
revoke insert, update, delete on public.ddz_rooms, public.ddz_players, public.ddz_hands, public.ddz_room_secrets from anon, authenticated;
revoke select on public.ddz_room_secrets from anon, authenticated;

-- ========== 实时推送 ==========
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ddz_rooms') then
    alter publication supabase_realtime add table public.ddz_rooms;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'ddz_messages') then
    alter publication supabase_realtime add table public.ddz_messages;
  end if;
end $$;

-- ========== 成就 ==========
-- tier：1 铜 2 银 3 金 4 传说
create or replace function public._hub_ach_list() returns table(k text, name text, descr text, stat text, need int, tier int, ord int)
language sql immutable as $$
  select x.k, x.name, x.descr, x.stat, x.need, x.tier, x.ord from (values
    ('win1',    '初出茅庐',      '赢 1 局斗地主',              'win', 1, 1, 1),
    ('win30',   '牌桌老手',      '赢 30 局斗地主',             'win', 30, 2, 2),
    ('win100',  '斗地主之王',    '赢 100 局斗地主',            'win', 100, 4, 3),
    ('streak',  '势不可挡',      '连赢 5 局',                  'streak', 5, 3, 4),
    ('lstreak', '越挫越勇',      '连输 5 局',                  'lstreak', 5, 1, 5),
    ('lordwin', '地主老财',      '当地主赢 20 局',             'lord_win', 20, 2, 6),
    ('lordlose','地主家没余粮',  '当地主输 10 局',             'lord_lose', 10, 1, 7),
    ('bomb',    '炸弹狂魔',      '普通模式打出 30 个炸弹',     'bomb', 30, 2, 8),
    ('rocket',  '王炸专业户',    '普通模式打出 10 次王炸',     'rocket', 10, 3, 9),
    ('six7',    '67 传人',       '普通模式打出 67 次 67',      'six7', 67, 3, 10),
    ('six7max', '终极 SIX SEVEN','普通模式打出一次 67676767',  'six7max', 1, 4, 11),
    ('ak',      '枪王',          '普通模式打出 20 次 AK47',    'ak', 20, 2, 13),
    ('spring',  '春风得意',      '让对手 3 次春天',            'spring', 3, 2, 14),
    ('sprung',  '春天受害者',    '被春天 3 次',                'sprung', 3, 1, 15),
    ('pass',    '不要之王',      '普通模式说 500 次不要',      'pass', 500, 2, 16),
    ('cap64',   '六十四倍人生',  '赢下一局 64 倍',             'cap64', 1, 3, 17),
    ('rich',    '百万富翁',      '资产达到 1,000,000 豆',      'rich', 1, 3, 18),
    ('broke',   '倾家荡产',      '把欢乐豆输到 0',             'broke', 1, 1, 19),
    ('fun',     '乐子人',        '打 20 局娱乐模式',           'fun', 20, 2, 20),
    ('mole',    '潜伏大师',      '当暗地主赢 3 局',            'mole_win', 3, 3, 21),
    ('skill',   '技能大师',      '用 10 次技能牌',             'skill', 10, 2, 22),
    ('lls',     '天黑请闭眼',    '玩 10 局狼人杀',             'lls_play', 10, 1, 23),
    ('good',    '好人卡',        '当好人赢 10 局狼人杀',       'lls_good', 10, 2, 24),
    ('wolf',    '狼王',          '当狼人赢 10 局狼人杀',       'lls_wolf', 10, 3, 25),
    ('bomb200', '拆迁队长',      '普通模式打出 200 个炸弹',    'bomb', 200, 3, 26),
    ('six7king','67 教主',       '普通模式打出 670 次 67',     'six7', 670, 4, 27),
    ('rich10',  '千万富翁',      '资产达到 10,000,000 豆',     'rich10', 1, 4, 28),
    ('fun100',  '快乐星球',      '打 100 局娱乐模式',          'fun', 100, 3, 29),
    ('lls50',   '月下常客',      '玩 50 局狼人杀',             'lls_play', 50, 3, 30),
    ('spy',     '话里有话',      '玩 10 局谁是卧底',           'spy_play', 10, 1, 31),
    ('spyciv',  '火眼金睛',      '当平民赢 10 局谁是卧底',     'spy_win_civ', 10, 2, 32),
    ('spywin',  '深藏不露',      '当卧底赢 5 局谁是卧底',      'spy_win_spy', 5, 3, 33),
    ('spyblank','无中生有',      '当白板赢 1 局谁是卧底',      'spy_win_blank', 1, 3, 34),
    ('shop5',   '剁手党',        '在商店买 5 件东西',          'shop', 5, 2, 41),
    ('lux',     '挥金如土',      '买下一件 1,000,000 豆以上的东西', 'lux', 1, 4, 42)
  ) x(k, name, descr, stat, need, tier, ord)
$$;
-- 累计次数加上 inc 里的数，reset 里的清零；达到条件就发成就
create or replace function public._hub_stat(u uuid, inc jsonb, reset text[] default '{}') returns void
language plpgsql security definer set search_path = public as $$
declare cur jsonb; e record; got text;
begin
  insert into hub_stats(user_id) values (u) on conflict do nothing;
  select s - reset into cur from hub_stats where user_id = u for update;
  for e in select key, value::int as v from jsonb_each_text(inc) loop
    cur := cur || jsonb_build_object(e.key, coalesce((cur->>e.key)::int, 0) + e.v);
  end loop;
  update hub_stats set s = cur where user_id = u;
  with n as (insert into hub_achievements(user_id, key)
      select u, a.k from _hub_ach_list() a where inc ? a.stat and (cur->>a.stat)::int >= a.need
      on conflict do nothing returning key)
  select a.k into got from n join _hub_ach_list() a on a.k = n.key order by a.tier desc limit 1;
  if got is not null then
    update hub_stats set title = got where user_id = u and title is null and not title_set; -- 第一个成就自动戴上
  end if;
end $$;
-- 两个富翁成就：欢乐豆一变就看，签到、赢豆、管理员发豆都算
create or replace function public._hub_rich() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.beans >= 1000000 and not exists (select 1 from hub_achievements where user_id = new.user_id and key = 'rich') then perform _hub_stat(new.user_id, '{"rich": 1}'); end if;
  if new.beans >= 10000000 and not exists (select 1 from hub_achievements where user_id = new.user_id and key = 'rich10') then perform _hub_stat(new.user_id, '{"rich10": 1}'); end if;
  return null;
end $$;
revoke execute on function public._hub_rich() from public, anon, authenticated;
drop trigger if exists hub_rich on public.hub_wallets;
create trigger hub_rich after update of beans on public.hub_wallets for each row execute function public._hub_rich();
-- 现在已经够了的人，补发
update public.hub_wallets w set beans = beans where beans >= 1000000
  and not exists (select 1 from public.hub_achievements a where a.user_id = w.user_id and a.key = case when w.beans >= 10000000 then 'rich10' else 'rich' end);
create or replace function public._hub_title(u uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('n', a.name, 't', a.tier) from hub_stats h join _hub_ach_list() a on a.k = h.title where h.user_id = u
$$;


-- ========== 欢乐豆商店 ==========
-- 六类：frame 头像框、name 名字效果、skin 牌面、chat 聊天气泡、boom 炸弹特效、toss 扔的东西。名字和画面在前端，这里只管价格和谁买了什么
create table if not exists public.hub_owned (
  user_id uuid not null,
  item text not null,                       -- 「类:名」，比如 frame:pixel
  price int not null,
  at timestamptz not null default now(),
  primary key (user_id, item)
);
create table if not exists public.hub_looks (  -- 现在戴着什么
  user_id uuid primary key,
  frame text, skin text, boom text,
  toss_off text[] not null default '{}'     -- 有、但是不想扔的东西
);
alter table public.hub_looks add column if not exists nick text; -- 名字效果
alter table public.hub_looks add column if not exists chat text; -- 聊天气泡
alter table public.hub_owned enable row level security;
create table if not exists public.hub_transfers (  -- 转账记录
  id bigint generated always as identity primary key,
  from_id uuid not null,
  to_id uuid not null,
  amount int not null check (amount > 0),
  seen boolean not null default false,           -- 收的人看到到账提示了没有
  at timestamptz not null default now()
);
create index if not exists hub_transfers_from on public.hub_transfers(from_id, at);
create index if not exists hub_transfers_to on public.hub_transfers(to_id, at);
alter table public.hub_transfers enable row level security;
revoke all on public.hub_transfers from anon, authenticated;
alter table public.hub_looks enable row level security;
revoke all on public.hub_owned, public.hub_looks from anon, authenticated;

create or replace function public._hub_shop_list() returns table(kind text, k text, price int, ord int)
language sql immutable as $$
  select x.kind, x.k, x.price, x.ord from (values
    ('frame', 'cookie', 5000, 1), ('frame', 'clover', 8000, 2), ('frame', 'sun', 12000, 3), ('frame', 'overlap', 20000, 4), ('frame', 'offset', 30000, 5),
    ('frame', 'gap', 40000, 6), ('frame', 'quote', 55000, 7), ('frame', 'tick', 80000, 8), ('frame', 'flow', 100000, 9), ('frame', 'holo', 110000, 10),
    ('frame', 'aurora', 120000, 11), ('frame', 'chase', 140000, 12), ('frame', 'sprout', 150000, 13), ('frame', 'soda', 160000, 14), ('frame', 'wave', 180000, 15),
    ('frame', 'ripple', 200000, 16), ('frame', 'orbit', 220000, 17), ('frame', 'rain', 250000, 18), ('frame', 'moon', 260000, 19), ('frame', 'eq', 300000, 20),
    ('frame', 'phones', 400000, 21), ('frame', 'cat', 800000, 22), ('frame', 'geese', 2000000, 23), ('frame', 'koi', 2300000, 24), ('skin', 'block', 8000, 25),
    ('skin', 'overlap', 20000, 26), ('skin', 'line', 35000, 27), ('skin', 'type', 60000, 28), ('skin', 'doodle', 300000, 29), ('skin', 'flow', 500000, 30),
    ('skin', 'holo', 600000, 31), ('skin', 'star', 700000, 32), ('skin', 'snow', 800000, 33), ('skin', 'cat', 900000, 34), ('skin', 'dusk', 1200000, 35),
    ('skin', 'goose', 2200000, 36), ('skin', 'koi', 2500000, 37), ('boom', 'confetti', 10000, 38), ('boom', 'blocks', 25000, 39), ('boom', 'scribble', 40000, 40),
    ('boom', 'ripple', 70000, 41), ('boom', 'paw', 400000, 42), ('boom', 'geese', 1000000, 43), ('boom', 'koi', 1200000, 44), ('toss', 'slipper', 3000, 45),
    ('toss', 'duck', 6000, 46), ('toss', 'fish', 8000, 47), ('toss', 'poop', 12000, 48), ('toss', 'balloon', 20000, 49), ('toss', 'cake', 30000, 50),
    ('toss', 'cactus', 50000, 51), ('toss', 'goose', 500000, 52), ('toss', 'koi', 600000, 53), ('name', 'tone-coral', 10000, 54), ('name', 'tone-sea', 10000, 55),
    ('name', 'tone-pine', 10000, 56), ('name', 'tone-berry', 10000, 57), ('name', 'tone-grape', 10000, 58), ('name', 'tone-ink', 10000, 59), ('name', 'wave', 30000, 60),
    ('name', 'off', 50000, 61), ('name', 'hollow', 80000, 62), ('name', 'sunset', 100000, 63), ('name', 'shine', 120000, 64), ('name', 'mark', 150000, 65),
    ('name', 'sea', 180000, 66), ('name', 'neon-pink', 200000, 67), ('name', 'neon-cyan', 200000, 68), ('name', 'neon-blue', 200000, 69), ('name', 'neon-green', 200000, 70),
    ('name', 'neon-grape', 200000, 71), ('name', 'neon-orange', 200000, 72), ('name', 'rainbow', 250000, 73), ('name', 'soda', 300000, 74), ('name', 'spark', 400000, 75),
    ('name', 'goose', 1500000, 76), ('name', 'koi', 1800000, 77), ('chat', 'block', 10000, 78), ('chat', 'line', 40000, 79), ('chat', 'cloud', 150000, 80),
    ('chat', 'sea', 180000, 81), ('chat', 'soda', 200000, 82), ('chat', 'flow', 300000, 83), ('chat', 'snow', 400000, 84), ('chat', 'star', 500000, 85),
    ('chat', 'dusk', 600000, 86), ('chat', 'cat', 800000, 87), ('chat', 'goose', 1500000, 88), ('chat', 'koi', 1800000, 89)
  ) x(kind, k, price, ord)
$$;
create or replace function public._hub_owns(u uuid, p_kind text, p_k text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from hub_owned where user_id = u and item = p_kind || ':' || p_k)
$$;
-- 别人看得到的打扮：f 头像框、s 牌面、b 炸弹特效
create or replace function public._hub_look(u uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object('f', case when _hub_owns(u, 'frame', frame) then frame end,
    's', case when _hub_owns(u, 'skin', skin) then skin end, 'b', case when _hub_owns(u, 'boom', boom) then boom end,
    'n', case when _hub_owns(u, 'name', nick) then nick end, 'c', case when _hub_owns(u, 'chat', chat) then chat end))
  from hub_looks where user_id = u
$$;
-- 现在会扔哪些东西：鸡蛋、番茄人人都有
create or replace function public._hub_toss(u uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_agg(t.k order by t.ord) from (values ('egg', -1), ('tomato', 0) union all
      select s.k, s.ord from _hub_shop_list() s join hub_owned o on o.user_id = u and o.item = 'toss:' || s.k where s.kind = 'toss') t(k, ord)
  where t.k <> all (coalesce((select toss_off from hub_looks where user_id = u), '{}'))
$$;

-- ========== 工具函数 ==========
create or replace function public.ddz_card_rank(c int) returns int
language sql immutable as $$
  select case when c % 54 = 52 then 16 when c % 54 = 53 then 17 else (c % 54) / 4 + 3 end
$$;

create or replace function public._hub_uid() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare u uuid := public._hub_me(); m text;
begin
  if u is null then raise exception '请先登录'; end if;
  m := public._hub_ban_msg();
  if m is not null then raise exception '%', m; end if;
  if not exists (select 1 from public.hub_allowed_users where user_id = u) then raise exception '请先输入访问密钥'; end if;
  return u;
end $$;

create or replace function public._hub_clean_name(p text) returns text
language sql immutable as $$
  select coalesce(nullif(left(btrim(coalesce(p, '')), 12), ''), '玩家')
$$;

create or replace function public._ddz_touch(rid uuid) returns void
language sql as $$
  update public.ddz_rooms set ver = ver + 1, updated_at = now() where id = rid
$$;

-- 校验出牌：cards 是否符合客户端声明的牌型 c，合法则返回规范化后的 {t,r,n,len}，否则返回 null
create or replace function public._ddz_norm_play(cards int[], c jsonb, decks int) returns jsonb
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
    cnt[public.ddz_card_rank(x)] := cnt[public.ddz_card_rank(x)] + 1;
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

  -- 自定义：一张 6 + 一张 7（6.5）算对子
  if t = 'pair' and rn = 6.5 then
    if total = 2 and cnt[6] = 1 and cnt[7] = 1 then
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
  elsif t = 'bomb' then ok := total >= 4 and r <= 15 and cnt[r] = total and (decks <> 14 or total = 4); -- 14：只有 6、7 或只有大牌的玩法，炸弹固定 4 张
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
create or replace function public._ddz_power(p jsonb) returns int
language sql immutable as $$
  select case
    when p->>'t' = 'bomb' then 3
    when p->>'t' = 'b67' and p->>'r' = '3' then 4
    when p->>'t' = 'rocket' then 5
    when p->>'t' = 'b67' and p->>'r' = '4' then 6
    else 0 end
$$;

-- 是不是特殊牌（房间关掉特殊牌时不能出）
create or replace function public._ddz_is_special(p jsonb) returns boolean
language sql immutable as $$
  select p->>'t' in ('b67', 'ak47') or (p->>'t' = 'pair' and (p->>'r')::numeric <> floor((p->>'r')::numeric))
$$;

create or replace function public._ddz_beats(a jsonb, b jsonb) returns boolean
language plpgsql immutable as $$
declare pa int := public._ddz_power(a); pb int := public._ddz_power(b); ga int; gb int;
begin
  if b is null then return true; end if;
  -- 旧的「自定义出牌」：没打完的局里还可能有，谁都管不上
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
  -- 自定义：67 可以压 67
  if a->>'t' = 'pair' and b->>'t' = 'pair' and (a->>'r')::numeric = (b->>'r')::numeric
     and (a->>'r')::numeric = 6.5 then return true; end if;
  return a->>'t' = b->>'t' and (a->>'n')::int = (b->>'n')::int
     and (a->>'len')::int = (b->>'len')::int and (a->>'r')::numeric > (b->>'r')::numeric;
end $$;

-- 取消本局，回到等待状态
create or replace function public._ddz_abort(rid uuid, msg text) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from ddz_hands where room_id = rid;
  delete from ddz_room_secrets where room_id = rid;
  update ddz_players set card_count = 0, plays = 0, last_action = null where room_id = rid;
  update ddz_rooms set status = 'waiting', turn_seat = null, bid = 0, bid_seat = null, bid_count = 0,
    landlord_seat = null, bottom = null, last_play = null, multiplier = 1, result = null,
    message = msg, ver = ver + 1, updated_at = now()
  where id = rid;
end $$;

-- 洗牌发牌，进入叫分阶段
-- 娱乐模式的玩法，每局发牌时随机抽一种（不和上一局重复）：
-- six7 只有 6 和 7；big 最小的牌是 10；boom 没洗开，炸弹多；open 所有人明牌；
-- reverse 3 最大、王最小；swap 一轮打完可能全员把手牌传给下家；flash 每人 7 张；draw 每次不要就摸一张
create or replace function public._ddz_deal(rid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  r ddz_rooms; n int; deck int[]; bcount int; per int; total int; pl record; d int; m text; sk jsonb;
begin
  select * into r from ddz_rooms where id = rid;
  select count(*) into n from ddz_players where room_id = rid;
  bcount := case n when 3 then 3 when 4 then 8 when 5 then 8 else 6 end;
  d := case when r.decks <> 14 then r.decks when n = 3 then 1 else 2 end;  -- 用几副牌的张数
  total := 54 * d;
  if r.decks = 14 then
    select x into m from unnest(array['six7', 'big', 'boom', 'open', 'reverse', 'swap', 'flash', 'draw', 'mole', 'skill', 'wild', 'taboo', 'gift']) x
      where x is distinct from r.fun and (x <> 'mole' or n >= 4) order by random() limit 1;
  end if;
  if m = 'six7' then
    -- 6 和 7 各一半（每副牌里 12-15 是 6，16-19 是 7）
    select array_agg(c order by random()) into deck from (
      select k * 54 + 12 + b * 4 + s as c, row_number() over (partition by b order by k, s) as i
      from generate_series(0, 13) k, generate_series(0, 1) b, generate_series(0, 3) s) x
    where i <= total / 2;
  elsif m = 'big' then
    -- 每副牌里 28-51 是 10 到 2，52、53 是王；王的数量和普通局一样，其余的随机抽满
    select array_agg(c order by random()) into deck from (
      select k * 54 + c as c from generate_series(0, d - 1) k, generate_series(52, 53) c
      union all
      select * from (select k * 54 + c from generate_series(0, 4) k, generate_series(28, 51) c order by random() limit 52 * d) y) x;
  elsif m = 'boom' then
    -- 同点数的牌挨在一起，只稍微打乱一点，再一人一段切开
    select array_agg(c order by pos + random() * 8) into deck from (
      select c, row_number() over (order by g.k, c) as pos from generate_series(0, total - 1) c
      join (select x, random() as k from generate_series(3, 16) x) g on g.x = least(ddz_card_rank(c), 16)) y;
  else
    select array_agg(c order by random()) into deck from generate_series(0, total - 1) c;
  end if;
  if m in ('flash', 'draw') then
    bcount := 3;
    per := case m when 'flash' then 7 else 10 end;
  else
    per := (total - bcount) / n;
  end if;
  delete from ddz_hands where room_id = rid;
  for pl in select user_id, seat from ddz_players where room_id = rid order by seat loop
    insert into ddz_hands(room_id, user_id, cards) values (rid, pl.user_id, deck[pl.seat * per + 1 : (pl.seat + 1) * per]);
  end loop;
  if m = 'skill' then
    select jsonb_object_agg(seat::text, jsonb_build_object('k', (array['peek', 'skip', 'swap', 'dump', 'lead'])[1 + floor(random() * 5)::int], 'used', false))
      into sk from ddz_players where room_id = rid;
  end if;
  insert into ddz_room_secrets(room_id, bottom, pile, skills)
  values (rid, deck[n * per + 1 : n * per + bcount], case when m = 'draw' then deck[n * per + bcount + 1 : total] end, sk)
    on conflict (room_id) do update set bottom = excluded.bottom, pile = excluded.pile, skills = excluded.skills, mole = null, skip = null, seen = null, giveup = null;
  update ddz_players set card_count = per, plays = 0, last_action = null where room_id = rid;
  update ddz_rooms set status = 'bidding', round = round + 1, turn_seat = floor(random() * n)::int,
    bid = 0, bid_seat = null, bid_count = 0, landlord_seat = null, bottom = null, last_play = null,
    multiplier = 1, result = null, message = null, fun = m, fx = null, gift = false,
    -- 不会禁单张：不然先出的人手里只剩单张时没牌可出
    taboo = case when m = 'taboo' then (array['pair', 'triple', 'straight', 'bomb'])[1 + floor(random() * 4)::int] end,
    wild = case when m = 'wild' then 3 + floor(random() * 13)::int end, ver = ver + 1, updated_at = now()
  where id = rid;
end $$;

create or replace function public._ddz_leave(rid uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms; p ddz_players;
begin
  select * into r from ddz_rooms where id = rid for update;
  if not found then return; end if;
  select * into p from ddz_players where room_id = rid and user_id = uid;
  if not found then return; end if;
  if r.status in ('bidding', 'playing') then
    perform _ddz_abort(rid, p.name || ' 离开了房间，本局取消');
  end if;
  delete from ddz_players where room_id = rid and user_id = uid;
  if not exists (select 1 from ddz_players where room_id = rid and not bot) then -- 没有真人了，房间就关掉
    delete from ddz_rooms where id = rid;
    return;
  end if;
  if r.host = uid then
    update ddz_rooms set host = (select user_id from ddz_players where room_id = rid and not bot order by seat limit 1) where id = rid;
  end if;
  perform _ddz_touch(rid);
end $$;

-- 正在打、现在退出要判负的那个房间，没有就返回 null。不判负的情况：
-- 管理员；轮到别人而对方 2 分钟没动（不能怪等不下去的人）；整局 10 分钟没人动；除了自己全是机器人
create or replace function public._ddz_in_game(p_user uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select p.room_id from ddz_players p join ddz_rooms r on r.id = p.room_id
  where p.user_id = p_user and r.status in ('bidding', 'playing')
    and r.updated_at > now() - case when p.seat = r.turn_seat then interval '10 minutes' else interval '2 minutes' end
    and not exists (select 1 from hub_admins where user_id = p_user)
    and exists (select 1 from ddz_players o where o.room_id = p.room_id and o.user_id <> p_user and not o.bot)
  limit 1
$$;

-- 每分最多能设多少豆：平时 50000；房间里每个真人都有 100 万以上就 100000，200 万以上 200000，500 万以上 500000
create or replace function public._ddz_cap(b int) returns int
language sql immutable as $$
  select case when b >= 5000000 then 500000 when b >= 2000000 then 200000 when b >= 1000000 then 100000 else 50000 end
$$;
create or replace function public._ddz_min_beans(rid uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(min(coalesce(w.beans, 10000)), 10000) from ddz_players p left join hub_wallets w using (user_id) where p.room_id = rid and not p.bot
$$;
-- 每分这么多豆的房间，要有多少豆才能进来：平时是 3 倍（叫满 3 分输一局的量），超过 50000 的要够得上那一档的资产
create or replace function public._ddz_need(rate int) returns int
language sql immutable as $$
  select case when rate <= 50000 then rate * 3 when rate <= 100000 then 1000000 when rate <= 200000 then 2000000 else 5000000 end
$$;

-- 实际每分多少豆，0 = 不算豆。没有机器人就是房主设的数，不超过 cap（按资产算的上限，null = 不管）；
-- 三人房和娱乐模式里，2 个真人 + 1 个机器人也算豆，每分最多 1000（娱乐模式要房主开了「算」）；其他有机器人的局不算
drop function if exists public._ddz_rate_for(public.ddz_rooms, int, int);
create or replace function public._ddz_rate_for(r public.ddz_rooms, people int, bots int, cap int) returns int
language sql immutable as $$
  select case when bots <= 0 then least(coalesce(r.bean_rate, 100), cap)
    when (r.max_players = 3 or r.decks = 14) and people = 2 and bots = 1 then least(coalesce(r.bean_rate, 100), cap, 1000)
    else 0 end
$$;
-- 开局时已经按上限压过一次，打到一半资产变了也不再变
create or replace function public._ddz_rate(r public.ddz_rooms) returns int
language sql stable security definer set search_path = public as $$
  select _ddz_rate_for(r, (count(*) filter (where not bot))::int, (count(*) filter (where bot))::int,
    case when r.status in ('bidding', 'playing') then null else _ddz_cap(_ddz_min_beans(r.id)) end) from ddz_players where room_id = r.id
$$;

-- 换人、出牌、开局时重新计时；刚发牌、刚翻底牌时多留几秒，等动画放完
create or replace function public._ddz_turn_clock() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status in ('bidding', 'playing') and (new.status, new.round, new.turn_seat, new.bid_count, new.last_play)
      is distinct from (old.status, old.round, old.turn_seat, old.bid_count, old.last_play) then
    new.turn_at := now() + case
      when new.status = 'bidding' and new.bid_count = 0 then case when new.decks = 14 then interval '8 seconds' else interval '3 seconds' end
      when new.status <> old.status then interval '3 seconds' else interval '0' end;
  end if;
  return new;
end $$;
drop trigger if exists ddz_turn_clock on public.ddz_rooms;
create trigger ddz_turn_clock before update on public.ddz_rooms for each row execute function public._ddz_turn_clock();
-- 现在轮到的人还剩几秒；null = 不计时（没开倒计时、管理员、机器人）
create or replace function public._ddz_turn_left(r public.ddz_rooms) returns numeric
language sql stable security definer set search_path = public as $$
  select round(extract(epoch from r.turn_at + interval '20 seconds' - now())::numeric, 1) from ddz_players p
  where r.timer and r.status in ('bidding', 'playing') and p.room_id = r.id and p.seat = r.turn_seat and not p.bot
    and not exists (select 1 from hub_admins a where a.user_id = p.user_id)
$$;

-- 中途退出判负，按现在的底分和倍数赔几分：
-- 农民连队友的一起赔给地主；地主赔给每个农民；还在叫分就赔给每个人。都是「总人数 - 1」份
-- 暗地主局少一份（暗地主不算农民）；暗地主自己退出也按农民算，免得从数字看出身份
drop function if exists public._ddz_quit_units(public.ddz_rooms, int);
create or replace function public._ddz_quit_units(r public.ddz_rooms) returns int
language sql stable security definer set search_path = public as $$
  select greatest(r.bid, 1) * least(64, r.multiplier) * ((select count(*)::int from ddz_players where room_id = r.id) - 1
    - case when r.fun = 'mole' and exists (select 1 from ddz_room_secrets where room_id = r.id and mole is not null) then 1 else 0 end)
$$;

-- 现在退出要扣多少豆：null = 可以直接走，0 = 这局不算豆
drop function if exists public.ddz_quit_penalty(uuid);
create or replace function public.ddz_quit_penalty(p_room uuid) returns int
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r ddz_rooms;
begin
  if p_room is null or _ddz_in_game(uid) is distinct from p_room then return null; end if;
  select * into r from ddz_rooms where id = p_room;
  return least((select beans from hub_wallets where user_id = uid), _ddz_quit_units(r) * _ddz_rate(r));
end $$;

-- 结算中途退出的人，返回给其他人看的说明。最多扣光；对手照样拿全额，和正常结算一样
create or replace function public._ddz_quit_settle(rid uuid, uid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms; me ddz_players; pl record; units int; share int; ml int; b int; lost int; who text; k int := 0; farmer boolean;
begin
  select * into r from ddz_rooms where id = rid for update;
  select * into me from ddz_players where room_id = rid and user_id = uid;
  farmer := r.status = 'playing' and me.seat <> r.landlord_seat;
  units := _ddz_quit_units(r);
  share := case when farmer then units else greatest(r.bid, 1) * least(64, r.multiplier) end; -- 收钱的人每人得几分
  r.bean_rate := _ddz_rate(r);
  if r.fun = 'mole' then select mole into ml from ddz_room_secrets where room_id = rid; end if;
  for pl in select * from ddz_players where room_id = rid and user_id <> uid order by seat loop
    if (case when farmer then pl.seat <> r.landlord_seat else pl.seat is not distinct from ml end) then continue; end if;
    update ddz_players set score = score + share where room_id = rid and user_id = pl.user_id;
    if pl.bot then continue; end if; -- 机器人没有欢乐豆，它那份不给谁
    k := k + 1; who := pl.name;
    if r.bean_rate > 0 then
      perform _hub_wallet(pl.user_id, pl.name);
      update hub_wallets set beans = beans + share * r.bean_rate, updated_at = now() where user_id = pl.user_id;
    end if;
  end loop;
  if r.bean_rate = 0 then return me.name || ' 中途退出判负，本局取消（这局不算欢乐豆）'; end if;
  perform _hub_wallet(uid, me.name);
  select beans into b from hub_wallets where user_id = uid for update;
  lost := least(b, units * r.bean_rate);
  update hub_wallets set beans = b - lost, updated_at = now() where user_id = uid;
  if not _ddz_has_bot(rid) then perform _hub_stat(uid, '{"lstreak": 1}'::jsonb || case when b > 0 and b = lost then '{"broke": 1}'::jsonb else '{}'::jsonb end, array['streak']); end if;
  return me.name || ' 中途退出判负，' || case when farmer then '连队友的一起赔，' else '' end || '扣 ' || to_char(lost, 'FM999,999,999') || ' 豆' || case when k = 0 then '' else '，' || case when k = 1 then who || ' 得 ' else case when ml is null then '其他人' else '农民' end || '每人得 ' end || to_char(share * r.bean_rate, 'FM999,999,999') || ' 豆' end;
end $$;

create or replace function public._ddz_leave_all(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x uuid;
begin
  for x in select room_id from ddz_players where user_id = uid loop
    perform _ddz_leave(x, uid);
  end loop;
end $$;

-- p_giveup：不是打完的，是地主（landlord）或农民（farmers）投降：按现在的倍数算，不算春天，赢的一方不算成就
drop function if exists public._ddz_finish(uuid, int);
create or replace function public._ddz_finish(rid uuid, winner int, p_giveup text default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  r ddz_rooms; n int; lwin boolean; spring boolean; mult int; unit int; deltas jsonb; reveal jsonb;
  pl record; d int; oldb int; newb int; bd jsonb := '{}'::jsonb; ml int; won boolean; st jsonb; bots boolean := _ddz_has_bot(rid);
begin
  select * into r from ddz_rooms where id = rid;
  select count(*) into n from ddz_players where room_id = rid;
  if r.fun = 'mole' then select mole into ml from ddz_room_secrets where room_id = rid; end if;
  lwin := winner = r.landlord_seat or winner is not distinct from ml; -- 暗地主先出完也算地主赢
  if lwin then
    spring := not exists (select 1 from ddz_players where room_id = rid and seat <> r.landlord_seat and seat is distinct from ml and plays > 0);
  else
    spring := (select plays from ddz_players where room_id = rid and seat = r.landlord_seat) = 1;
  end if;
  spring := spring and p_giveup is null;
  mult := least(64, r.multiplier * case when spring and r.decks <> 14 then 2 else 1 end);  -- 最高 64 倍
  unit := greatest(r.bid, 1) * mult;

  -- 每个农民输赢一份；暗地主也是一份，剩下的归地主，加起来是 0
  select jsonb_object_agg(seat::text, case when lwin then 1 else -1 end * unit * case
      when seat = r.landlord_seat then case when ml is null then n - 1 else n - 3 end
      when seat = ml then 1 else -1 end)
    into deltas from ddz_players where room_id = rid;
  update ddz_players set score = score + (deltas->>(seat::text))::int where room_id = rid;
  select jsonb_object_agg(p.seat::text, to_jsonb(h.cards)) into reveal
    from ddz_players p join ddz_hands h on h.room_id = p.room_id and h.user_id = p.user_id
    where p.room_id = rid;

  -- 欢乐豆：每分 bean_rate 豆（房主设置），最多输光；娱乐模式不算豆时 bean_rate 是 0
  -- 有机器人的局不算成就；只有三人房和娱乐模式的「2 个真人 + 1 个机器人」算豆，机器人自己没有豆
  r.bean_rate := _ddz_rate(r);
  for pl in select user_id, seat, name from ddz_players where room_id = rid and not bot and (not bots or r.bean_rate > 0) loop
    d := coalesce((deltas->>(pl.seat::text))::int, 0) * r.bean_rate;
    perform _hub_wallet(pl.user_id, pl.name);
    select beans into oldb from hub_wallets where user_id = pl.user_id for update;
    newb := greatest(0, oldb + d);
    update hub_wallets set beans = newb, updated_at = now() where user_id = pl.user_id;
    bd := bd || jsonb_build_object(pl.seat::text, newb - oldb);
    if bots then continue; end if;
    -- 成就
    won := lwin = (pl.seat = r.landlord_seat or pl.seat is not distinct from ml);
    if won and p_giveup is not null then continue; end if;
    st := case when won then '{"win": 1, "streak": 1}'::jsonb else '{"lstreak": 1}'::jsonb end;
    if pl.seat = r.landlord_seat then st := st || jsonb_build_object(case when won then 'lord_win' else 'lord_lose' end, 1); end if;
    if p_giveup is not null then null;
    elsif r.decks = 14 then st := st || '{"fun": 1}';
    elsif spring then st := st || jsonb_build_object(case when won then 'spring' else 'sprung' end, 1); end if;
    if won and pl.seat = ml then st := st || '{"mole_win": 1}'; end if;
    if won and mult >= 64 then st := st || '{"cap64": 1}'; end if;
    if newb = 0 and oldb > 0 then st := st || '{"broke": 1}'; end if;
    perform _hub_stat(pl.user_id, st, array[case when won then 'lstreak' else 'streak' end]);
  end loop;

  delete from ddz_hands where room_id = rid;
  update ddz_rooms set status = 'finished', turn_seat = null, multiplier = mult,
    result = jsonb_build_object('winner', case when lwin then 'landlord' else 'farmers' end,
      'winner_seat', case when p_giveup is null then winner end, 'giveup', p_giveup, 'spring', spring, 'multiplier', mult, 'unit', unit, 'bean_rate', r.bean_rate,
      'delta', deltas, 'beans', bd, 'bots', bots and r.bean_rate = 0, 'mole', ml, 'hands', coalesce(reveal, '{}'::jsonb)),
    ver = ver + 1, updated_at = now()
  where id = rid;
end $$;

-- ========== 对外调用的函数（RPC） ==========
drop function if exists public.ddz_create_room(text, text, text);
drop function if exists public.ddz_create_room(text, text, text, boolean);
create or replace function public.ddz_create_room(p_name text, p_room_name text, p_mode text, p_special boolean default true, p_timer boolean default true) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); rid uuid; nm text := _hub_name_for(uid, p_name); multi boolean := p_mode = 'multi'; fun boolean := p_mode = 'fun'; lk hub_config;
begin
  -- 管理员暂停了创建房间（管理员自己不受限制）
  select * into lk from hub_config where id = 1;
  if lk.rooms_locked and not _hub_is_admin() then
    raise exception '%', coalesce(nullif(btrim(coalesce(lk.rooms_lock_msg, '')), ''), '管理员暂时关闭了创建房间');
  end if;
  if _ddz_in_game(uid) is not null then raise exception '你还有一局斗地主没打完'; end if;
  if _spy_busy(uid) then raise exception '你还有一局谁是卧底没打完'; end if;
  perform _ddz_leave_all(uid);
  perform _spy_leave_all(uid);
  perform _lls_leave_all(uid);
  delete from ddz_spectators where user_id = uid;
  perform _hub_wallet(uid, nm);
  delete from ddz_rooms where updated_at < now() - interval '6 hours';
  insert into ddz_rooms(name, host, decks, min_players, max_players, allow_special, timer, bean_rate)
  values (coalesce(nullif(left(btrim(coalesce(p_room_name, '')), 20), ''), nm || '的房间'), uid,
          case when fun then 14 when multi then 2 else 1 end, case when multi then 4 else 3 end, case when multi or fun then 6 else 3 end,
          fun or coalesce(p_special, true), coalesce(p_timer, true), case when fun then 0 else 500 end)
  returning id into rid;
  insert into ddz_players(room_id, user_id, seat, name) values (rid, uid, 0, nm);
  return rid;
end $$;

create or replace function public.ddz_join_room(p_room uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r ddz_rooms; n int; s int; nb int; b int; need int;
begin
  if exists (select 1 from ddz_players where room_id = p_room and user_id = uid) then
    return;
  end if;
  select * into r from ddz_rooms where id = p_room;
  select count(*), count(*) filter (where bot) into n, nb from ddz_players where room_id = p_room;
  -- 按坐下以后的真人、机器人数看这局算不算豆，不算就不用看够不够
  if r.id is not null then
    b := coalesce((select beans from hub_wallets where user_id = uid), 10000);
    need := _ddz_need(_ddz_rate_for(r, n - nb + 1, nb - case when n >= r.max_players then 1 else 0 end, _ddz_cap(_ddz_min_beans(p_room))));
    if b < need then raise exception '欢乐豆不够，这个房间至少需要 % 豆', need; end if;
  end if;
  if _ddz_in_game(uid) is not null then raise exception '你还有一局斗地主没打完'; end if;
  if _spy_busy(uid) then raise exception '你还有一局谁是卧底没打完'; end if;
  perform _ddz_leave_all(uid);
  perform _spy_leave_all(uid);
  select * into r from ddz_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.status in ('bidding', 'playing') then raise exception '游戏进行中，无法加入'; end if;
  delete from ddz_spectators where user_id = uid;
  select count(*) into n from ddz_players where room_id = p_room;
  if n >= r.max_players then
    -- 真人优先：满了就顶掉一个机器人
    delete from ddz_players where room_id = p_room
      and user_id = (select user_id from ddz_players where room_id = p_room and bot order by seat desc limit 1);
    if not found then raise exception '房间已满'; end if;
  end if;
  select min(g) into s from generate_series(0, r.max_players - 1) g
    where g not in (select seat from ddz_players where room_id = p_room);
  insert into ddz_players(room_id, user_id, seat, name) values (p_room, uid, s, _hub_name_for(uid, p_name));
  perform _hub_wallet(uid, _hub_clean_name(p_name));
  perform _ddz_touch(p_room);
end $$;

create or replace function public.ddz_leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); quit boolean := coalesce(_ddz_in_game(uid) = p_room, false); msg text;
begin
  if quit then msg := _ddz_quit_settle(p_room, uid); end if;
  perform _ddz_leave(p_room, uid);
  if quit then update ddz_rooms set message = msg where id = p_room; end if;
end $$;

create or replace function public.ddz_kick_player(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms;
begin
  select * into r from ddz_rooms where id = p_room;
  if not found or r.host <> _hub_uid() then raise exception '只有房主可以踢人'; end if;
  if p_user = r.host then raise exception '不能踢自己'; end if;
  perform _ddz_leave(p_room, p_user);
end $$;

create or replace function public.hub_set_name(p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); x uuid;
begin
  if _hub_name_locked(uid) then raise exception '管理员暂时禁止修改名字'; end if;
  perform _hub_wallet(uid, _hub_clean_name(p_name));
  update hub_wallets set name = _hub_clean_name(p_name) where user_id = uid;
  for x in update ddz_players set name = _hub_clean_name(p_name) where user_id = uid returning room_id loop
    perform _ddz_touch(x);
  end loop;
  for x in update lls_players set name = _hub_clean_name(p_name) where user_id = uid returning room_id loop
    perform _lls_touch(x);
  end loop;
  for x in update spy_players set name = _hub_clean_name(p_name) where user_id = uid returning room_id loop
    perform _spy_touch(x);
  end loop;
end $$;

-- 房主开关特殊牌（等待中或一局结束后）
create or replace function public.ddz_set_special(p_room uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以设置'; end if;
  if r.status in ('bidding', 'playing') then raise exception '对局进行中，不能修改'; end if;
  if r.decks = 14 then raise exception '娱乐模式一直开启特殊牌'; end if;
  update ddz_rooms set allow_special = coalesce(p_on, true), ver = ver + 1, updated_at = now() where id = p_room;
end $$;

-- 房主开关出牌倒计时
create or replace function public.ddz_set_timer(p_room uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以设置'; end if;
  if r.status in ('bidding', 'playing') then raise exception '对局进行中，不能修改'; end if;
  update ddz_rooms set timer = coalesce(p_on, true), ver = ver + 1, updated_at = now() where id = p_room;
end $$;

create or replace function public.ddz_set_bean_rate(p_room uuid, p_rate int) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms; cap int;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以设置'; end if;
  if r.status in ('bidding', 'playing') then raise exception '对局进行中，不能修改'; end if;
  cap := _ddz_cap(_ddz_min_beans(p_room));
  -- 娱乐模式可以设成 0：不算欢乐豆
  if p_rate is null or p_rate < (case when r.decks = 14 then 0 else 1 end) or p_rate > 500000 then raise exception '每分欢乐豆需要在 1 到 % 之间', cap; end if;
  if p_rate > cap then raise exception '现在每分最多 % 豆（按房间里豆最少的人算）', cap; end if;
  update ddz_rooms set bean_rate = p_rate, ver = ver + 1, updated_at = now() where id = p_room;
end $$;

-- 斗地主入场门槛：至少要有「每分豆数 × 3」个欢乐豆（叫满 3 分输一局的量）
create or replace function public._ddz_stake(rate int) returns int
language sql immutable as $$ select coalesce(rate, 100) * 3 $$;

create or replace function public.ddz_start_game(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms; n int; poor text;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以开始'; end if;
  if r.status not in ('waiting', 'finished') then raise exception '游戏已经开始'; end if;
  select count(*) into n from ddz_players where room_id = p_room;
  if n < r.min_players or n > r.max_players then
    raise exception '需要 % - % 名玩家才能开始', r.min_players, r.max_players;
  end if;
  r.bean_rate := _ddz_rate(r);
  select string_agg(p.name, '、') into poor from ddz_players p left join hub_wallets w using (user_id)
    where p.room_id = p_room and not p.bot and coalesce(w.beans, 0) < _ddz_stake(r.bean_rate);
  if poor is not null then raise exception '欢乐豆不够这局的门槛（% 豆）：%', _ddz_stake(r.bean_rate), poor; end if;
  with o as (select user_id, (row_number() over (order by seat) - 1)::int as s from ddz_players where room_id = p_room)
  update ddz_players p set seat = o.s from o where p.room_id = p_room and p.user_id = o.user_id;
  update ddz_rooms set bean_rate = least(bean_rate, _ddz_cap(_ddz_min_beans(p_room))) where id = p_room; -- 有人资产掉档了，就降到现在的上限
  perform _ddz_deal(p_room);
end $$;

-- 「禁牌令」会禁的 4 类牌型；单张、四带二、AK47、6767 不会被禁
create or replace function public._ddz_kind(p jsonb) returns text
language sql immutable set search_path = public as $$
  select case
    when _ddz_power(p) > 0 then 'bomb'
    when p->>'t' = 'pair' then 'pair'
    when p->>'t' in ('triple', 'triple1', 'triple2', 'plane', 'plane1', 'plane2') then 'triple'
    when p->>'t' in ('straight', 'pairs') then 'straight' end
$$;

-- 把自己的一张牌塞给别人（「甩锅」和「赢家送礼」用）
create or replace function public._ddz_give(p_room uuid, p_from uuid, p_to uuid, p_card int) returns void
language plpgsql security definer set search_path = public as $$
declare mine int[];
begin
  select cards into mine from ddz_hands where room_id = p_room and user_id = p_from;
  if p_card is null or not (p_card = any (mine)) then raise exception '请先选一张自己的牌'; end if;
  if array_length(mine, 1) < 2 then raise exception '只剩一张牌了，不能塞给别人'; end if;
  update ddz_hands set cards = array_remove(cards, p_card) where room_id = p_room and user_id = p_from;
  update ddz_hands set cards = cards || p_card where room_id = p_room and user_id = p_to;
  update ddz_players set card_count = card_count + case when user_id = p_from then -1 else 1 end
    where room_id = p_room and user_id in (p_from, p_to);
end $$;

-- 叫分、出牌、不要、技能、送牌都分两层：_ddz_do_* 带着操作的人（真人和机器人共用），下面的同名函数给前端调用
create or replace function public._ddz_do_bid(p_room uuid, uid uuid, p_amount int) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms; me int; n int; b int[]; lid uuid;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.status <> 'bidding' then raise exception '现在不是叫分阶段'; end if;
  select seat into me from ddz_players where room_id = p_room and user_id = uid;
  if me is null or me <> r.turn_seat then raise exception '还没轮到你'; end if;
  if p_amount not in (0, 1, 2, 3) then raise exception '叫分无效'; end if;
  if p_amount > 0 and p_amount <= r.bid then raise exception '必须比当前叫分高'; end if;
  select count(*) into n from ddz_players where room_id = p_room;

  update ddz_players set last_action = jsonb_build_object('bid', p_amount) where room_id = p_room and user_id = uid;
  if p_amount > 0 then r.bid := p_amount; r.bid_seat := me; end if;
  r.bid_count := r.bid_count + 1;

  if p_amount = 3 or r.bid_count >= n then
    if r.bid_seat is null then
      perform _ddz_deal(p_room);
      update ddz_rooms set message = '没有人叫地主，重新发牌' where id = p_room;
      return;
    end if;
    select bottom into b from ddz_room_secrets where room_id = p_room;
    if r.fun = 'mole' then
      update ddz_room_secrets set mole = (select seat from ddz_players where room_id = p_room and seat <> r.bid_seat order by random() limit 1)
        where room_id = p_room;
    end if;
    select user_id into lid from ddz_players where room_id = p_room and seat = r.bid_seat;
    update ddz_hands set cards = cards || b where room_id = p_room and user_id = lid;
    update ddz_players set card_count = card_count + coalesce(array_length(b, 1), 0) where room_id = p_room and user_id = lid;
    update ddz_players set last_action = null where room_id = p_room;
    update ddz_rooms set status = 'playing', bid = r.bid, bid_seat = r.bid_seat, bid_count = r.bid_count,
      landlord_seat = r.bid_seat, bottom = b, turn_seat = r.bid_seat, last_play = null, message = null,
      ver = ver + 1, updated_at = now()
    where id = p_room;
  else
    update ddz_rooms set bid = r.bid, bid_seat = r.bid_seat, bid_count = r.bid_count, turn_seat = (me + 1) % n,
      message = null, ver = ver + 1, updated_at = now()
    where id = p_room;
  end if;
end $$;
create or replace function public.ddz_bid(p_room uuid, p_amount int) returns void
language sql security definer set search_path = public as $$ select public._ddz_do_bid(p_room, public._hub_uid(), p_amount) $$;

-- 倒反天罡：点数小的压点数大的；炸弹、676767、王炸的等级不变
create or replace function public._ddz_beats_rev(a jsonb, b jsonb) returns boolean
language plpgsql immutable as $$
declare pa int := public._ddz_power(a); pb int := public._ddz_power(b);
begin
  if b is null then return true; end if;
  if b->>'t' = 'custom' then return false; end if;
  if pa <> pb then return pa > pb; end if;
  if a->>'t' = 'rocket' then return (a->>'len')::int > (b->>'len')::int; end if;
  if a->>'t' = 'bomb' and (a->>'len')::int <> (b->>'len')::int then return (a->>'len')::int > (b->>'len')::int; end if;
  return a->>'t' = b->>'t' and (a->>'n')::int = (b->>'n')::int
     and (a->>'len')::int = (b->>'len')::int and (a->>'r')::numeric < (b->>'r')::numeric;
end $$;

-- 轮到谁：正常是下一个座位；下一个人被「定身术」定住就跳过他（只跳一次）
create or replace function public._ddz_next(p_room uuid, me int, n int) returns int
language plpgsql security definer set search_path = public as $$
declare nxt int := (me + 1) % n;
begin
  update ddz_room_secrets set skip = null where room_id = p_room and skip = nxt;
  if not found then return nxt; end if;
  update ddz_players set last_action = '{"skip": true}'::jsonb where room_id = p_room and seat = nxt;
  return (nxt + 1) % n;
end $$;

create or replace function public._ddz_do_play(p_room uuid, uid uuid, p_cards int[], p_claim jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms; me int; n int; hand int[]; newhand int[]; p jsonb; nxt int; mult int;
  virt int[] := p_cards; k int := 0; x int; six boolean;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.status <> 'playing' then raise exception '现在不能出牌'; end if;
  select seat into me from ddz_players where room_id = p_room and user_id = uid;
  if me is null or me <> r.turn_seat then raise exception '还没轮到你'; end if;
  if p_cards is null or coalesce(array_length(p_cards, 1), 0) = 0 then raise exception '请选择要出的牌'; end if;
  if (select count(distinct c) from unnest(p_cards) c) <> array_length(p_cards, 1) then raise exception '牌有重复'; end if;
  select cards into hand from ddz_hands where room_id = p_room and user_id = uid;
  if hand is null or not (p_cards <@ hand) then raise exception '你没有这些牌'; end if;

  select count(*) into n from ddz_players where room_id = p_room;
  -- 万能牌：claim.as 按顺序写明每张万能牌当几点（3 到 2，不能当王），换成那个点数再按普通规则检查
  if r.fun = 'wild' then
    for i in 1..array_length(p_cards, 1) loop
      if ddz_card_rank(p_cards[i]) = r.wild then
        x := coalesce((p_claim->'as'->>k)::int, r.wild);
        if x < 3 or x > 15 then raise exception '牌型不合法'; end if;
        virt[i] := (x - 3) * 4;
        k := k + 1;
      end if;
    end loop;
  end if;
  p := _ddz_norm_play(virt, p_claim, case when r.decks <> 14 then r.decks
    when coalesce(r.fun, 'six7') in ('six7', 'big') then 14 when n = 3 then 1 else 2 end);
  if p is null then raise exception '牌型不合法'; end if;
  if r.fun in ('reverse', 'wild') and _ddz_is_special(p) then raise exception '这个玩法没有特殊牌'; end if;
  if not r.allow_special and _ddz_is_special(p) then raise exception '这个房间没有开启特殊牌'; end if;
  if r.fun = 'taboo' and _ddz_kind(p) = r.taboo then
    raise exception '这一局不准出%', case r.taboo when 'pair' then '对子' when 'triple' then '三张和飞机'
      when 'straight' then '顺子和连对' else '炸弹和王炸' end;
  end if;
  if r.last_play is not null and (r.last_play->>'seat')::int <> me
     and not (case when r.fun = 'reverse' then _ddz_beats_rev(p, r.last_play) else _ddz_beats(p, r.last_play) end) then
    raise exception '管不上';
  end if;

  newhand := coalesce(array(select c from unnest(hand) c where c <> all (p_cards)), '{}');
  update ddz_hands set cards = newhand where room_id = p_room and user_id = uid;
  p := p || jsonb_build_object('seat', me, 'cards', to_jsonb(p_cards));
  if k > 0 then p := p || jsonb_build_object('v', (select jsonb_agg(ddz_card_rank(c) order by o) from unnest(virt) with ordinality u(c, o))); end if;
  -- 炸弹、王炸、676767 翻倍，67676767 翻 4 倍；AK47、6767 不翻倍
  mult := least(64, r.multiplier * case
    when r.decks = 14 then 1 -- 娱乐模式不翻倍
    when p->>'t' in ('bomb', 'rocket') then 2
    when p->>'t' = 'b67' and p->>'r' = '3' then 2
    when p->>'t' = 'b67' and p->>'r' = '4' then 4
    else 1 end);  -- 最高 64 倍
  update ddz_players set card_count = coalesce(array_length(newhand, 1), 0), plays = plays + 1,
    last_action = jsonb_strip_nulls(jsonb_build_object('cards', to_jsonb(p_cards), 't', p->>'t', 'v', p->'v'))
  where room_id = p_room and user_id = uid;
  -- 机器人靠这个记牌
  if _ddz_has_bot(p_room) then update ddz_room_secrets set seen = coalesce(seen, '{}') || p_cards where room_id = p_room; end if;
  -- 成就（只算普通模式，有机器人的局不算）
  if r.decks <> 14 and not _ddz_has_bot(p_room) then
    six := p->>'t' = 'b67' or (p->>'t' = 'pair' and p->>'r' = '6.5');
    p_claim := jsonb_strip_nulls(jsonb_build_object(
      'bomb', case when _ddz_power(p) > 0 then 1 end, 'rocket', case when p->>'t' = 'rocket' then 1 end,
      'six7', case when six then 1 end, 'six7max', case when p->>'t' = 'b67' and p->>'r' = '4' then 1 end,
      'ak', case when p->>'t' = 'ak47' then 1 end));
    if p_claim <> '{}'::jsonb then perform _hub_stat(uid, p_claim); end if;
  end if;

  nxt := case when coalesce(array_length(newhand, 1), 0) = 0 then (me + 1) % n else _ddz_next(p_room, me, n) end;
  update ddz_rooms set last_play = p, multiplier = mult, turn_seat = nxt, message = null, gift = false,
    ver = ver + 1, updated_at = now() where id = p_room;

  if coalesce(array_length(newhand, 1), 0) = 0 then
    perform _ddz_finish(p_room, me);
  else
    update ddz_players set last_action = null where room_id = p_room and seat = nxt;
  end if;
end $$;
create or replace function public.ddz_play_cards(p_room uuid, p_cards int[], p_claim jsonb) returns void
language sql security definer set search_path = public as $$ select public._ddz_do_play(p_room, public._hub_uid(), p_cards, p_claim) $$;

-- 投降：地主自己说了算；农民要所有真人队友都同意（机器人默认同意），可以反悔
create or replace function public.ddz_surrender(p_room uuid, p_on boolean default true) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r ddz_rooms; me int; ml int; v int[];
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.status <> 'playing' then raise exception '现在不能投降'; end if;
  select seat into me from ddz_players where room_id = p_room and user_id = uid;
  if me is null then raise exception '你不在这一局里'; end if;
  if me = r.landlord_seat then
    if not coalesce(p_on, true) then return; end if;
    select mole into ml from ddz_room_secrets where room_id = p_room;
    perform _ddz_finish(p_room, (select min(seat) from ddz_players where room_id = p_room and seat <> me and seat is distinct from ml), 'landlord');
    return;
  end if;
  insert into ddz_room_secrets(room_id) values (p_room) on conflict do nothing;
  update ddz_room_secrets set giveup = array_remove(coalesce(giveup, '{}'), me) || case when coalesce(p_on, true) then array[me] else '{}'::int[] end
    where room_id = p_room returning giveup into v;
  if not exists (select 1 from ddz_players where room_id = p_room and not bot and seat <> r.landlord_seat and seat <> all (v)) then
    perform _ddz_finish(p_room, r.landlord_seat, 'farmers');
  else
    -- 只让大家刷新一下；不动 updated_at，免得靠反复点来拖时间
    update ddz_rooms set ver = ver + 1 where id = p_room;
  end if;
end $$;

-- 管理员的「自定义出牌」已经去掉
drop function if exists public.ddz_admin_custom_play(uuid, text, text);

create or replace function public._ddz_do_pass(p_room uuid, uid uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms; me int; n int; nxt int; lp jsonb; c int;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.status <> 'playing' then raise exception '现在不能操作'; end if;
  select seat into me from ddz_players where room_id = p_room and user_id = uid;
  if me is null or me <> r.turn_seat then raise exception '还没轮到你'; end if;
  if r.last_play is null or (r.last_play->>'seat')::int = me then raise exception '你需要出牌'; end if;
  select count(*) into n from ddz_players where room_id = p_room;
  nxt := _ddz_next(p_room, me, n);
  -- 转了一圈没人管（出牌的人自己被跳过也算），下一个人自由出牌
  lp := case when (r.last_play->>'seat')::int in (nxt, (me + 1) % n) then null else r.last_play end;
  if r.decks <> 14 and not _ddz_has_bot(p_room) then perform _hub_stat(uid, '{"pass": 1}'); end if;
  update ddz_players set last_action = '{"pass": true}'::jsonb where room_id = p_room and user_id = uid;
  if r.fun = 'draw' then
    -- 不要就摸一张，牌堆摸完为止
    select pile[1] into c from ddz_room_secrets where room_id = p_room;
    if c is not null then
      update ddz_room_secrets set pile = pile[2:] where room_id = p_room;
      update ddz_hands set cards = cards || c where room_id = p_room and user_id = uid;
      update ddz_players set card_count = card_count + 1, last_action = '{"pass": true, "draw": 1}'::jsonb
        where room_id = p_room and user_id = uid;
    end if;
  elsif r.fun = 'swap' and lp is null and random() < 0.5 then
    -- 一轮打完，一半概率全员把手牌传给下家
    update ddz_hands h set cards = x.cards from (
      select t.user_id, fh.cards from ddz_players f join ddz_hands fh on fh.room_id = f.room_id and fh.user_id = f.user_id
      join ddz_players t on t.room_id = f.room_id and t.seat = (f.seat + 1) % n
      where f.room_id = p_room) x
    where h.room_id = p_room and h.user_id = x.user_id;
    update ddz_players p set card_count = coalesce(array_length(h.cards, 1), 0) from ddz_hands h
      where p.room_id = p_room and h.room_id = p_room and h.user_id = p.user_id;
    update ddz_rooms set message = '乾坤大挪移！所有人的手牌都传给了下家' where id = p_room;
  end if;
  update ddz_players set last_action = null where room_id = p_room and seat = nxt;
  update ddz_rooms set turn_seat = nxt, last_play = lp, ver = ver + 1, updated_at = now(),
    gift = coalesce(r.fun = 'gift', false) and lp is null
  where id = p_room;
end $$;
create or replace function public.ddz_pass_turn(p_room uuid) returns void
language sql security definer set search_path = public as $$ select public._ddz_do_pass(p_room, public._hub_uid()) $$;

-- 一次性取得房间、玩家和自己的手牌
-- 娱乐模式「技能牌」：每人一局一次，轮到自己出牌时用，用完照样要出牌或不要
create or replace function public._ddz_do_skill(p_room uuid, uid uuid, p_target int, p_card int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms; me int; n int; k text; sk jsonb; mine int[]; theirs int[]; tid uuid; c int; res jsonb := '{}';
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.status <> 'playing' or r.fun is distinct from 'skill' then raise exception '现在不能用技能'; end if;
  select seat into me from ddz_players where room_id = p_room and user_id = uid;
  if me is null or me <> r.turn_seat then raise exception '轮到你出牌时才能用技能'; end if;
  select skills->(me::text) into sk from ddz_room_secrets where room_id = p_room;
  if sk is null or (sk->>'used')::boolean then raise exception '你的技能已经用过了'; end if;
  k := sk->>'k';
  select count(*) into n from ddz_players where room_id = p_room;
  if k = 'skip' then p_target := (me + 1) % n; end if;
  if k = 'lead' then
    p_target := null;
    if r.last_play is null then raise exception '现在本来就由你先出'; end if;
  else
    select user_id into tid from ddz_players where room_id = p_room and seat = p_target and seat <> me;
    if tid is null then raise exception '请选一个人'; end if;
  end if;
  select cards into mine from ddz_hands where room_id = p_room and user_id = uid;
  select cards into theirs from ddz_hands where room_id = p_room and user_id = tid;
  if k in ('swap', 'dump') and (p_card is null or not (p_card = any (mine))) then raise exception '请先选一张自己的牌'; end if;

  if k = 'peek' then
    res := jsonb_build_object('cards', to_jsonb(theirs));
  elsif k = 'skip' then
    update ddz_room_secrets set skip = p_target where room_id = p_room;
  elsif k = 'swap' then
    c := theirs[1 + floor(random() * array_length(theirs, 1))::int];
    update ddz_hands set cards = array_remove(cards, p_card) || c where room_id = p_room and user_id = uid;
    update ddz_hands set cards = array_remove(cards, c) || p_card where room_id = p_room and user_id = tid;
  elsif k = 'dump' then
    perform _ddz_give(p_room, uid, tid, p_card);
  elsif k = 'lead' then
    r.last_play := null;
  end if;
  update ddz_room_secrets set skills = jsonb_set(skills, array[me::text, 'used'], 'true') where room_id = p_room;
  update ddz_rooms set last_play = r.last_play, fx = jsonb_build_object('id', r.ver + 1, 'k', k, 'by', me, 'to', p_target),
    ver = ver + 1, updated_at = now() where id = p_room;
  if not _ddz_has_bot(p_room) then perform _hub_stat(uid, '{"skill": 1}'); end if;
  return res;
end $$;
create or replace function public.ddz_use_skill(p_room uuid, p_target int default null, p_card int default null) returns jsonb
language sql security definer set search_path = public as $$ select public._ddz_do_skill(p_room, public._hub_uid(), p_target, p_card) $$;

-- 赢家送礼：其他人都不要、轮到自己重新出牌时，可以先塞一张牌给指定的人，每次拿到牌权只能塞一张
create or replace function public._ddz_do_gift(p_room uuid, uid uuid, p_target int, p_card int) returns void
language plpgsql security definer set search_path = public as $$
declare r ddz_rooms; me int; tid uuid;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.status <> 'playing' or r.fun is distinct from 'gift' then raise exception '现在不能送牌'; end if;
  select seat into me from ddz_players where room_id = p_room and user_id = uid;
  if me is null or me <> r.turn_seat then raise exception '还没轮到你'; end if;
  if not r.gift then raise exception '其他人都不要、轮到你重新出牌时才能送，每次一张'; end if;
  select user_id into tid from ddz_players where room_id = p_room and seat = p_target and seat <> me;
  if tid is null then raise exception '请选一个人'; end if;
  perform _ddz_give(p_room, uid, tid, p_card);
  update ddz_rooms set gift = false, fx = jsonb_build_object('id', r.ver + 1, 'k', 'gift', 'by', me, 'to', p_target),
    ver = ver + 1, updated_at = now() where id = p_room;
end $$;
create or replace function public.ddz_give_card(p_room uuid, p_target int, p_card int) returns void
language sql security definer set search_path = public as $$ select public._ddz_do_gift(p_room, public._hub_uid(), p_target, p_card) $$;

-- ========== 机器人补位 ==========
-- 机器人在数据库里打牌，谁的浏览器都拿不到它的手牌；出牌走上面的 _ddz_do_*，和真人一样检查
create or replace function public._ddz_has_bot(p_room uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from ddz_players where room_id = p_room and bot)
$$;

create or replace function public.ddz_add_bot(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r ddz_rooms; n int; s int; nm text;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.host <> uid then raise exception '只有房主可以加机器人'; end if;
  if r.status in ('bidding', 'playing') then raise exception '对局进行中，不能加机器人'; end if;
  select count(*) into n from ddz_players where room_id = p_room;
  if n >= r.max_players then raise exception '房间已满'; end if;
  select min(g) into s from generate_series(0, r.max_players - 1) g where g not in (select seat from ddz_players where room_id = p_room);
  select x into nm from unnest(array['铁憨憨', '大聪明', '算盘精', '小钢炮', '电饭煲', '咕噜噜', '小短路', '充电宝', '呆头鹅', '算不准', '懵圈圈', '小布丁', '省电模式', '正在加载']) x
    where x not in (select name from ddz_players where room_id = p_room) order by random() limit 1;
  insert into ddz_players(room_id, user_id, seat, name, bot) values (p_room, gen_random_uuid(), s, nm, true);
  perform _ddz_touch(p_room);
end $$;

create or replace function public.ddz_remove_bot(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r ddz_rooms;
begin
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.host <> uid then raise exception '只有房主可以移除机器人'; end if;
  if r.status in ('bidding', 'playing') then raise exception '对局进行中，不能移除机器人'; end if;
  delete from ddz_players where room_id = p_room and user_id = p_user and bot;
  if found then perform _ddz_touch(p_room); end if;
end $$;

-- 每个点数有几张（下标就是点数），万能牌不算在里面
create or replace function public._ddz_bot_count(cards int[], wr int) returns int[]
language plpgsql immutable as $$
declare c int[] := array_fill(0, array[17]); x int; k int;
begin
  foreach x in array coalesce(cards, '{}') loop
    k := public.ddz_card_rank(x);
    if k is distinct from wr then c[k] := c[k] + 1; end if;
  end loop;
  return c;
end $$;

-- 估一手牌有多好：拆成一手一手，大牌和炸弹加分，手数越多越差。返回 [分数, 大概还要出几手]
-- c 每个点数几张；w 几张万能牌；rev 反过来比大小；dk 按几副牌算（14 = 炸弹固定 4 张）；ban 禁牌令
create or replace function public._ddz_bot_eval(c int[], w int, rev boolean, dk int, ban text) returns numeric[]
language plpgsql immutable as $$
declare
  v float8 := w * 6; g int := 0; cap int := 0; i int; j int; k int; two int; ones int; tris int; run int := 0; total int := w;
  gain float8; best float8; a int; b int;
begin
  foreach k in array c loop total := total + k; end loop;
  if total = 0 then return array[1000, 0]; end if;
  if ban is distinct from 'bomb' then
    if c[16] > 0 and c[17] > 0 then
      g := 1;
      if dk = 2 and c[16] = 2 and c[17] = 2 then v := v + 28; c[16] := 0; c[17] := 0;
      else v := v + 21; c[16] := c[16] - 1; c[17] := c[17] - 1; end if;
    end if;
    for i in 3..15 loop
      if c[i] >= 4 then
        k := case when dk = 14 then c[i] / 4 else 1 end;
        g := g + k;
        v := v + k * (12 + (case when rev then 20 - i else i end) * .3) + case when dk = 14 then 0 else (c[i] - 4) * 4 end;
        c[i] := case when dk = 14 then c[i] % 4 else 0 end;
      end if;
    end loop;
  end if;
  if ban is distinct from 'straight' then
    loop -- 顺子：能带走的单张越多越好，尽量不拆对子和三张
      best := 0;
      for i in 3..10 loop
        ones := 0; two := 0; tris := 0;
        for j in i..14 loop
          k := c[j];
          exit when k = 0;
          if k = 1 then ones := ones + 1; elsif k = 2 then two := two + 1; else tris := tris + 1; end if;
          if j - i >= 4 then
            gain := ones - 1 - tris * 1.1 - two * .35;
            if gain > best then best := gain; a := i; b := j; end if;
          end if;
        end loop;
      end loop;
      exit when best <= 0;
      for j in a..b loop c[j] := c[j] - 1; end loop;
      g := g + 1; v := v + ((case when rev then 20 - b else b end) - 10) * .4;
    end loop;
    loop -- 连对
      best := 0;
      for i in 3..12 loop
        two := 0; tris := 0;
        for j in i..14 loop
          k := c[j];
          exit when k < 2;
          if k = 2 then two := two + 1; else tris := tris + 1; end if;
          if j - i >= 2 then
            gain := two - 1 - tris * 1.1;
            if gain > best then best := gain; a := i; b := j; end if;
          end if;
        end loop;
      end loop;
      exit when best <= 0;
      for j in a..b loop c[j] := c[j] - 2; end loop;
      g := g + 1; v := v + ((case when rev then 20 - b else b end) - 10) * .4;
    end loop;
  end if;
  if ban is distinct from 'triple' then
    for i in 3..15 loop
      if c[i] >= 3 then
        cap := cap + 1;                                 -- 每个三张能带走一张单牌或一个对子
        if run = 0 or i = 15 then g := g + 1; end if;   -- 连着的三张算一手飞机
        run := run + 1; c[i] := c[i] - 3;
        v := v + ((case when rev then 20 - i else i end) - 10) * .5;
      else run := 0; end if;
    end loop;
  end if;
  for k in 3..17 loop -- 剩下的单张、对子，从小到大
    i := case when rev then 20 - k else k end;
    while c[i] > 0 loop
      if c[i] >= 2 and ban is distinct from 'pair' then
        if cap > 0 and k <= 12 then cap := cap - 1; else g := g + 1; v := v + (k - 10) * 1.1; end if;
        c[i] := c[i] - 2;
      else
        if cap > 0 and k <= 13 then cap := cap - 1; else g := g + 1; v := v + k - 10; end if;
        c[i] := c[i] - 1;
      end if;
    end loop;
  end loop;
  g := greatest(g, 1);
  return array[v - 7 * g + case g when 1 then 10 when 2 then 4 else 0 end, g];
end $$;

-- 三带、飞机、四带二带什么：按 ord 的顺序拿 q 份，每份 size 张，跳过点数 a 到 b；不够就返回 null
create or replace function public._ddz_bot_kick(x int[], c int[], ord int[], a int, b int, q int, size int, skip int) returns int[]
language plpgsql immutable as $$
declare i int; have int;
begin
  foreach i in array coalesce(ord, '{}') loop
    if i between a and b then continue; end if;
    if skip > 0 then skip := skip - 1; continue; end if;
    have := c[i];
    while q > 0 and have >= size loop x[i] := x[i] + size; have := have - size; q := q - 1; end loop;
    exit when q = 0;
  end loop;
  return case when q = 0 then x end;
end $$;

-- 列出值得考虑的出法：need 是每个点数要几张，不够的用万能牌补。lt 是上家的牌型（空 = 自由出牌），大小由外面再比
create or replace function public._ddz_bot_moves(c int[], w int, wr int, dk int, sp boolean, rev boolean, lt text, ln int)
returns table(t text, r numeric, n int, need int[])
language plpgsql immutable as $$
declare z int[] := array_fill(0, array[17]); x int[]; i int; a int; b int; k int; miss int; ks int[]; kp int[]; sk int; w1 int := least(w, 1);
begin
  if lt is null or lt in ('single', 'ak47', 'b67') then
    t := 'single'; n := 1;
    for i in 3..17 loop
      if c[i] > 0 or (w > 0 and i in (wr, 15)) then r := i; need := z; need[i] := 1; return next; end if;
    end loop;
  end if;
  if lt is null or lt in ('pair', 'ak47', 'b67') then
    t := 'pair'; n := 1;
    for i in 3..17 loop
      if c[i] >= 2 or (i <= 15 and c[i] = 1 and w > 0) or (i = wr and w >= 2) then r := i; need := z; need[i] := 2; return next; end if;
    end loop;
    if sp and c[6] > 0 and c[7] > 0 then r := 6.5; need := z; need[6] := 1; need[7] := 1; return next; end if; -- 67
  end if;
  if lt is null or lt in ('triple1', 'triple2', 'plane1', 'plane2', 'four2', 'four22') then
    select array_agg(q order by (case when c[q] = 1 then 0 when c[q] = 2 then 4 when c[q] = 3 then 7 else 14 end) + (case when rev then 20 - q else q end) * .45)
      into ks from generate_series(3, 17) q where c[q] > 0;
    select array_agg(q order by (case when c[q] = 2 then 0 when c[q] = 3 then 4 else 14 end) + (case when rev then 20 - q else q end) * .45)
      into kp from generate_series(3, 17) q where c[q] >= 2;
  end if;
  if lt is null or lt in ('triple', 'triple1', 'triple2') then
    n := 1;
    for i in 3..15 loop
      if c[i] + w1 < 3 or c[i] < 2 then continue; end if;
      x := z; x[i] := 3; r := i;
      if lt is null or lt = 'triple' then t := 'triple'; need := x; return next; end if;
      for sk in 0..1 loop
        if lt is null or lt = 'triple1' then need := public._ddz_bot_kick(x, c, ks, i, i, 1, 1, sk); if need is not null then t := 'triple1'; return next; end if; end if;
        if lt is null or lt = 'triple2' then need := public._ddz_bot_kick(x, c, kp, i, i, 1, 2, sk); if need is not null then t := 'triple2'; return next; end if; end if;
      end loop;
    end loop;
  end if;
  if lt is null or lt = 'straight' then
    t := 'straight';
    for a in 3..10 loop
      x := z; miss := 0;
      for b in a..14 loop
        if c[b] = 0 then miss := miss + 1; end if;
        exit when miss > w1;
        x[b] := 1;
        if b - a >= 4 and (ln is null or ln = b - a + 1) then r := b; n := b - a + 1; need := x; return next; end if;
      end loop;
    end loop;
  end if;
  if lt is null or lt = 'pairs' then
    t := 'pairs';
    for a in 3..12 loop
      x := z; miss := 0;
      for b in a..14 loop
        miss := miss + greatest(0, 2 - c[b]);
        exit when miss > w1;
        x[b] := 2;
        if b - a >= 2 and (ln is null or ln = b - a + 1) then r := b; n := b - a + 1; need := x; return next; end if;
      end loop;
    end loop;
  end if;
  if lt is null or lt in ('plane', 'plane1', 'plane2') then
    for a in 3..13 loop
      x := z; miss := 0;
      for b in a..14 loop
        miss := miss + greatest(0, 3 - c[b]);
        exit when miss > w1;
        x[b] := 3; n := b - a + 1; r := b;
        if n < 2 or (ln is not null and ln <> n) then continue; end if;
        -- 666777 当 676767 出更大，不当飞机
        if (lt is null or lt = 'plane') and not (sp and a = 6 and b = 7) then t := 'plane'; need := x; return next; end if;
        if lt is null or lt = 'plane1' then need := public._ddz_bot_kick(x, c, ks, a, b, n, 1, 0); if need is not null then t := 'plane1'; return next; end if; end if;
        if lt is null or lt = 'plane2' then need := public._ddz_bot_kick(x, c, kp, a, b, n, 2, 0); if need is not null then t := 'plane2'; return next; end if; end if;
      end loop;
    end loop;
  end if;
  n := 1;
  if dk = 1 and (lt is null or lt in ('four2', 'four22')) then
    for i in 3..15 loop
      if c[i] < 4 then continue; end if;
      x := z; x[i] := 4; r := i;
      if lt is null or lt = 'four2' then need := public._ddz_bot_kick(x, c, ks, i, i, 2, 1, 0); if need is not null then t := 'four2'; return next; end if; end if;
      if lt is null or lt = 'four22' then need := public._ddz_bot_kick(x, c, kp, i, i, 2, 2, 0); if need is not null then t := 'four22'; return next; end if; end if;
    end loop;
  end if;
  if sp and (lt is null or lt in ('single', 'pair', 'triple', 'triple1', 'triple2', 'ak47', 'b67')) then
    if c[14] > 0 and c[13] > 0 and c[4] > 0 and c[7] > 0 then
      t := 'ak47'; r := 14; need := z; need[14] := 1; need[13] := 1; need[4] := 1; need[7] := 1; return next;
    end if;
    if c[6] >= 2 and c[7] >= 2 then t := 'b67'; r := 2; need := z; need[6] := 2; need[7] := 2; return next; end if;
  end if;
  -- 炸弹这一类，什么时候都可以考虑
  if sp then
    for k in 3..4 loop
      if c[6] >= k and c[7] >= k then t := 'b67'; r := k; need := z; need[6] := k; need[7] := k; return next; end if;
    end loop;
  end if;
  t := 'bomb';
  for i in 3..15 loop
    if c[i] < 2 then continue; end if;
    for k in 4..(case when dk = 14 then least(4, c[i]) else c[i] + least(w, 2) end) loop
      r := i; need := z; need[i] := k; return next;
    end loop;
  end loop;
  if c[16] > 0 and c[17] > 0 then
    t := 'rocket'; r := 17; need := z; need[16] := 1; need[17] := 1; return next;
    if dk = 2 and c[16] = 2 and c[17] = 2 then need[16] := 2; need[17] := 2; return next; end if;
  end if;
end $$;

-- 轮到机器人出牌时挑一手：返回 {cards, claim, u}；没有 cards 就是不要。u 到 900 以上表示这一手能打完
create or replace function public._ddz_bot_pick(r public.ddz_rooms, b public.ddz_players) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  hand int[]; seen int[]; ml int; n int; dk int; d int; rev boolean := coalesce(r.fun = 'reverse', false); wr int := case when r.fun = 'wild' then r.wild end;
  sp boolean := r.allow_special and coalesce(r.fun, '') not in ('reverse', 'wild'); ban text := case when r.fun = 'taboo' then r.taboo end;
  lp jsonb := case when (r.last_play->>'seat')::int <> b.seat then r.last_play end; lt text := lp->>'t'; ls numeric; lpow int := 0;
  c int[]; c2 int[]; w int; used int; len int; i int; k int; m record; p jsonb; e numeric[]; u numeric; st numeric; pow int; top boolean;
  foe_min int; ally_min int; ally boolean := false; lcnt int; nfoe boolean; ncnt int; mine int; pass numeric;
  un int[] := array_fill(0, array[17]); best numeric := -100000; bm record; got boolean := false; cards int[]; sub int[] := '{}';
begin
  select h.cards into hand from ddz_hands h where h.room_id = r.id and h.user_id = b.user_id;
  select x.mole, x.seen into ml, seen from ddz_room_secrets x where x.room_id = r.id;
  select count(*) into n from ddz_players where room_id = r.id;
  d := case when r.decks <> 14 then r.decks when n = 3 then 1 else 2 end;
  dk := case when coalesce(r.fun, case when r.decks = 14 then 'six7' end) in ('six7', 'big') then 14 else d end;
  c := _ddz_bot_count(hand, wr);
  mine := array_length(hand, 1);
  w := mine; for i in 3..17 loop w := w - c[i]; end loop;

  -- 谁是一伙的：暗地主和地主互相知道，其他农民以为大家都是农民
  select min(x.card_count) filter (where not x.ally), min(x.card_count) filter (where x.ally),
         max(x.card_count) filter (where x.seat = (lp->>'seat')::int), bool_or(x.ally) filter (where x.seat = (lp->>'seat')::int),
         bool_or(not x.ally) filter (where x.seat = (b.seat + 1) % n), max(x.card_count) filter (where x.seat = (b.seat + 1) % n)
    into foe_min, ally_min, lcnt, ally, nfoe, ncnt
    from (select q.seat, q.card_count, case when b.seat = r.landlord_seat then q.seat is not distinct from ml
            when b.seat = ml then q.seat = r.landlord_seat else q.seat <> r.landlord_seat end as ally
          from ddz_players q where q.room_id = r.id and q.seat <> b.seat) x;
  if lp is not null and lt <> 'custom' then
    ls := (lp->>'r')::numeric; if rev then ls := 20 - ls; end if;
    lpow := _ddz_power(lp);
    -- 暗地主前期偶尔压一下地主，装成农民；下家是对手、只剩一张时，队友的小单张也要顶上去
    if ally and lpow = 0 and ls < 13 and lcnt > 2
       and ((b.seat = ml and lcnt > 8 and random() < .4) or (nfoe and ncnt = 1 and lt = 'single')) then ally := false; lcnt := 9; end if;
  end if;

  -- 外面还有哪些牌没出现
  c2 := _ddz_bot_count(hand || coalesce(seen, '{}'), null);
  for i in 3..17 loop
    un[i] := case when i > 15 then d when r.fun = 'six7' then (case when i in (6, 7) then 27 * d else 0 end)
      when r.fun = 'big' then (case when i >= 10 then 99 else 0 end) else 4 * d end - c2[i];
  end loop;

  if lt is distinct from 'custom' then
    for m in select * from _ddz_bot_moves(c, w, wr, dk, sp, rev, lt, (lp->>'n')::int) loop
      c2 := c; used := 0; len := 0;
      for i in 3..17 loop
        k := m.need[i];
        if k > 0 then len := len + k; c2[i] := greatest(0, c[i] - k); used := used + greatest(0, k - c[i]); end if;
      end loop;
      if used > w then continue; end if;
      p := jsonb_build_object('t', m.t, 'r', m.r, 'n', m.n, 'len', len);
      if ban is not null and _ddz_kind(p) = ban then continue; end if;
      if lp is not null and not (case when rev then _ddz_beats_rev(p, lp) else _ddz_beats(p, lp) end) then continue; end if;
      e := _ddz_bot_eval(c2, w - used, rev, dk, ban);
      u := e[1];
      if u < 900 then
        pow := _ddz_power(p); st := case when rev then 20 - m.r else m.r end;
        -- 这一手别人还管不管得上（不算炸弹）
        k := case m.t when 'single' then 1 when 'pair' then 2 when 'triple' then 3 when 'triple1' then 3 when 'triple2' then 3 else 0 end;
        top := pow >= 4 or k > 0;
        if k > 0 then
          for i in 3..17 loop
            if un[i] >= k and (case when rev then 20 - i else i end) > st then top := false; exit; end if;
          end loop;
        end if;
        if e[2] <= 1 then u := u + case when top then 26 when pow > 0 then 14 else 0 end;
        elsif e[2] = 2 and top then u := u + 5; end if;
        -- 对手快出完了：别出小单张、小对子
        if foe_min = 1 and m.t = 'single' and not top then u := u - (17 - st) * 1.5;
        elsif foe_min = 2 and m.t = 'pair' and not top then u := u - (16 - st) * .5; end if;
        if lp is null then
          u := u + least(len - 1, 11) * 1.3;  -- 自己先出：长的牌先走
          if pow > 0 then u := u - 5 - least(len - 1, 11) * 1.3; end if;
          if m.t in ('four2', 'four22') then u := u - 9; end if;     -- 炸弹留着，不急着四带二
          if foe_min = 1 and m.t = 'single' and not top then u := u - 16;
          elsif foe_min = 2 and m.t = 'pair' and not top then u := u - 4; end if;
          if ally_min = 1 and foe_min > 1 and m.t = 'single' then u := u + 14 - st * .6; end if; -- 送队友走
        elsif ally then
          if pow > 0 or st > 13 or ls >= 11 or lcnt <= 4 or m.t in ('ak47', 'b67') then continue; end if; -- 队友的大牌不压
          u := u - 4;
        else
          if pow > 0 and lpow = 0 then u := u - case when lcnt <= 3 then 0 when lcnt <= 6 or foe_min <= 3 or mine <= 8 then 3 else 9 end; end if;
          if k in (1, 2) and st >= 15 and ls < 12 and lcnt > 7 and mine > 7 then u := u - 6; end if;
        end if;
      end if;
      u := u + random() * .8;
      if u > best then best := u; bm := m; got := true; end if;
    end loop;
  end if;

  if not got then return '{}'::jsonb; end if;
  if lp is not null and best < 900 then
    pass := (_ddz_bot_eval(c, w, rev, dk, ban))[1] + case when ally then 3 when lcnt <= 2 then -28 when lcnt <= 5 then -14 when lcnt <= 9 then -8 else -5 end
      - case when r.fun = 'draw' then 3 else 0 end;
    if pass >= best then return '{}'::jsonb; end if;
  end if;

  -- 按点数把牌挑出来，不够的用万能牌补，补成几点写在 as 里
  select array_agg(x.q) into cards from (
    select q, ddz_card_rank(q) as rk, row_number() over (partition by ddz_card_rank(q) order by random()) as o from unnest(hand) q) x
    where x.rk is distinct from wr and x.o <= bm.need[x.rk];
  for i in 3..15 loop
    for k in 1..(bm.need[i] - c[i]) loop sub := sub || i; end loop;
  end loop;
  if array_length(sub, 1) > 0 then
    cards := coalesce(cards, '{}') || array(select q from unnest(hand) q where ddz_card_rank(q) = wr limit array_length(sub, 1));
  end if;
  return jsonb_build_object('cards', to_jsonb(cards), 'u', best, 'claim', jsonb_build_object('t', bm.t, 'r', bm.r, 'n', bm.n, 'as', to_jsonb(sub)));
end $$;

-- 最想扔掉的一张牌（送人、换牌、甩锅用）；返回 [牌, 扔掉以后分数涨多少]
create or replace function public._ddz_bot_junk(hand int[]) returns numeric[]
language plpgsql immutable set search_path = public as $$
declare c int[] := _ddz_bot_count(hand, null); c2 int[]; i int; x numeric; b numeric := -1000; k int := 0;
begin
  for i in 3..17 loop
    if c[i] = 0 then continue; end if;
    c2 := c; c2[i] := c2[i] - 1;
    x := (_ddz_bot_eval(c2, 0, false, 2, null))[1];
    if x > b then b := x; k := i; end if;
  end loop;
  return array[(select q from unnest(hand) q where ddz_card_rank(q) = k limit 1), b - (_ddz_bot_eval(c, 0, false, 2, null))[1]];
end $$;

-- 叫分：和从没见过的牌里随便抓的 15 手比一比，强得越多叫得越高
create or replace function public._ddz_bot_bid(r public.ddz_rooms, b public.ddz_players) returns int
language plpgsql security definer set search_path = public as $$
declare
  hand int[]; rest int[]; rev boolean := coalesce(r.fun = 'reverse', false); wr int := case when r.fun = 'wild' then r.wild end;
  me numeric; x numeric; win int := 0; i int; h int[]; w int; dk int; want int;
begin
  select q.cards into hand from ddz_hands q where q.room_id = r.id and q.user_id = b.user_id;
  select array_agg(y.q) into rest from (
    select unnest(o.cards) as q from ddz_hands o where o.room_id = r.id and o.user_id <> b.user_id
    union all select unnest(s.bottom || coalesce(s.pile, '{}')) from ddz_room_secrets s where s.room_id = r.id) y;
  dk := case when r.fun in ('six7', 'big') then 14 when r.decks = 1 or (r.decks = 14 and (select count(*) from ddz_players where room_id = r.id) = 3) then 1 else 2 end;
  for i in 0..15 loop
    h := case when i = 0 then hand else array(select q from unnest(rest) q order by random() limit array_length(hand, 1)) end;
    select count(*) into w from unnest(h) q where ddz_card_rank(q) = wr;
    x := (_ddz_bot_eval(_ddz_bot_count(h, wr), w, rev, dk, r.taboo))[1];
    if i = 0 then me := x; elsif me > x then win := win + 1; end if;
  end loop;
  want := case when win >= 12 then 3 when win >= 10 then 2 when win >= 7 then 1 else 0 end;
  return case when want > r.bid then want else 0 end;
end $$;

-- 让机器人走一步。房间里的人（或观战的人）看到轮到机器人就会叫它；ver 对不上说明别人已经叫过了
-- 到时间了还没动：叫分算不叫，能不要就不要；轮到他先出（不能不要）就出最小的一张。
-- 房间里谁的网页叫都行，时间由数据库算，带着 ver 只会走一次
create or replace function public.ddz_turn_timeout(p_room uuid, p_ver int) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r ddz_rooms; p ddz_players; c int; act text;
begin
  if not exists (select 1 from ddz_players where room_id = p_room and user_id = uid)
     and not exists (select 1 from ddz_spectators where room_id = p_room and user_id = uid) then return null; end if;
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.ver is distinct from p_ver or coalesce(_ddz_turn_left(r), 1) > 0 then return null; end if;
  select * into p from ddz_players where room_id = p_room and seat = r.turn_seat;
  if r.status = 'bidding' then
    perform _ddz_do_bid(p_room, p.user_id, 0);
    act := 'bid';
  elsif r.last_play is not null and (r.last_play->>'seat')::int <> p.seat then
    perform _ddz_do_pass(p_room, p.user_id);
    act := 'pass';
  else
    -- 「倒反天罡」里点数越大越小；万能牌尽量留着
    select q into c from ddz_hands h, unnest(h.cards) q where h.room_id = p_room and h.user_id = p.user_id
      order by ddz_card_rank(q) is not distinct from r.wild, case when r.fun = 'reverse' then -ddz_card_rank(q) else ddz_card_rank(q) end limit 1;
    perform _ddz_do_play(p_room, p.user_id, array[c], jsonb_build_object('t', 'single', 'r', ddz_card_rank(c), 'n', 1));
    act := 'play';
  end if;
  update ddz_players set last_action = last_action || '{"late": true}' where room_id = p_room and user_id = p.user_id;
  return act;
end $$;

create or replace function public.ddz_bot_step(p_room uuid, p_ver int) returns text
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := _hub_uid(); r ddz_rooms; b ddz_players; n int; m jsonb; k text; nxt int; foe int; fcnt int; ncnt int; lcnt int; lseat int;
  junk numeric[]; hand int[]; lead boolean; vs boolean;
begin
  if not exists (select 1 from ddz_players where room_id = p_room and user_id = uid)
     and not exists (select 1 from ddz_spectators where room_id = p_room and user_id = uid) then return null; end if;
  select * into r from ddz_rooms where id = p_room for update;
  if not found or r.status not in ('bidding', 'playing') or r.ver is distinct from p_ver or r.updated_at > now() - interval '0.7 seconds' then return null; end if;
  select * into b from ddz_players where room_id = p_room and seat = r.turn_seat and bot;
  if not found then return null; end if;
  if r.status = 'bidding' then
    perform _ddz_do_bid(p_room, b.user_id, _ddz_bot_bid(r, b));
    return 'bid';
  end if;

  m := _ddz_bot_pick(r, b);
  lseat := (r.last_play->>'seat')::int;
  lead := lseat is null or lseat = b.seat;
  -- 先看要不要送牌、用技能；一次只做一件事，做完还轮到它
  if r.fun in ('skill', 'gift') and coalesce((m->>'u')::numeric, 0) < 900 then
    select count(*) into n from ddz_players where room_id = p_room;
    select cards into hand from ddz_hands where room_id = p_room and user_id = b.user_id;
    -- 对手里牌最少的那个
    select seat, card_count into foe, fcnt from ddz_players
      where room_id = p_room and seat <> b.seat and (b.seat = r.landlord_seat or seat = r.landlord_seat) order by card_count, random() limit 1;
    junk := _ddz_bot_junk(hand);
    if r.gift and array_length(hand, 1) > 1 and junk[2] > 1 then
      begin
        perform _ddz_do_gift(p_room, b.user_id, foe, junk[1]::int);
        return 'gift';
      exception when others then null; end; -- 送不了就算了，直接出牌，不能卡住
    end if;
    select skills->(b.seat::text)->>'k' into k from ddz_room_secrets where room_id = p_room and not (skills->(b.seat::text)->>'used')::boolean;
    nxt := (b.seat + 1) % n;
    select card_count into ncnt from ddz_players where room_id = p_room and seat = nxt;
    select card_count into lcnt from ddz_players where room_id = p_room and seat = lseat;
    vs := b.seat = r.landlord_seat or lseat = r.landlord_seat;
    if (case k
         when 'lead' then not lead and m->'cards' is null and vs and (lcnt <= 8 or random() < .4)
         when 'skip' then (b.seat = r.landlord_seat or nxt = r.landlord_seat) and (ncnt <= 5 or random() < .2)
         when 'peek' then random() < .5
         when 'dump' then array_length(hand, 1) > 2 and junk[2] > 1 and (fcnt <= 3 or random() < .35)
         when 'swap' then array_length(hand, 1) > 1 and junk[2] > 1 and random() < .4
         else false end) then
      begin
        perform _ddz_do_skill(p_room, b.user_id, foe, junk[1]::int);
        return 'skill';
      exception when others then null; end;
    end if;
  end if;

  if m->'cards' is null and not lead then
    perform _ddz_do_pass(p_room, b.user_id);
    return 'pass';
  end if;
  begin
    perform _ddz_do_play(p_room, b.user_id, array(select jsonb_array_elements_text(m->'cards')::int), m->'claim');
    return 'play';
  exception when others then
    -- 万一算错了也不能卡住：能不要就不要，不然出最小的一张
    if not lead then
      perform _ddz_do_pass(p_room, b.user_id);
    else
      select array[q] into hand from ddz_hands h, unnest(h.cards) q where h.room_id = p_room and h.user_id = b.user_id order by ddz_card_rank(q) limit 1;
      perform _ddz_do_play(p_room, b.user_id, hand, jsonb_build_object('t', 'single', 'r', ddz_card_rank(hand[1]), 'n', 1));
    end if;
    return 'fallback';
  end;
end $$;

create or replace function public.ddz_get_state(p_room uuid) returns jsonb
language plpgsql security definer set search_path = public stable as $$
declare uid uuid := _hub_uid();
  -- 管理员观战（不是这个房间的玩家）时可以看到所有人的手牌；娱乐模式「全员透视」谁都能看
  see_all boolean := _hub_is_admin() and not exists (select 1 from ddz_players where room_id = p_room and user_id = uid);
begin
  return jsonb_build_object(
    'room', (select to_jsonb(r) from ddz_rooms r where r.id = p_room),
    'turn_left', (select _ddz_turn_left(r) from ddz_rooms r where r.id = p_room),
    'rate', (select _ddz_rate(r) from ddz_rooms r where r.id = p_room), -- 这局实际每分多少豆
    'rate_cap', _ddz_cap(_ddz_min_beans(p_room)), -- 按资产最多能设多少
    'rate_need', (select _ddz_need(_ddz_rate(r)) from ddz_rooms r where r.id = p_room), -- 要多少豆才能进来
    'all_hands', case when see_all or exists (select 1 from ddz_rooms where id = p_room and fun = 'open' and status in ('bidding', 'playing')) then
      coalesce((select jsonb_object_agg(p.seat::text, to_jsonb(h.cards))
                from ddz_players p join ddz_hands h on h.room_id = p.room_id and h.user_id = p.user_id
                where p.room_id = p_room), '{}'::jsonb) end,
    'players', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('beans', case when not p.bot then coalesce(w.beans, 10000) end, 'title', _hub_title(p.user_id), 'look', _hub_look(p.user_id),
                           'is_admin', exists (select 1 from hub_admins ad where ad.user_id = p.user_id)) order by p.seat)
                         from ddz_players p left join hub_wallets w on w.user_id = p.user_id where p.room_id = p_room), '[]'::jsonb),
    'hand', (select to_jsonb(h.cards) from ddz_hands h where h.room_id = p_room and h.user_id = uid),
    -- 暗地主是谁：只告诉地主、暗地主自己（和观战的管理员）
    'mole', (select x.mole from ddz_room_secrets x join ddz_rooms r on r.id = x.room_id
             where x.room_id = p_room and r.status = 'playing' and (see_all or exists (select 1 from ddz_players p
               where p.room_id = p_room and p.user_id = uid and p.seat in (x.mole, r.landlord_seat)))),
    'skill', (select x.skills->(p.seat::text) from ddz_room_secrets x join ddz_players p on p.room_id = x.room_id and p.user_id = uid
              where x.room_id = p_room),
    -- 投降：地主只看得到自己能投降；农民看得到哪些队友想投降、一共要几个人同意
    'giveup', (select case when p.seat = r.landlord_seat then '{"seats": [], "need": 1}'::jsonb else jsonb_build_object(
                 'seats', coalesce(to_jsonb(x.giveup), '[]'::jsonb),
                 'need', (select count(*) from ddz_players q where q.room_id = p_room and not q.bot and q.seat <> r.landlord_seat)) end
               from ddz_rooms r join ddz_players p on p.room_id = r.id and p.user_id = uid left join ddz_room_secrets x on x.room_id = r.id
               where r.id = p_room and r.status = 'playing'),
    'spectators', coalesce((select jsonb_agg(jsonb_build_object('user_id', sp.user_id, 'name', sp.name) order by sp.last_seen)
                            from ddz_spectators sp where sp.room_id = p_room and sp.last_seen > now() - interval '60 seconds'), '[]'::jsonb)
  );
end $$;


-- ========== 观战 ==========
-- 进入观战（也用作心跳：观战页面每 20 秒调用一次）。返回 'player' 表示你本来就是这个房间的玩家
create or replace function public.ddz_spectate_room(p_room uuid, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); nm text := _hub_name_for(uid, p_name); fresh boolean;
begin
  if not exists (select 1 from ddz_rooms where id = p_room) then raise exception '房间不存在'; end if;
  if exists (select 1 from ddz_players where room_id = p_room and user_id = uid) then return 'player'; end if;
  delete from ddz_spectators where user_id = uid and room_id <> p_room;
  delete from ddz_spectators where last_seen < now() - interval '10 minutes';
  fresh := not exists (select 1 from ddz_spectators where room_id = p_room and user_id = uid and last_seen > now() - interval '60 seconds');
  insert into ddz_spectators(room_id, user_id, name) values (p_room, uid, nm)
    on conflict (room_id, user_id) do update set name = excluded.name, last_seen = now();
  if fresh then perform _ddz_touch(p_room); end if;
  return 'ok';
end $$;

create or replace function public.ddz_leave_spectate(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from ddz_spectators where room_id = p_room and user_id = _hub_uid();
  if found then perform _ddz_touch(p_room); end if;
end $$;

-- ========== 聊天 ==========
create or replace function public.ddz_send_message(p_room uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); nm text; t text := btrim(coalesce(p_text, '')); m ddz_messages; spec boolean := false;
begin
  select name into nm from ddz_players where room_id = p_room and user_id = uid;
  if nm is null then
    select name into nm from ddz_spectators where room_id = p_room and user_id = uid;
    spec := nm is not null;
  end if;
  if nm is null then raise exception '你不在这个房间'; end if;
  if t = '' then raise exception '消息不能为空'; end if;
  if length(t) > 100 then raise exception '消息最多 100 个字'; end if;
  -- 防刷屏：10 秒内最多 5 条（管理员不受限制）
  if not _hub_is_admin() and (select count(*) from ddz_messages where user_id = uid and created_at > now() - interval '10 seconds') >= 5 then
    raise exception '发太快了，歇一会儿';
  end if;
  insert into ddz_messages(room_id, user_id, name, text, spectator, bub) values (p_room, uid, nm, t, spec, _hub_look(uid)->>'c') returning * into m;
  -- 每个房间只保留最近 200 条
  delete from ddz_messages where room_id = p_room
    and id < (select id from ddz_messages where room_id = p_room order by id desc offset 199 limit 1);
  return to_jsonb(m);
end $$;

-- 管理员发照片：所有人的牌桌中间会放大展示 3 秒
create or replace function public.ddz_send_photo(p_room uuid, p_data text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); nm text; m ddz_messages; spec boolean := false;
begin
  if not _hub_is_admin() then raise exception '只有管理员能发照片'; end if;
  select name into nm from ddz_players where room_id = p_room and user_id = uid;
  if nm is null then
    select name into nm from ddz_spectators where room_id = p_room and user_id = uid;
    spec := nm is not null;
  end if;
  if nm is null then raise exception '你不在这个房间'; end if;
  if length(coalesce(p_data, '')) > 700000 then raise exception '照片太大了'; end if;
  if coalesce(p_data, '') !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$' then raise exception '照片格式不对'; end if;
  insert into ddz_messages(room_id, user_id, name, text, spectator, photo) values (p_room, uid, nm, '[照片]', spec, true) returning * into m;
  insert into ddz_photos(message_id, room_id, data) values (m.id, p_room, p_data);
  -- 每个房间只保留最近 20 张照片、200 条消息
  delete from ddz_photos where room_id = p_room
    and message_id < (select message_id from ddz_photos where room_id = p_room order by message_id desc offset 19 limit 1);
  delete from ddz_messages where room_id = p_room
    and id < (select id from ddz_messages where room_id = p_room order by id desc offset 199 limit 1);
  return to_jsonb(m);
end $$;

create or replace function public.ddz_get_photo(p_id bigint) returns text
language plpgsql stable security definer set search_path = public as $$
begin
  perform _hub_uid();
  return (select data from ddz_photos where message_id = p_id);
end $$;

-- ========== 欢乐豆 ==========
-- 签到按洛杉矶时间算。以前按北京时间记日期，会比洛杉矶早一天：记成「明天」的改回今天，不然明天会领不了
update public.hub_wallets set last_claim = (now() at time zone 'America/Los_Angeles')::date where last_claim > (now() at time zone 'America/Los_Angeles')::date;
-- 每日签到领多少：资产的 5%，周六、周日 10%，取最接近的整数档，最少 1000
drop function if exists public._hub_daily(int);
create or replace function public._hub_weekend(d date default (now() at time zone 'America/Los_Angeles')::date) returns boolean
language sql stable as $$ select extract(isodow from d) >= 6 $$;
create or replace function public._hub_daily(b int, d date default (now() at time zone 'America/Los_Angeles')::date) returns int
language sql stable as $$
  select v from unnest(array[1000, 5000, 10000, 20000, 30000, 50000, 100000, 200000, 300000, 500000, 1000000, 2000000, 3000000, 5000000, 10000000, 20000000, 30000000, 50000000]) v
  order by abs(v - b * case when public._hub_weekend(d) then 0.1 else 0.05 end), v desc limit 1
$$;
-- 这段时间里转账的净收入（负数是转出去的多）
create or replace function public._hub_net_in(u uuid, span interval) returns bigint
language sql stable security definer set search_path = public as $$
  select coalesce(sum(case when to_id = u then amount else -amount end), 0)::bigint from hub_transfers where (to_id = u or from_id = u) and at > now() - span
$$;
-- 签到按多少资产算：24 小时内别人转来的先不算，免得一笔豆传一圈每人都拿来签到
create or replace function public._hub_claim_base(u uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, beans - greatest(0, _hub_net_in(u, interval '24 hours')))::int from hub_wallets where user_id = u
$$;
drop function if exists public.hub_my_wallet();
create or replace function public.hub_my_wallet(p_name text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); v_reset boolean; v_relief int := 0; v_spent bigint; v_last timestamptz; v_out bigint; v_in jsonb;
begin
  perform _hub_wallet(uid, case when p_name is null or exists (select 1 from hub_wallets where user_id = uid and name is not null) then null else _hub_clean_name(p_name) end);
  update hub_allowed_users set ip = coalesce(_hub_req_ip(), ip), last_seen = now() where user_id = uid;
  -- 名字被管理员重置过：告诉本人新名字，之后可以自己再改
  select name_reset into v_reset from hub_wallets where user_id = uid;
  if v_reset then update hub_wallets set name_reset = false where user_id = uid; end if;
  -- 救济金：亏到不足 10000 豆就发 50000，7 天最多一次；正在打算豆的局时先不发，打完再说。打开网站、回大厅、打完一局时网页都会调用这里。
  -- 7 天内在商店花掉的豆也算他的，免得故意买东西花到不够来领
  select coalesce(sum(price), 0), max(at) into v_spent, v_last from hub_owned where user_id = uid and at > now() - interval '7 days';
  -- 7 天内转给别人的也一样
  v_out := -_hub_net_in(uid, interval '7 days');
  if v_out > 0 then v_spent := v_spent + v_out; v_last := greatest(v_last, (select max(at) from hub_transfers where from_id = uid)); end if;
  -- 还没提示过的到账
  with x as (update hub_transfers set seen = true where to_id = uid and not seen returning from_id, amount)
    select jsonb_agg(jsonb_build_object('name', coalesce(w.name, '玩家'), 'amount', x.amount)) into v_in from x left join hub_wallets w on w.user_id = x.from_id;
  if not _hub_playing(uid) then
    update hub_wallets set beans = beans + 50000, relief_at = now(), updated_at = now()
      where user_id = uid and beans < 10000 and beans + v_spent < 10000 and (relief_at is null or relief_at <= now() - interval '7 days');
    if found then v_relief := 50000; perform _hub_bump(uid); end if;
  end if;
  return (select jsonb_build_object('beans', beans,
            'relief', v_relief, 'relief_next', case when beans < 10000 then greatest(relief_at, case when beans + v_spent >= 10000 then v_last end) + interval '7 days' end,
            'can_claim', last_claim is distinct from (now() at time zone 'America/Los_Angeles')::date,
            'transfer', true, 'incoming', v_in, 'daily', _hub_daily(_hub_claim_base(uid)), 'weekend', _hub_weekend(), 'name_reset', coalesce(v_reset, false), 'name', name, 'names_locked', public._hub_name_locked(uid),
            'look', coalesce(_hub_look(uid), '{}'::jsonb), 'toss', _hub_toss(uid))
          from hub_wallets where user_id = uid);
end $$;

create or replace function public.hub_claim_beans() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); today date := (now() at time zone 'America/Los_Angeles')::date; b int; v_add int;
begin
  perform _hub_wallet(uid);
  perform 1 from hub_wallets where user_id = uid for update;
  v_add := _hub_daily(_hub_claim_base(uid));
  update hub_wallets set beans = least(beans::bigint + v_add, greatest(beans, 2000000000)), last_claim = today, updated_at = now() -- 整数最多存 21 亿多，别领爆了
  where user_id = uid and last_claim is distinct from today
  returning beans into b;
  if b is null then raise exception '今天已经领过了，明天再来吧'; end if;
  return jsonb_build_object('beans', b, 'added', v_add);
end $$;


-- ---------- 欢乐豆商店 ----------
-- 「恐龙来了」下架：买过的人按当时的价格退豆
with d as (delete from public.hub_owned where item = 'boom:dino' returning user_id, price)
  update public.hub_wallets w set beans = w.beans + d.price, updated_at = now() from d where w.user_id = d.user_id;
update public.hub_looks set boom = null where boom = 'dino';

-- 正在打算豆的局：输赢还没结算，不能先把豆花掉
create or replace function public._hub_playing(u uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
begin
  return exists (select 1 from ddz_players p join ddz_rooms r on r.id = p.room_id where p.user_id = u
      and r.status in ('bidding', 'playing') and r.bean_rate > 0 and r.updated_at > now() - interval '10 minutes')
    or exists (select 1 from lls_players p join lls_rooms r on r.id = p.room_id where p.user_id = u
      and r.status = 'playing' and r.updated_at > now() - interval '10 minutes')
    or _spy_busy(u);
end $$;
-- 让我在的房间刷新一下，别人马上看到新打扮
create or replace function public._hub_bump(u uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update ddz_rooms set ver = ver + 1 where id in (select room_id from ddz_players where user_id = u);
  update lls_rooms set ver = ver + 1 where id in (select room_id from lls_players where user_id = u);
  update spy_rooms set ver = ver + 1 where id in (select room_id from spy_players where user_id = u);
end $$;
-- ---------- 转账 ----------
-- 能转给谁（封禁中的不列）、最近的记录
create or replace function public.hub_transfer_info() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  perform _hub_wallet(uid);
  return jsonb_build_object('beans', (select beans from hub_wallets where user_id = uid), 'busy', _hub_playing(uid),
    'people', coalesce((select jsonb_agg(jsonb_build_object('id', w.user_id, 'name', coalesce(w.name, '玩家'), 'beans', w.beans, 'look', _hub_look(w.user_id),
        'admin', exists (select 1 from hub_admins a where a.user_id = w.user_id)) order by w.beans desc, w.user_id)
      from hub_wallets w where w.user_id <> uid and not exists (select 1 from hub_bans b where b.user_id = w.user_id and (b.until is null or b.until > now()))), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('out', t.from_id = uid, 'name', coalesce(w.name, '已删除的账号'), 'amount', t.amount, 'at', t.at) order by t.id desc)
      from (select * from hub_transfers where from_id = uid or to_id = uid order by id desc limit 20) t
      left join hub_wallets w on w.user_id = case when t.from_id = uid then t.to_id else t.from_id end), '[]'::jsonb));
end $$;
create or replace function public.hub_transfer(p_to uuid, p_amount int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); mine int; theirs int; nm text;
begin
  if p_amount is null or p_amount < 1 then raise exception '至少转 1 豆'; end if;
  if p_to is null or p_to = uid then raise exception '不能转给自己'; end if;
  if _hub_playing(uid) then raise exception '这局还没打完，打完再转账'; end if;
  perform _hub_wallet(uid);
  -- 两个钱包按固定顺序锁住，互相转也不会卡死
  perform 1 from hub_wallets where user_id in (uid, p_to) order by user_id for update;
  select beans into mine from hub_wallets where user_id = uid;
  select beans, coalesce(name, '玩家') into theirs, nm from hub_wallets where user_id = p_to;
  if theirs is null then raise exception '没有这个玩家'; end if;
  if exists (select 1 from hub_bans where user_id = p_to and (until is null or until > now())) then raise exception '「%」封禁中，不能收豆', nm; end if;
  if mine < p_amount then raise exception '欢乐豆不够，你只有 % 豆', mine; end if;
  if theirs::bigint + p_amount > 2000000000 then raise exception '「%」的豆太多了，收不下', nm; end if;
  update hub_wallets set beans = beans - p_amount, updated_at = now() where user_id = uid returning beans into mine;
  update hub_wallets set beans = beans + p_amount, updated_at = now() where user_id = p_to;
  insert into hub_transfers(from_id, to_id, amount) values (uid, p_to, p_amount);
  perform _hub_bump(uid); perform _hub_bump(p_to);
  return jsonb_build_object('beans', mine);
end $$;

create or replace function public.hub_shop() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  perform _hub_wallet(uid);
  return jsonb_build_object('beans', (select beans from hub_wallets where user_id = uid), 'look', coalesce(_hub_look(uid), '{}'::jsonb),
    'toss', _hub_toss(uid), 'busy', _hub_playing(uid),
    'items', (select jsonb_agg(jsonb_build_object('kind', s.kind, 'k', s.k, 'price', s.price, 'own', _hub_owns(uid, s.kind, s.k),
        'owners', (select count(*) from hub_owned o join hub_wallets w on w.user_id = o.user_id where o.item = s.kind || ':' || s.k)) order by s.ord)
      from _hub_shop_list() s));
end $$;
-- 戴上 / 摘下（p_k 传 null 就是摘下）
create or replace function public.hub_wear(p_kind text, p_k text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  if p_kind is null or p_kind not in ('frame', 'skin', 'boom', 'name', 'chat') then raise exception '这个不能戴'; end if;
  if p_k is not null and not _hub_owns(uid, p_kind, p_k) then raise exception '你还没有这件东西'; end if;
  insert into hub_looks(user_id) values (uid) on conflict do nothing;
  update hub_looks set frame = case when p_kind = 'frame' then p_k else frame end, skin = case when p_kind = 'skin' then p_k else skin end,
    boom = case when p_kind = 'boom' then p_k else boom end, nick = case when p_kind = 'name' then p_k else nick end,
    chat = case when p_kind = 'chat' then p_k else chat end where user_id = uid;
  perform _hub_bump(uid);
  return coalesce(_hub_look(uid), '{}'::jsonb);
end $$;
-- 扔东西是随机的，这里选哪些要、哪些不要，至少留一样
create or replace function public.hub_toss(p_k text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  if p_k is null or (p_k not in ('egg', 'tomato') and not _hub_owns(uid, 'toss', p_k)) then raise exception '你还没有这件东西'; end if;
  insert into hub_looks(user_id) values (uid) on conflict do nothing;
  update hub_looks set toss_off = array_remove(toss_off, p_k) || case when p_on then '{}'::text[] else array[p_k] end where user_id = uid;
  if _hub_toss(uid) is null then raise exception '至少留一样能扔的'; end if;
  return _hub_toss(uid);
end $$;
create or replace function public.hub_buy(p_kind text, p_k text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); cost int; b int;
begin
  select price into cost from _hub_shop_list() where kind = p_kind and k = p_k;
  if cost is null then raise exception '商店里没有这件东西'; end if;
  if _hub_playing(uid) then raise exception '这局还没打完，打完再来买'; end if;
  perform _hub_wallet(uid);
  select beans into b from hub_wallets where user_id = uid for update;
  if _hub_owns(uid, p_kind, p_k) then raise exception '你已经有了'; end if;
  if b < cost then raise exception '欢乐豆不够，还差 % 豆', cost - b; end if;
  update hub_wallets set beans = beans - cost, updated_at = now() where user_id = uid returning beans into b;
  insert into hub_owned(user_id, item, price) values (uid, p_kind || ':' || p_k, cost);
  if p_kind <> 'toss' then perform hub_wear(p_kind, p_k); end if; -- 买了直接戴上
  perform _hub_stat(uid, '{"shop": 1}'::jsonb || case when cost >= 1000000 then '{"lux": 1}'::jsonb else '{}'::jsonb end);
  return jsonb_build_object('beans', b, 'look', coalesce(_hub_look(uid), '{}'::jsonb), 'toss', _hub_toss(uid));
end $$;

-- 我的成就：全部列出来，带进度
create or replace function public.hub_my_achievements() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  update hub_achievements set seen = true where user_id = uid and not seen;
  return jsonb_build_object('title', (select title from hub_stats where user_id = uid),
    'list', (select jsonb_agg(jsonb_build_object('k', a.k, 'name', a.name, 'descr', a.descr, 'tier', a.tier, 'need', a.need,
        'have', least(a.need, coalesce((h.s->>a.stat)::int, 0)), 'got', g.key is not null, 'owners', (select count(*) from hub_achievements o join hub_wallets w on w.user_id = o.user_id where o.key = a.k)) order by a.ord)
      from _hub_ach_list() a left join hub_stats h on h.user_id = uid
      left join hub_achievements g on g.user_id = uid and g.key = a.k));
end $$;
-- 刚拿到、还没提示过的成就
create or replace function public.hub_new_achievements() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); res jsonb;
begin
  with u as (update hub_achievements set seen = true where user_id = uid and not seen returning key)
  select jsonb_agg(jsonb_build_object('name', a.name, 'descr', a.descr, 'tier', a.tier) order by a.tier) into res
    from u join _hub_ach_list() a on a.k = u.key;
  return coalesce(res, '[]'::jsonb);
end $$;
-- 选称号；传 null 就是不戴
create or replace function public.hub_set_title(p_key text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  if p_key is not null and not exists (select 1 from hub_achievements where user_id = uid and key = p_key) then raise exception '还没拿到这个成就'; end if;
  insert into hub_stats(user_id, title, title_set) values (uid, p_key, true)
    on conflict (user_id) do update set title = excluded.title, title_set = true;
  update ddz_rooms set ver = ver + 1 where id in (select room_id from ddz_players where user_id = uid);
  update lls_rooms set ver = ver + 1 where id in (select room_id from lls_players where user_id = uid);
  update spy_rooms set ver = ver + 1 where id in (select room_id from spy_players where user_id = uid);
end $$;

create or replace function public.hub_bean_rank() returns jsonb
language plpgsql security definer set search_path = public stable as $$
begin
  perform _hub_uid();
  return coalesce((select jsonb_agg(jsonb_build_object('name', coalesce(name, '玩家'), 'beans', beans, 'me', user_id = public._hub_me(), 'title', _hub_title(user_id), 'look', _hub_look(user_id),
                                       'admin', exists (select 1 from hub_admins ad where ad.user_id = w.user_id),
                                       'banned', not exists (select 1 from hub_admins ad where ad.user_id = w.user_id) and exists (
                                         select 1 from hub_bans b left join hub_allowed_users au on au.user_id = w.user_id
                                         where (b.user_id = w.user_id or (au.ip is not null and b.ip = au.ip))
                                           and (b.until is null or b.until > now()))) order by beans desc)
    from (select * from hub_wallets order by beans desc limit 10) w), '[]'::jsonb);
end $$;

-- ========== 访问密钥 ==========
-- 旧版本留下的函数（管理员改成按 UID 认定后不再需要）
drop function if exists public.set_keys(text, text);
drop function if exists public._admin_ok(text);
drop function if exists public.admin_check(text);
drop function if exists public.hub_admin_overview(text);
drop function if exists public.ddz_admin_room_action(text, uuid, text, uuid);
drop function if exists public.hub_admin_cleanup(text, int);
drop function if exists public.hub_admin_revoke_access(text);
drop function if exists public.admin_set_key(text, text, text, boolean);
drop function if exists public.hub_admin_users(text, text);
drop function if exists public.hub_admin_bans(text);
drop function if exists public.hub_admin_ban(text, uuid, text, int, boolean);
drop function if exists public.hub_admin_unban(text, bigint, uuid);
drop function if exists public.hub_admin_sql(text, text);

-- 只能在 SQL Editor 里调用：select public.hub_set_access_key('访问密钥');
create or replace function public.hub_set_access_key(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into hub_config(id) values (1) on conflict (id) do nothing;
  update hub_config set access_hash = _hub_hash(p_key) where id = 1;
end $$;

-- 只能在 SQL Editor 里调用：select public.hub_add_admin('用户 UID');
create or replace function public.hub_add_admin(p_user uuid) returns void
language sql security definer set search_path = public as $$
  insert into hub_admins(user_id) values (p_user) on conflict do nothing
$$;

-- 不再限制密钥尝试次数（错误记录仍保存在 auth_failures，用于后台统计）
drop function if exists public._throttled(text);

create or replace function public.hub_access_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'allowed', exists (select 1 from hub_allowed_users where user_id = public._hub_me()),
    'user_id', public._hub_me(),
    'name', (select name from hub_wallets where user_id = public._hub_me()),
    'signup', (select jsonb_build_object('name', g.name, 'rejected', g.rejected) from hub_signups g where g.user_id = public._hub_me()),
    'ban', public._hub_ban_msg(),
    'ban_left', (select ceil(extract(epoch from b.until - now()))::int from public._hub_my_ban() b)) -- 还剩几秒解封，永久为空
$$;

-- 以前中途退出是封 5 分钟，现在改成判负扣豆；还没到时间的直接解开
drop function if exists public._hub_quit_ban(uuid);
delete from public.hub_bans where reason = '中途退出对局';

create or replace function public.hub_has_access() returns boolean
language sql stable security definer set search_path = public as $$
  select public._hub_allowed()
$$;

-- ========== 账号同步 ==========
create or replace function public.hub_account() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  return jsonb_build_object('user_id', uid,
    'linked', exists (select 1 from hub_links where device_id = auth.uid()),
    'others', (select count(*) from hub_links where user_id = uid and device_id <> auth.uid()),
    'code_active', exists (select 1 from hub_sync_codes where user_id = uid and expires_at > now()));
end $$;

create or replace function public.hub_make_sync_code() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := _hub_uid(); code text := ''; i int;
  abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- 没有容易看错的 0 O 1 I L
  b bytea := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
begin
  for i in 0..7 loop code := code || substr(abc, get_byte(b, i) % 31 + 1, 1); end loop;
  insert into hub_sync_codes(user_id, code_hash, expires_at) values (uid, _hub_hash('sync:' || code), now() + interval '10 minutes')
    on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at;
  return jsonb_build_object('code', left(code, 4) || '-' || right(code, 4), 'seconds', 600);
end $$;

-- 新设备输入同步码：不用访问密钥，也不受「禁止注册新号」限制（用的是已有账号）
create or replace function public.hub_use_sync_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d uuid := auth.uid(); me uuid := _hub_me(); target uuid; h text;
begin
  if d is null then return jsonb_build_object('ok', false, 'msg', '请先登录'); end if;
  if _hub_ban_msg() is not null then return jsonb_build_object('ok', false, 'banned', true, 'msg', _hub_ban_msg()); end if;
  delete from hub_sync_codes where expires_at <= now();
  h := _hub_hash('sync:' || upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')));
  select user_id into target from hub_sync_codes where code_hash = h;
  if target is null then return jsonb_build_object('ok', false, 'msg', '同步码不对，或者已经用过、过期了'); end if;
  if target = me then return jsonb_build_object('ok', false, 'msg', '这台设备已经是这个账号了'); end if;
  if exists (select 1 from ddz_players where user_id = me) or exists (select 1 from lls_players where user_id = me)
     or exists (select 1 from spy_players where user_id = me) then
    return jsonb_build_object('ok', false, 'msg', '你现在的账号还在房间里，先离开房间');
  end if;
  delete from hub_signups where user_id = me; -- 用同步码进来了，就不用再申请
  -- 删掉才算用掉：两台设备同时输入，只有一台能成功
  delete from hub_sync_codes where code_hash = h;
  if not found then return jsonb_build_object('ok', false, 'msg', '同步码已经用过了'); end if;
  if target = d then
    delete from hub_links where device_id = d;  -- 回到这台设备原来的账号
  else
    insert into hub_links(device_id, user_id) values (d, target)
      on conflict (device_id) do update set user_id = excluded.user_id, created_at = now();
  end if;
  return jsonb_build_object('ok', true, 'name', (select name from hub_wallets where user_id = target));
end $$;

-- 让其他同步过来的设备都退出（创建账号的那台设备退不掉）
create or replace function public.hub_unlink_others() returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); n int;
begin
  delete from hub_sync_codes where user_id = uid;
  delete from hub_links where user_id = uid and device_id <> auth.uid();
  get diagnostics n = row_count;
  return n;
end $$;

-- 这台设备退出同步过来的账号，回到自己原来的账号
create or replace function public.hub_unlink_me() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform _hub_uid();
  delete from hub_links where device_id = auth.uid();
end $$;

create or replace function public._hub_needs_review(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (select signups_review from hub_config where id = 1) and not exists (select 1 from hub_wallets where user_id = u) and not exists (select 1 from hub_admins where user_id = u)
$$;
-- 申请账号（要带着访问密钥）。被拒绝的一小时后才能再申请
create or replace function public.hub_request_signup(p_key text, p_name text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := _hub_me(); c hub_config; old hub_signups;
begin
  if u is null then return jsonb_build_object('ok', false, 'msg', '请先登录'); end if;
  if _hub_ban_msg() is not null then return jsonb_build_object('ok', false, 'banned', true, 'msg', _hub_ban_msg()); end if;
  select * into c from hub_config where id = 1;
  if c.access_hash is null or c.access_hash is distinct from _hub_hash(p_key) then return jsonb_build_object('ok', false, 'msg', '密钥错误'); end if;
  if c.signups_locked then return jsonb_build_object('ok', false, 'msg', '暂时不开放新账号'); end if;
  if not _hub_needs_review(u) then return hub_verify_access(p_key); end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null then return jsonb_build_object('ok', false, 'msg', '请先起一个名字'); end if;
  select * into old from hub_signups where user_id = u;
  if old.rejected and old.at > now() - interval '1 hour' then return jsonb_build_object('ok', false, 'msg', '刚被拒绝过，一小时后才能再申请'); end if;
  insert into hub_signups(user_id, name, note, ip) values (u, _hub_clean_name(p_name), left(nullif(btrim(coalesce(p_note, '')), ''), 40), _hub_req_ip())
    on conflict (user_id) do update set name = excluded.name, note = excluded.note, ip = excluded.ip, at = now(), rejected = false;
  return jsonb_build_object('ok', true, 'pending', true);
end $$;
create or replace function public.hub_verify_access(p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public._hub_me(); h text;
begin
  if u is null then return jsonb_build_object('ok', false, 'msg', '请先登录'); end if;
  if _hub_ban_msg() is not null then return jsonb_build_object('ok', false, 'banned', true, 'msg', _hub_ban_msg()); end if;
  delete from hub_auth_failures where at < now() - interval '1 day';
  select access_hash into h from hub_config where id = 1;
  if h is not null and h = _hub_hash(p_key) then
    -- 禁止注册新号：只有以前来过的人（有欢乐豆账户）和管理员能进
    if (select signups_locked from hub_config where id = 1)
       and not exists (select 1 from hub_wallets where user_id = u)
       and not exists (select 1 from hub_admins where user_id = u) then
      return jsonb_build_object('ok', false, 'msg', '暂时不开放新账号');
    end if;
    -- 新号要管理员同意：网页接着让他填名字，调用 hub_request_signup
    if _hub_needs_review(u) then return jsonb_build_object('ok', false, 'review', true, 'msg', '新账号要管理员同意，请刷新网页再试'); end if;
    delete from hub_signups where user_id = u;
    insert into hub_allowed_users(user_id, ip, last_seen) values (u, _hub_req_ip(), now())
      on conflict (user_id) do update set ip = coalesce(excluded.ip, hub_allowed_users.ip), last_seen = now();
    perform _hub_wallet(u);
    return jsonb_build_object('ok', true);
  end if;
  insert into hub_auth_failures(user_id, kind) values (u, 'access');
  return jsonb_build_object('ok', false, 'msg', case when h is null then '管理员还没有设置访问密钥' else '密钥错误' end);
end $$;

-- ========== 管理后台 ==========
create or replace function public._hub_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from hub_admins where user_id = public._hub_me())
$$;

create or replace function public.hub_am_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public._hub_is_admin()
$$;

create or replace function public.hub_admin_overview() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  return jsonb_build_object(
    'stats', jsonb_build_object(
      'rooms', (select count(*) from ddz_rooms) + (select count(*) from lls_rooms) + (select count(*) from spy_rooms),
      'players', (select count(*) from ddz_players where not bot) + (select count(*) from lls_players) + (select count(*) from spy_players),
      'playing', (select count(*) from ddz_rooms where status in ('bidding', 'playing')) + (select count(*) from lls_rooms where status = 'playing')
        + (select count(*) from spy_rooms where status = 'playing'),
      'allowed', (select count(*) from hub_allowed_users),
      'admins', (select count(*) from hub_admins),
      'banned', (select count(*) from hub_bans where until is null or until > now()),
      'beans', (select coalesce(sum(beans), 0) from hub_wallets),
      'failures', (select count(*) from hub_auth_failures where at > now() - interval '10 minutes')),
    'rooms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'decks', r.decks, 'status', r.status, 'round', r.round,
        'host', r.host, 'max_players', r.max_players, 'bean_rate', r.bean_rate, 'created_at', r.created_at, 'updated_at', r.updated_at,
        'players', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'name', p.name, 'seat', p.seat,
                    'score', p.score, 'card_count', p.card_count, 'bot', p.bot) order by p.seat) from ddz_players p where p.room_id = r.id), '[]'::jsonb)
      ) order by r.updated_at desc) from ddz_rooms r), '[]'::jsonb),
    'lls_rooms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'size', r.size, 'status', r.status, 'phase', r.phase, 'day', r.day, 'round', r.round,
        'host', r.host, 'bean_rate', r.bean_rate, 'updated_at', r.updated_at,
        'players', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'name', p.name, 'seat', p.seat,
                    'alive', p.alive) order by p.seat) from lls_players p where p.room_id = r.id), '[]'::jsonb)
      ) order by r.updated_at desc) from lls_rooms r), '[]'::jsonb),
    'spy_rooms', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'name', r.name, 'status', r.status, 'phase', r.phase, 'day', r.day, 'round', r.round,
        'host', r.host, 'bean_rate', r.bean_rate, 'updated_at', r.updated_at,
        'players', coalesce((select jsonb_agg(jsonb_build_object('user_id', p.user_id, 'name', p.name, 'seat', p.seat,
                    'alive', p.alive) order by p.seat) from spy_players p where p.room_id = r.id), '[]'::jsonb)
      ) order by r.updated_at desc) from spy_rooms r), '[]'::jsonb)
  );
end $$;

create or replace function public.ddz_admin_room_action(p_room uuid, p_action text, p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_action = 'delete' then
    delete from ddz_rooms where id = p_room;
  elsif p_action = 'abort' then
    perform _ddz_abort(p_room, '管理员重置了本局');
  elsif p_action = 'reset_scores' then
    update ddz_players set score = 0 where room_id = p_room;
    perform _ddz_touch(p_room);
  elsif p_action = 'kick' then
    perform _ddz_leave(p_room, p_user);
  else
    return jsonb_build_object('error', '未知操作');
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hub_admin_cleanup(p_hours int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; m int; k int;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  delete from ddz_rooms where p_hours <= 0 or updated_at < now() - make_interval(hours => p_hours);
  get diagnostics n = row_count;
  delete from lls_rooms where p_hours <= 0 or updated_at < now() - make_interval(hours => p_hours);
  get diagnostics m = row_count;
  delete from spy_rooms where p_hours <= 0 or updated_at < now() - make_interval(hours => p_hours);
  get diagnostics k = row_count;
  return jsonb_build_object('ok', true, 'deleted', n + m + k);
end $$;

create or replace function public.hub_admin_revoke_access() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  delete from hub_allowed_users where user_id not in (select user_id from hub_admins);
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'revoked', n);
end $$;

create or replace function public.hub_admin_set_access_key(p_new text, p_reset boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_new is null or length(p_new) < 6 then return jsonb_build_object('error', '新密钥至少 6 位'); end if;
  update hub_config set access_hash = _hub_hash(p_new) where id = 1;
  -- 撤销授权时保留管理员自己的设备
  if p_reset then delete from hub_allowed_users where user_id not in (select user_id from hub_admins); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hub_admin_admins() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  return jsonb_build_object('admins', coalesce((
    select jsonb_agg(jsonb_build_object('user_id', a.user_id, 'name', coalesce(w.name, '玩家'), 'created_at', a.created_at,
                                        'me', a.user_id = public._hub_me()) order by a.created_at)
    from hub_admins a left join hub_wallets w on w.user_id = a.user_id), '[]'::jsonb));
end $$;

create or replace function public.hub_admin_add_admin(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_user is null then return jsonb_build_object('error', 'UID 不能为空'); end if;
  insert into hub_admins(user_id) values (p_user) on conflict do nothing;
  delete from hub_bans where user_id = p_user;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hub_admin_remove_admin(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if (select count(*) from hub_admins) <= 1 then return jsonb_build_object('error', '至少要保留一个管理员'); end if;
  delete from hub_admins where user_id = p_user;
  return jsonb_build_object('ok', true);
end $$;

-- ========== 全站公告 ==========
-- 任何人都能读（包括还没输密钥、被封禁的人），只有管理员能改
create or replace function public.hub_get_announcement() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when nullif(btrim(coalesce(announcement, '')), '') is null then null
              else jsonb_build_object('text', announcement, 'at', announcement_at) end
  from hub_config where id = 1
$$;

-- 创建房间是否被暂停
create or replace function public.hub_room_lock() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('locked', rooms_locked, 'msg', rooms_lock_msg, 'names_locked', names_locked, 'signups_locked', signups_locked,
    'signups', case when signups_locked then 'closed' when signups_review then 'review' else 'open' end) from hub_config where id = 1
$$;

create or replace function public.hub_admin_set_room_lock(p_on boolean, p_msg text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  update hub_config set rooms_locked = coalesce(p_on, false),
    rooms_lock_msg = left(nullif(btrim(coalesce(p_msg, '')), ''), 60) where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- 禁止改名 / 禁止注册新号
create or replace function public.hub_admin_set_account_locks(p_names boolean, p_signups boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  update hub_config set names_locked = coalesce(p_names, names_locked), signups_locked = coalesce(p_signups, signups_locked) where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- 新号：open 有密钥就能进，review 要管理员同意，closed 不开放
create or replace function public.hub_admin_set_signups(p_mode text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_mode is null or p_mode not in ('open', 'review', 'closed') then return jsonb_build_object('error', '没有这个选项'); end if;
  update hub_config set signups_locked = p_mode = 'closed', signups_review = p_mode <> 'open' where id = 1;
  return jsonb_build_object('ok', true);
end $$;
-- 注册申请。same：同一个网络（IP）下已经有的账号，多半是小号
create or replace function public.hub_admin_signups() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  delete from hub_signups where rejected and at < now() - interval '30 days';
  return jsonb_build_object('list', coalesce((select jsonb_agg(jsonb_build_object('id', g.user_id, 'name', g.name, 'note', g.note, 'at', g.at, 'rejected', g.rejected,
      'same', (select jsonb_agg(coalesce(w.name, '玩家') order by w.beans desc) from hub_allowed_users a join hub_wallets w on w.user_id = a.user_id where a.ip = g.ip)) order by g.rejected, g.at)
    from hub_signups g), '[]'::jsonb));
end $$;
-- 等审核的有几个、最新的是谁（不是管理员就是 0）
create or replace function public.hub_admin_signup_count() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('n', count(*), 'last', (array_agg(name order by at desc))[1], 'at', max(at)) from hub_signups where not rejected and _hub_is_admin()
$$;
create or replace function public.hub_admin_signup(p_user uuid, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare g hub_signups;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  select * into g from hub_signups where user_id = p_user for update;
  if not found then return jsonb_build_object('error', '这条申请已经处理过了'); end if;
  if coalesce(p_ok, false) then
    insert into hub_allowed_users(user_id, ip, last_seen) values (p_user, g.ip, now()) on conflict (user_id) do nothing;
    insert into hub_wallets(user_id, name) values (p_user, g.name) on conflict (user_id) do nothing;
    delete from hub_signups where user_id = p_user;
  else
    update hub_signups set rejected = true, at = now() where user_id = p_user;
  end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.hub_admin_set_announcement(p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  update hub_config set announcement = left(nullif(btrim(coalesce(p_text, '')), ''), 200), announcement_at = now() where id = 1;
  return jsonb_build_object('ok', true);
end $$;

-- ========== 封禁管理 ==========
create or replace function public.hub_admin_users(p_q text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q text := nullif(btrim(coalesce(p_q, '')), '');
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  return jsonb_build_object('users', coalesce((
    select jsonb_agg(u order by u.last_seen desc nulls last) from (
      select a.user_id, coalesce(w.name, '玩家') as name, a.ip, coalesce(a.last_seen, a.created_at) as last_seen,
             coalesce(w.beans, 0) as beans,
             exists (select 1 from hub_admins ad where ad.user_id = a.user_id) as is_admin,
             (select r.name from ddz_players p join ddz_rooms r on r.id = p.room_id where p.user_id = a.user_id limit 1) as room,
             exists (select 1 from hub_bans b where (b.user_id = a.user_id or (a.ip is not null and b.ip = a.ip))
                     and (b.until is null or b.until > now())) as banned
      from hub_allowed_users a left join hub_wallets w on w.user_id = a.user_id
      where q is null or w.name ilike '%' || q || '%' or a.user_id::text ilike q || '%' or a.ip ilike '%' || q || '%'
      order by coalesce(a.last_seen, a.created_at) desc nulls last
      limit 200) u), '[]'::jsonb));
end $$;

create or replace function public.hub_admin_bans() returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  return jsonb_build_object('bans', coalesce((
    select jsonb_agg(to_jsonb(b) order by b.created_at desc) from hub_bans b
    where b.until is null or b.until > now()), '[]'::jsonb));
end $$;

create or replace function public.hub_admin_ban(p_user uuid, p_reason text, p_hours int, p_ip boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text; v_name text; x uuid;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if exists (select 1 from hub_admins where user_id = p_user) then return jsonb_build_object('error', '不能封禁管理员'); end if;
  select ip into v_ip from hub_allowed_users where user_id = p_user;
  select name into v_name from hub_wallets where user_id = p_user;
  insert into hub_bans(user_id, ip, name, reason, until)
  values (p_user, case when p_ip then v_ip end, coalesce(v_name, '玩家'), left(nullif(btrim(coalesce(p_reason, '')), ''), 100),
          case when p_hours is null or p_hours <= 0 then null else now() + make_interval(hours => p_hours) end);
  delete from hub_sync_codes where user_id = p_user;
  -- 重置名字（原名字保存在封禁记录里）
  update hub_wallets set name = '玩家' || upper(left(replace(p_user::text, '-', ''), 6)), name_reset = true where user_id = p_user;
  -- 把被封的人踢出房间（封 IP 时，同 IP 的其他设备也一起）
  perform _ddz_leave_all(p_user);
  perform _lls_leave_all(p_user);
  perform _spy_leave_all(p_user);
  if p_ip and v_ip is not null then
    for x in select user_id from hub_allowed_users where ip = v_ip and user_id <> p_user loop
      perform _ddz_leave_all(x);
      perform _lls_leave_all(x);
      perform _spy_leave_all(x);
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'ip', case when p_ip then v_ip end);
end $$;

create or replace function public.hub_admin_unban(p_ban bigint default null, p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_ip text; n int;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_ban is not null then
    delete from hub_bans where id = p_ban;
  else
    select ip into v_ip from hub_allowed_users where user_id = p_user;
    delete from hub_bans where user_id = p_user or (v_ip is not null and ip = v_ip);
  end if;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'removed', n);
end $$;

-- ========== 数据管理（不用写 SQL 的表格界面） ==========
-- 允许在页面上修改的列和类型
create or replace function public._hub_admin_cols(p_table text) returns jsonb
language sql immutable as $$
  select (case p_table
    when 'hub_wallets' then '{"name":"text","beans":"int","last_claim":"date"}'
    when 'ddz_rooms' then '{"name":"text","bean_rate":"int"}'
    when 'ddz_players' then '{"name":"text","score":"int"}'
    when 'ddz_messages' then '{"text":"text"}'
    when 'hub_bans' then '{"reason":"text","until":"timestamptz"}'
    when 'hub_allowed_users' then '{}'
  end)::jsonb
$$;

create or replace function public.hub_admin_table(p_table text, p_q text default null, p_offset int default 0) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q text := '%' || coalesce(btrim(p_q), '') || '%'; rows jsonb; total int; off int := greatest(coalesce(p_offset, 0), 0);
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_table = 'hub_wallets' then
    select count(*) into total from hub_wallets w where coalesce(w.name, '') ilike q or w.user_id::text ilike q;
    select jsonb_agg(x) into rows from (
      select w.user_id::text as key, coalesce(w.name, '玩家') as name, w.beans, w.last_claim, w.updated_at
      from hub_wallets w where coalesce(w.name, '') ilike q or w.user_id::text ilike q
      order by w.beans desc, w.updated_at desc limit 50 offset off) x;
  elsif p_table = 'ddz_rooms' then
    select count(*) into total from ddz_rooms r where r.name ilike q;
    select jsonb_agg(x) into rows from (
      select r.id::text as key, r.name, r.status, r.decks, r.bean_rate, r.round,
             (select count(*) from ddz_players p where p.room_id = r.id and not p.bot) as player_count, r.updated_at
      from ddz_rooms r where r.name ilike q order by r.updated_at desc limit 50 offset off) x;
  elsif p_table = 'ddz_players' then
    select count(*) into total from ddz_players p join ddz_rooms r on r.id = p.room_id where not p.bot and (p.name ilike q or r.name ilike q);
    select jsonb_agg(x) into rows from (
      select p.room_id::text || ':' || p.user_id::text as key, p.name, r.name as room, p.seat, p.score, p.card_count, p.joined_at
      from ddz_players p join ddz_rooms r on r.id = p.room_id where not p.bot and (p.name ilike q or r.name ilike q)
      order by r.updated_at desc, p.seat limit 50 offset off) x;
  elsif p_table = 'ddz_messages' then
    select count(*) into total from ddz_messages m where m.text ilike q or m.name ilike q;
    select jsonb_agg(x) into rows from (
      select m.id::text as key, m.created_at, r.name as room, m.name, m.text
      from ddz_messages m join ddz_rooms r on r.id = m.room_id where m.text ilike q or m.name ilike q
      order by m.id desc limit 50 offset off) x;
  elsif p_table = 'hub_bans' then
    select count(*) into total from hub_bans b where coalesce(b.name, '') ilike q or coalesce(b.reason, '') ilike q or coalesce(b.ip, '') ilike q;
    select jsonb_agg(x) into rows from (
      select b.id::text as key, coalesce(b.name, '玩家') as name, b.reason, b.ip, b.until, b.created_at,
             (b.until is null or b.until > now()) as active
      from hub_bans b where coalesce(b.name, '') ilike q or coalesce(b.reason, '') ilike q or coalesce(b.ip, '') ilike q
      order by b.created_at desc limit 50 offset off) x;
  elsif p_table = 'hub_allowed_users' then
    select count(*) into total from hub_allowed_users a left join hub_wallets w on w.user_id = a.user_id
      where coalesce(w.name, '') ilike q or coalesce(a.ip, '') ilike q or a.user_id::text ilike q;
    select jsonb_agg(x) into rows from (
      select a.user_id::text as key, coalesce(w.name, '玩家') as name, a.ip, a.last_seen, a.created_at,
             exists (select 1 from hub_admins ad where ad.user_id = a.user_id) as is_admin
      from hub_allowed_users a left join hub_wallets w on w.user_id = a.user_id
      where coalesce(w.name, '') ilike q or coalesce(a.ip, '') ilike q or a.user_id::text ilike q
      order by a.last_seen desc nulls last limit 50 offset off) x;
  else
    return jsonb_build_object('error', '没有这个表');
  end if;
  return jsonb_build_object('rows', coalesce(rows, '[]'::jsonb), 'total', total);
end $$;

create or replace function public.hub_admin_edit(p_table text, p_key text, p_col text, p_val text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare typ text := _hub_admin_cols(p_table)->>p_col; v text := nullif(btrim(coalesce(p_val, '')), ''); n int; rid uuid;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if typ is null then return jsonb_build_object('error', '这一列不能修改'); end if;
  if v is null and p_col in ('name', 'text', 'beans', 'bean_rate', 'score') then return jsonb_build_object('error', '不能为空'); end if;
  begin
    if p_col = 'beans' and v::int < 0 then return jsonb_build_object('error', '欢乐豆不能是负数'); end if;
    if p_col = 'bean_rate' and (v::int < 1 or v::int > 500000) then return jsonb_build_object('error', '每分欢乐豆需要在 1 到 500000 之间'); end if;
    if p_table = 'ddz_players' then
      execute format('update ddz_players set %I = $1::%s where room_id = $2::uuid and user_id = $3::uuid', p_col, typ)
        using v, split_part(p_key, ':', 1), split_part(p_key, ':', 2);
      get diagnostics n = row_count;
      perform _ddz_touch(split_part(p_key, ':', 1)::uuid);
    else
      execute format('update %I set %I = $1::%s where %I = $2::%s', p_table, p_col, typ,
        case p_table when 'hub_wallets' then 'user_id' else 'id' end,
        case p_table when 'hub_wallets' then 'uuid' when 'ddz_rooms' then 'uuid' else 'bigint' end)
        using v, p_key;
      get diagnostics n = row_count;
      if p_table = 'ddz_rooms' then perform _ddz_touch(p_key::uuid); end if;
    end if;
  exception when others then
    return jsonb_build_object('error', case when sqlstate in ('22P02', '22007', '22008', '22003')
      then '格式不对，请检查输入（数字只能填整数，日期像 2026-01-31）' else sqlerrm end);
  end;
  if n = 0 then return jsonb_build_object('error', '这条记录已经不存在了'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- 删掉整个账号：钱包、买过的东西、成就、同步过的设备、访问授权。封禁记录留着，免得删号等于解封
create or replace function public._hub_delete_account(u uuid) returns void
language plpgsql security definer set search_path = public as $$
declare nm text := coalesce((select name from hub_wallets where user_id = u), '玩家');
begin
  if exists (select 1 from hub_admins where user_id = u) then raise exception '「%」是管理员，不能删除', nm; end if;
  -- 狼人杀少一个人就打不下去了
  if exists (select 1 from lls_players p join lls_rooms r on r.id = p.room_id where p.user_id = u and r.status = 'playing' and r.updated_at > now() - interval '10 minutes') then
    raise exception '「%」正在打狼人杀，等打完或者先解散房间再删', nm;
  end if;
  if _spy_busy(u) then raise exception '「%」正在玩谁是卧底，等打完或者先解散房间再删', nm; end if;
  perform _ddz_leave_all(u);
  delete from ddz_spectators where user_id = u;
  perform _lls_leave_all(u);
  perform _spy_leave_all(u);
  delete from hub_links where user_id = u;
  delete from hub_signups where user_id = u;
  delete from hub_sync_codes where user_id = u;
  delete from hub_owned where user_id = u;
  delete from hub_looks where user_id = u;
  delete from hub_achievements where user_id = u;
  delete from hub_stats where user_id = u;
  delete from hub_allowed_users where user_id = u;
  delete from hub_wallets where user_id = u;
end $$;

create or replace function public.hub_admin_delete(p_table text, p_key text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int := 0;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  begin
    if p_table = 'hub_wallets' then perform _hub_delete_account(p_key::uuid); n := 1;
    elsif p_table = 'ddz_rooms' then delete from ddz_rooms where id = p_key::uuid;
    elsif p_table = 'ddz_players' then
      perform _ddz_leave(split_part(p_key, ':', 1)::uuid, split_part(p_key, ':', 2)::uuid); n := 1;
    elsif p_table = 'ddz_messages' then delete from ddz_messages where id = p_key::bigint;
    elsif p_table = 'hub_bans' then delete from hub_bans where id = p_key::bigint;
    elsif p_table = 'hub_allowed_users' then
      if exists (select 1 from hub_admins where user_id = p_key::uuid) then return jsonb_build_object('error', '不能撤销管理员的授权'); end if;
      delete from hub_allowed_users where user_id = p_key::uuid;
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
create or replace function public.hub_admin_add_beans(p_user uuid, p_delta int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_delta is null or p_delta = 0 then return jsonb_build_object('error', '数量不能是 0'); end if;
  if abs(p_delta) > 100000000 then return jsonb_build_object('error', '数量太大了'); end if;
  update hub_wallets set beans = greatest(0, beans + p_delta), updated_at = now()
  where p_user is null or user_id = p_user;
  get diagnostics n = row_count;
  return jsonb_build_object('ok', true, 'count', n);
end $$;

-- 管理员 SQL 控制台：以数据库所有者身份执行，SELECT 最多返回 500 行
create or replace function public.hub_admin_sql(p_sql text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q text; res jsonb; n bigint;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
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

-- =====================================================================
-- ========== 狼人杀（lls_）：暗牌局，游戏结束前不公开任何人的身份 ==========
-- =====================================================================

create table if not exists public.lls_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  host uuid not null,
  size int not null,                          -- 人数 = 各角色数量之和
  roles jsonb not null default '{}'::jsonb,   -- 角色配置，例如 {"wolf":2,"villager":2,"seer":1,"witch":1}
  bean_rate int not null default 100,         -- 每局输赢多少欢乐豆
  status text not null default 'waiting',     -- waiting / playing / finished
  phase text,                                 -- night / witch / day / vote / hunter
  day int not null default 0,
  phase_ends timestamptz,
  log jsonb not null default '[]'::jsonb,     -- 公开的事件记录（死讯、投票、开枪）
  result jsonb,
  message text,
  ver int not null default 0,
  round int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.lls_rooms add column if not exists roles jsonb not null default '{}'::jsonb;

create table if not exists public.lls_players (
  room_id uuid not null references public.lls_rooms(id) on delete cascade,
  user_id uuid not null,
  seat int not null,
  name text not null,
  alive boolean not null default true,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id),
  unique (room_id, seat)
);
create index if not exists lls_players_user_idx on public.lls_players(user_id);

create table if not exists public.lls_spectators (
  room_id uuid not null references public.lls_rooms(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- 以下三张表谁都不能直接读，只能通过 lls_get_state 按身份过滤后拿到
create table if not exists public.lls_roles (
  room_id uuid not null references public.lls_rooms(id) on delete cascade,
  user_id uuid not null,
  role text not null,                         -- wolf / villager / seer / witch / hunter / guard
  primary key (room_id, user_id)
);
create table if not exists public.lls_secret (
  room_id uuid primary key references public.lls_rooms(id) on delete cascade,
  data jsonb not null default '{}'::jsonb     -- 解药/毒药、守卫上一晚、今晚刀口、猎人状态等
);
create table if not exists public.lls_actions (
  room_id uuid not null references public.lls_rooms(id) on delete cascade,
  day int not null,
  phase text not null,
  user_id uuid not null,
  kind text not null,
  target int,
  result jsonb,
  at timestamptz not null default now(),
  primary key (room_id, day, phase, user_id)
);

create table if not exists public.lls_messages (
  id bigserial primary key,
  room_id uuid not null references public.lls_rooms(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  channel text not null default 'all',        -- all 所有人 / wolf 狼队 / dead 死者和观战
  day int not null default 0,
  text text not null,
  created_at timestamptz not null default now()
);
alter table public.lls_messages add column if not exists bub text;
create index if not exists lls_messages_room_idx on public.lls_messages(room_id, id);

alter table public.lls_rooms enable row level security;
alter table public.lls_players enable row level security;
alter table public.lls_spectators enable row level security;
alter table public.lls_roles enable row level security;
alter table public.lls_secret enable row level security;
alter table public.lls_actions enable row level security;
alter table public.lls_messages enable row level security;
revoke all on public.lls_rooms, public.lls_players, public.lls_spectators, public.lls_roles,
  public.lls_secret, public.lls_actions, public.lls_messages from anon, authenticated;
grant select on public.lls_rooms, public.lls_players, public.lls_spectators, public.lls_messages to anon, authenticated;

-- 谁能看到哪个频道的聊天
create or replace function public._lls_can_read(p_room uuid, p_channel text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_channel = 'all' then true
    when (select status from lls_rooms where id = p_room) = 'finished' then true
    when p_channel = 'wolf' then exists (select 1 from lls_roles where room_id = p_room and user_id = public._hub_me() and role = 'wolf')
    when p_channel = 'dead' then not exists (select 1 from lls_players where room_id = p_room and user_id = public._hub_me() and alive)
    else false end
$$;

drop policy if exists lls_rooms_read on public.lls_rooms;
create policy lls_rooms_read on public.lls_rooms for select using (public._hub_allowed());
drop policy if exists lls_players_read on public.lls_players;
create policy lls_players_read on public.lls_players for select using (public._hub_allowed());
drop policy if exists lls_spectators_read on public.lls_spectators;
create policy lls_spectators_read on public.lls_spectators for select using (public._hub_allowed());
drop policy if exists lls_messages_read on public.lls_messages;
create policy lls_messages_read on public.lls_messages for select
  using (public._hub_allowed() and public._lls_can_read(room_id, channel));

do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lls_rooms') then
    alter publication supabase_realtime add table public.lls_rooms;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'lls_messages') then
    alter publication supabase_realtime add table public.lls_messages;
  end if;
end $$;

-- ---------- 小工具 ----------
create or replace function public._lls_touch(p_room uuid) returns void
language sql security definer set search_path = public as $$
  update lls_rooms set ver = ver + 1, updated_at = now() where id = p_room
$$;

drop function if exists public._lls_preset(int);
-- 各人数局的身份配置
-- 标准板子
create or replace function public._lls_default_roles(p_size int) returns jsonb
language sql immutable as $$
  select case p_size
    when 6 then '{"wolf":2,"villager":2,"seer":1,"witch":1}'::jsonb
    when 9 then '{"wolf":3,"villager":3,"seer":1,"witch":1,"hunter":1}'::jsonb
    when 12 then '{"wolf":4,"villager":4,"seer":1,"witch":1,"hunter":1,"guard":1}'::jsonb
  end
$$;
-- 自定义角色之前开的房间，补上标准配置
update public.lls_rooms set roles = public._lls_default_roles(size) where roles = '{}'::jsonb and size in (6, 9, 12);

-- 角色配置展开成身份列表
create or replace function public._lls_role_list(p_roles jsonb) returns text[]
language sql immutable as $$
  select coalesce(array_agg(k order by o, g), '{}') from (
    select k, o, generate_series(1, coalesce((p_roles->>k)::int, 0)) g
    from unnest(array['wolf', 'villager', 'seer', 'witch', 'hunter', 'guard']) with ordinality as t(k, o)) x
$$;

-- 检查角色配置是否合理，返回总人数
create or replace function public._lls_check_roles(p_roles jsonb) returns int
language plpgsql immutable as $$
declare k text; v int; n int := 0; w int;
begin
  if p_roles is null or jsonb_typeof(p_roles) <> 'object' then raise exception '角色配置不对'; end if;
  for k in select jsonb_object_keys(p_roles) loop
    if k not in ('wolf', 'villager', 'seer', 'witch', 'hunter', 'guard') then raise exception '没有这个角色：%', k; end if;
    begin v := (p_roles->>k)::int; exception when others then raise exception '角色数量要是整数'; end;
    if v < 0 then raise exception '角色数量不能是负数'; end if;
    if k in ('seer', 'witch', 'hunter', 'guard') and v > 1 then raise exception '神职每种最多 1 个'; end if;
    n := n + v;
  end loop;
  w := coalesce((p_roles->>'wolf')::int, 0);
  if w < 1 then raise exception '至少要有 1 只狼'; end if;
  if w > 6 then raise exception '狼最多 6 只'; end if;
  if coalesce((p_roles->>'villager')::int, 0) > 8 then raise exception '村民最多 8 个'; end if;
  if n < 4 or n > 16 then raise exception '总人数需要在 4 到 16 人之间（现在 % 人）', n; end if;
  if w * 2 >= n then raise exception '狼要比好人少（现在 % 狼 % 好人）', w, n - w; end if;
  return n;
end $$;

create or replace function public._lls_role(p_room uuid, p_user uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from lls_roles where room_id = p_room and user_id = p_user
$$;

create or replace function public._lls_seat_user(p_room uuid, p_seat int) returns uuid
language sql stable security definer set search_path = public as $$
  select user_id from lls_players where room_id = p_room and seat = p_seat
$$;

-- 某身份的存活玩家（同身份可能多个，取座位号最小的）
create or replace function public._lls_alive_role(p_room uuid, p_role text) returns uuid
language sql stable security definer set search_path = public as $$
  select p.user_id from lls_players p join lls_roles r using (room_id, user_id)
  where p.room_id = p_room and r.role = p_role and p.alive order by p.seat limit 1
$$;

create or replace function public._lls_log(p_room uuid, p_entry jsonb) returns void
language sql security definer set search_path = public as $$
  update lls_rooms set log = log || jsonb_build_array(p_entry || jsonb_build_object('at', now())) where id = p_room
$$;

create or replace function public._lls_set_phase(p_room uuid, p_phase text, p_secs int) returns void
language sql security definer set search_path = public as $$
  update lls_rooms set phase = p_phase, phase_ends = now() + make_interval(secs => p_secs),
    ver = ver + 1, updated_at = now() where id = p_room
$$;

-- 进入第 N 夜
create or replace function public._lls_night(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update lls_rooms set day = day + 1 where id = p_room;
  update lls_secret set data = data - 'kill' - 'guard' - 'saved' - 'poisoned' where room_id = p_room;
  perform _lls_set_phase(p_room, 'night', 40);
end $$;

create or replace function public._lls_day(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  select count(*) into n from lls_players where room_id = p_room and alive;
  perform _lls_set_phase(p_room, 'day', least(180, 60 + n * 12));
end $$;

-- 这局用不用「屠边」：开局时村民和神职都至少有 2 个才用。只有一个预言家之类的小局用屠边，死一个人狼就赢了，不合理
create or replace function public._lls_sides(p_room uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select count(*) filter (where role = 'villager') >= 2
     and count(*) filter (where role in ('seer', 'witch', 'hunter', 'guard')) >= 2
  from lls_roles where room_id = p_room
$$;

-- 判断胜负：狼全死 → 好人赢。狼人赢：屠边局是村民全死或神职全死；其他局是活着的狼不比活着的好人少
create or replace function public._lls_winner(p_room uuid) returns text
language sql stable security definer set search_path = public as $$
  with a as (
    select count(*) filter (where r.role = 'wolf') as wolf,
           count(*) filter (where r.role = 'villager') as villager,
           count(*) filter (where r.role not in ('wolf', 'villager')) as god
    from lls_players p join lls_roles r using (room_id, user_id) where p.room_id = p_room and p.alive
  )
  select case
    when wolf = 0 then 'good'
    when villager + god = 0 then 'wolf'
    when _lls_sides(p_room) then case when villager = 0 or god = 0 then 'wolf' end
    when wolf >= villager + god then 'wolf'
  end from a
$$;

create or replace function public._lls_finish(p_room uuid, p_winner text) returns void
language plpgsql security definer set search_path = public as $$
declare r lls_rooms; pl record; win boolean; d int; v_roles jsonb := '{}'; deltas jsonb := '{}'; nb int;
begin
  select * into r from lls_rooms where id = p_room for update;
  for pl in select p.user_id, p.seat, x.role from lls_players p join lls_roles x using (room_id, user_id)
            where p.room_id = p_room order by p.seat loop
    win := (pl.role = 'wolf') = (p_winner = 'wolf');
    perform _hub_wallet(pl.user_id);
    select beans into nb from hub_wallets where user_id = pl.user_id for update;
    d := case when win then r.bean_rate else -least(r.bean_rate, coalesce(nb, 0)) end;
    update hub_wallets set beans = beans + d, updated_at = now() where user_id = pl.user_id;
    perform _hub_stat(pl.user_id, jsonb_build_object('lls_play', 1) || case when not win then '{}'::jsonb
      else jsonb_build_object(case when pl.role = 'wolf' then 'lls_wolf' else 'lls_good' end, 1) end);
    v_roles := v_roles || jsonb_build_object(pl.seat::text, pl.role);
    deltas := deltas || jsonb_build_object(pl.seat::text, d);
  end loop;
  update lls_rooms set status = 'finished', phase = null, phase_ends = null,
    result = jsonb_build_object('winner', p_winner, 'roles', v_roles, 'beans', deltas, 'bean_rate', r.bean_rate),
    ver = ver + 1, updated_at = now() where id = p_room;
end $$;

-- 有人死了之后：判胜负；没分出胜负就进入下一阶段
create or replace function public._lls_after_deaths(p_room uuid, p_next text) returns void
language plpgsql security definer set search_path = public as $$
declare w text := _lls_winner(p_room);
begin
  if w is not null then perform _lls_finish(p_room, w); return; end if;
  if p_next = 'day' then perform _lls_day(p_room); else perform _lls_night(p_room); end if;
end $$;

-- 猎人死了（不是被毒死）可以开枪
create or replace function public._lls_hunter_or(p_room uuid, p_dead int[], p_poisoned int, p_next text) returns void
language plpgsql security definer set search_path = public as $$
declare hs int;
begin
  select p.seat into hs from lls_players p join lls_roles r using (room_id, user_id)
  where p.room_id = p_room and r.role = 'hunter' and p.seat = any (coalesce(p_dead, '{}'))
    and p.seat is distinct from p_poisoned limit 1;
  -- 人数打平本来算狼赢，但猎人这一枪可能翻盘，所以先让他开枪
  if hs is not null and (_lls_winner(p_room) is null or (not _lls_sides(p_room)
      and exists (select 1 from lls_players p join lls_roles r using (room_id, user_id) where p.room_id = p_room and p.alive and r.role = 'wolf')
      and exists (select 1 from lls_players p join lls_roles r using (room_id, user_id) where p.room_id = p_room and p.alive and r.role <> 'wolf'))) then
    update lls_secret set data = data || jsonb_build_object('hunter', hs, 'hunter_next', p_next) where room_id = p_room;
    perform _lls_set_phase(p_room, 'hunter', 20);
  else
    perform _lls_after_deaths(p_room, p_next);
  end if;
end $$;

-- 天亮：结算刀口、守卫、解药、毒药
create or replace function public._lls_dawn(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare s jsonb; r lls_rooms; dead int[] := '{}'; k int; g int; pz int; saved boolean;
begin
  select * into r from lls_rooms where id = p_room;
  select data into s from lls_secret where room_id = p_room;
  k := (s->>'kill')::int; g := (s->>'guard')::int; pz := (s->>'poisoned')::int; saved := coalesce((s->>'saved')::boolean, false);
  -- 刀口：被守或被救就活；同守同救照样死
  if k is not null and ((saved and g is not distinct from k) or (not saved and g is distinct from k)) then
    dead := dead || k;
  end if;
  if pz is not null and not (pz = any (dead)) then dead := dead || pz; end if;
  update lls_players set alive = false where room_id = p_room and seat = any (dead);
  update lls_secret set data = data || jsonb_build_object('guard_last', g) where room_id = p_room;
  perform _lls_log(p_room, jsonb_build_object('kind', 'night', 'day', r.day,
    'dead', (select coalesce(jsonb_agg(x order by x), '[]'::jsonb) from unnest(dead) x)));
  perform _lls_hunter_or(p_room, dead, pz, 'day');
end $$;

-- 狼人今晚的刀口：票数最多的；平票取最后一个改票的
create or replace function public._lls_wolf_target(p_room uuid, p_day int) returns int
language sql stable security definer set search_path = public as $$
  select target from (
    select target, count(*) c, max(at) last from lls_actions
    where room_id = p_room and day = p_day and phase = 'night' and kind = 'kill' and target is not null
    group by target) t
  order by c desc, last desc limit 1
$$;

-- 推进到下一阶段（时间到了，或白天大家都操作完了）
create or replace function public._lls_next(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r lls_rooms; s jsonb; a record; votes jsonb := '{}'; top int; topc int; second int; ex int; hs int;
  voted int := 0; blank int := 0;
begin
  select * into r from lls_rooms where id = p_room for update;
  if r.status <> 'playing' then return; end if;
  select data into s from lls_secret where room_id = p_room;

  if r.phase = 'night' then
    select target into a from lls_actions
      where room_id = p_room and day = r.day and phase = 'night' and kind = 'guard' limit 1;
    update lls_secret set data = data || jsonb_build_object('kill', _lls_wolf_target(p_room, r.day), 'guard', a.target)
      where room_id = p_room;
    -- 配了女巫的局，女巫阶段固定有，哪怕女巫死了或者药用完了（不然别人能从时间猜出来）；没配女巫就直接天亮
    if exists (select 1 from lls_roles where room_id = p_room and role = 'witch') then
      perform _lls_set_phase(p_room, 'witch', 20);
    else
      perform _lls_dawn(p_room);
    end if;

  elsif r.phase = 'witch' then
    select kind, target into a from lls_actions
      where room_id = p_room and day = r.day and phase = 'witch' limit 1;
    if a.kind = 'save' then
      update lls_secret set data = data || '{"saved": true, "antidote": false}'::jsonb where room_id = p_room;
    elsif a.kind = 'poison' then
      update lls_secret set data = data || jsonb_build_object('poisoned', a.target, 'poison', false) where room_id = p_room;
    end if;
    perform _lls_dawn(p_room);

  elsif r.phase = 'day' then
    perform _lls_set_phase(p_room, 'vote', 30);

  elsif r.phase = 'vote' then
    -- 每个活人投了谁；弃票和到时间没投的都记成 null，算弃票
    for a in select p.seat, x.target from lls_players p left join lls_actions x on x.room_id = p.room_id and x.user_id = p.user_id
               and x.day = r.day and x.phase = 'vote' and x.kind = 'vote'
             where p.room_id = p_room and p.alive order by p.seat loop
      votes := votes || jsonb_build_object(a.seat::text, a.target);
      if a.target is null then blank := blank + 1; else voted := voted + 1; end if;
    end loop;
    select target, count(*) into top, topc from lls_actions
      where room_id = p_room and day = r.day and phase = 'vote' and kind = 'vote' and target is not null
      group by target order by count(*) desc limit 1;
    select count(*) into second from (
      select target from lls_actions where room_id = p_room and day = r.day and phase = 'vote' and kind = 'vote' and target is not null
      group by target having count(*) = topc) t;
    ex := case when top is not null and second = 1 and blank <= voted then top end;   -- 平票、或者弃票的比投票的多，没人出局
    if ex is not null then update lls_players set alive = false where room_id = p_room and seat = ex; end if;
    perform _lls_log(p_room, jsonb_build_object('kind', 'vote', 'day', r.day, 'votes', votes, 'out', ex, 'voted', voted, 'blank', blank));
    perform _lls_hunter_or(p_room, case when ex is null then '{}'::int[] else array[ex] end, null, 'night');

  elsif r.phase = 'hunter' then
    hs := (s->>'hunter')::int;
    select target into a from lls_actions
      where room_id = p_room and day = r.day and phase = 'hunter' and kind = 'shoot' limit 1;
    if a.target is not null then
      update lls_players set alive = false where room_id = p_room and seat = a.target;
    end if;
    perform _lls_log(p_room, jsonb_build_object('kind', 'shot', 'day', r.day, 'seat', hs, 'target', a.target));
    update lls_secret set data = data - 'hunter' where room_id = p_room;
    perform _lls_after_deaths(p_room, coalesce(s->>'hunter_next', 'day'));
  end if;
end $$;

-- 时间到了就推进（任何在房间里的人都可以调用）
create or replace function public.lls_tick(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  if exists (select 1 from lls_rooms where id = p_room and status = 'playing' and phase_ends <= now()) then
    perform _lls_next(p_room);
  end if;
end $$;

-- 白天：活人都点了「发言完毕」就提前进入投票；投票：活人都投了就提前结算
create or replace function public._lls_maybe_early(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r lls_rooms; need int; got int; kinds text[];
begin
  select * into r from lls_rooms where id = p_room;
  if r.phase not in ('day', 'vote', 'hunter') then return; end if;
  if r.phase = 'hunter' then
    if exists (select 1 from lls_actions where room_id = p_room and day = r.day and phase = 'hunter') then perform _lls_next(p_room); end if;
    return;
  end if;
  kinds := case r.phase when 'day' then array['ready'] else array['vote', 'abstain'] end;
  select count(*) into need from lls_players where room_id = p_room and alive;
  select count(*) into got from lls_actions x join lls_players p on p.room_id = x.room_id and p.user_id = x.user_id
    where x.room_id = p_room and x.day = r.day and x.phase = r.phase and x.kind = any (kinds) and p.alive;
  if got >= need then perform _lls_next(p_room); end if;
end $$;

-- ---------- 大厅 / 房间 ----------
-- 是否还在一局进行中的狼人杀里（10 分钟没人动的对局算作已放弃，不再挡着）
create or replace function public._lls_busy(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from lls_players p join lls_rooms r on r.id = p.room_id
                 where p.user_id = p_user and r.status = 'playing' and r.updated_at > now() - interval '10 minutes')
$$;

create or replace function public._lls_leave_all(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  -- 只离开还没开始、已经结束、或者 10 分钟没人动的房间；正常进行中的对局不能走
  for x in select p.room_id, r.host, r.status from lls_players p join lls_rooms r on r.id = p.room_id
           where p.user_id = p_user and (r.status <> 'playing' or r.updated_at < now() - interval '10 minutes') loop
    delete from lls_players where room_id = x.room_id and user_id = p_user;
    if not exists (select 1 from lls_players where room_id = x.room_id) then
      delete from lls_rooms where id = x.room_id;
    else
      if x.host = p_user then
        update lls_rooms set host = (select user_id from lls_players where room_id = x.room_id order by seat limit 1)
          where id = x.room_id;
      end if;
      perform _lls_touch(x.room_id);
    end if;
  end loop;
  delete from lls_spectators where user_id = p_user;
end $$;

create or replace function public.lls_create_room(p_name text, p_room_name text, p_size int) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); rid uuid; nm text := _hub_name_for(uid, p_name); lk hub_config;
begin
  select * into lk from hub_config where id = 1;
  if lk.rooms_locked and not _hub_is_admin() then
    raise exception '%', coalesce(nullif(btrim(coalesce(lk.rooms_lock_msg, '')), ''), '管理员暂时关闭了创建房间');
  end if;
  if p_size not in (6, 9, 12) then raise exception '标准板子只有 6、9、12 人，开房后可以自己调角色'; end if;
  if _lls_busy(uid) then raise exception '你还有一局狼人杀没打完'; end if;
  if coalesce((select beans from hub_wallets where user_id = uid), 10000) < 100 then
    raise exception '欢乐豆不够，至少需要 100 豆';
  end if;
  if _ddz_in_game(uid) is not null then raise exception '你还有一局斗地主没打完'; end if;
  if _spy_busy(uid) then raise exception '你还有一局谁是卧底没打完'; end if;
  perform _lls_leave_all(uid);
  perform _ddz_leave_all(uid);
  perform _spy_leave_all(uid);
  perform _hub_wallet(uid, nm);
  delete from lls_rooms where updated_at < now() - interval '6 hours';
  insert into lls_rooms(name, host, size, roles)
  values (coalesce(nullif(left(btrim(coalesce(p_room_name, '')), 20), ''), nm || '的狼人杀'), uid, p_size, _lls_default_roles(p_size))
  returning id into rid;
  insert into lls_players(room_id, user_id, seat, name) values (rid, uid, 0, nm);
  insert into lls_secret(room_id) values (rid);
  return rid;
end $$;

create or replace function public.lls_join_room(p_room uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r lls_rooms; n int; s int;
begin
  if exists (select 1 from lls_players where room_id = p_room and user_id = uid) then return; end if;
  select * into r from lls_rooms where id = p_room;
  if not found then raise exception '房间不存在'; end if;
  if coalesce((select beans from hub_wallets where user_id = uid), 10000) < r.bean_rate then
    raise exception '欢乐豆不够，这个房间至少需要 % 豆', r.bean_rate;
  end if;
  if _lls_busy(uid) then raise exception '你还有一局狼人杀没打完'; end if;
  if _ddz_in_game(uid) is not null then raise exception '你还有一局斗地主没打完'; end if;
  if _spy_busy(uid) then raise exception '你还有一局谁是卧底没打完'; end if;
  perform _lls_leave_all(uid);
  perform _ddz_leave_all(uid);
  perform _spy_leave_all(uid);
  select * into r from lls_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.status = 'playing' then raise exception '游戏进行中，无法加入'; end if;
  select count(*) into n from lls_players where room_id = p_room;
  if n >= r.size then raise exception '房间已满'; end if;
  select min(g) into s from generate_series(0, r.size - 1) g where g not in (select seat from lls_players where room_id = p_room);
  insert into lls_players(room_id, user_id, seat, name) values (p_room, uid, s, _hub_name_for(uid, p_name));
  perform _hub_wallet(uid, _hub_clean_name(p_name));
  perform _lls_touch(p_room);
end $$;

create or replace function public.lls_leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  if exists (select 1 from lls_rooms where id = p_room and status = 'playing' and updated_at > now() - interval '10 minutes')
     and exists (select 1 from lls_players where room_id = p_room and user_id = uid) then
    raise exception '对局中不能离开';
  end if;
  delete from lls_spectators where room_id = p_room and user_id = uid;
  perform _lls_leave_all(uid);
end $$;

create or replace function public.lls_kick(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r lls_rooms;
begin
  select * into r from lls_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以移出玩家'; end if;
  if r.status = 'playing' then raise exception '对局中不能移出玩家'; end if;
  delete from lls_players where room_id = p_room and user_id = p_user and user_id <> r.host;
  perform _lls_touch(p_room);
end $$;

drop function if exists public.lls_set_options(uuid, int, int);
create or replace function public.lls_set_options(p_room uuid, p_size int, p_rate int, p_roles jsonb default null) returns void
language plpgsql security definer set search_path = public as $$
declare r lls_rooms; n int; total int; cfg jsonb;
begin
  select * into r from lls_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以设置'; end if;
  if r.status = 'playing' then raise exception '对局进行中，不能修改'; end if;
  -- 选标准板子，或者自己配角色
  cfg := case when p_roles is not null then p_roles when p_size is not null then _lls_default_roles(p_size) end;
  if p_size is not null and p_roles is null and cfg is null then raise exception '标准板子只有 6、9、12 人'; end if;
  if cfg is not null then
    total := _lls_check_roles(cfg);
    select count(*) into n from lls_players where room_id = p_room;
    if n > total then raise exception '房间里已经有 % 人，不能改成 % 人局', n, total; end if;
    update lls_rooms set size = total, roles = (select jsonb_object_agg(k, v) from jsonb_each(cfg) e(k, v) where v::text::int > 0)
      where id = p_room;
  end if;
  if p_rate is not null then
    if p_rate < 1 or p_rate > 10000 then raise exception '每局欢乐豆需要在 1 到 10000 之间'; end if;
    update lls_rooms set bean_rate = p_rate where id = p_room;
  end if;
  perform _lls_touch(p_room);
end $$;

create or replace function public.lls_start_game(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r lls_rooms; n int; poor text; v_roles text[];
begin
  select * into r from lls_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以开始'; end if;
  if r.status = 'playing' then raise exception '游戏已经开始'; end if;
  select count(*) into n from lls_players where room_id = p_room;
  if n <> r.size then raise exception '需要正好 % 名玩家才能开始（现在 % 人）', r.size, n; end if;
  select string_agg(p.name, '、') into poor from lls_players p left join hub_wallets w using (user_id)
    where p.room_id = p_room and coalesce(w.beans, 0) < r.bean_rate;
  if poor is not null then raise exception '欢乐豆不够这局的赌注（% 豆）：%', r.bean_rate, poor; end if;
  -- 座位重新排成 0..n-1，然后随机发身份
  with o as (select user_id, (row_number() over (order by seat) - 1)::int as s from lls_players where room_id = p_room)
  update lls_players p set seat = o.s + 1000 from o where p.room_id = p_room and p.user_id = o.user_id;
  update lls_players set seat = seat - 1000, alive = true where room_id = p_room;
  delete from lls_roles where room_id = p_room;
  delete from lls_actions where room_id = p_room;
  delete from lls_messages where room_id = p_room;
  v_roles := _lls_role_list(r.roles);
  if coalesce(array_length(v_roles, 1), 0) <> r.size then raise exception '角色配置和人数对不上，请房主重新设置'; end if;
  insert into lls_roles(room_id, user_id, role)
  select p_room, p.user_id, v_roles[k.i]
  from (select user_id, row_number() over (order by random()) i from lls_players where room_id = p_room) p
  join (select generate_series(1, r.size) i) k on k.i = p.i;
  insert into lls_secret(room_id, data) values (p_room, '{"antidote": true, "poison": true}')
    on conflict (room_id) do update set data = '{"antidote": true, "poison": true}';
  update lls_rooms set status = 'playing', day = 0, log = '[]', result = null, message = null, round = round + 1
    where id = p_room;
  perform _lls_night(p_room);
end $$;

-- ---------- 操作：夜里行动、白天发言完毕、投票、开枪 ----------
create or replace function public.lls_act(p_room uuid, p_kind text, p_target int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r lls_rooms; me lls_players; role text; s jsonb; tgt lls_players; res jsonb; k int;
begin
  select * into r from lls_rooms where id = p_room for update;
  if not found or r.status <> 'playing' then raise exception '现在不能操作'; end if;
  if r.phase_ends <= now() then perform _lls_next(p_room); raise exception '这个阶段已经结束了'; end if;
  select * into me from lls_players where room_id = p_room and user_id = uid;
  if not found then raise exception '你不在这局里'; end if;
  role := _lls_role(p_room, uid);
  select data into s from lls_secret where room_id = p_room;
  if p_target is not null then
    select * into tgt from lls_players where room_id = p_room and seat = p_target;
    if not found then raise exception '没有这个座位'; end if;
  end if;

  if r.phase = 'hunter' then
    if me.seat is distinct from (s->>'hunter')::int then raise exception '现在是猎人开枪时间'; end if;
    if p_kind not in ('shoot', 'skip') then raise exception '操作不对'; end if;
    if p_kind = 'shoot' and (p_target is null or not tgt.alive or p_target = me.seat) then raise exception '只能带走一名活着的其他玩家'; end if;
  else
    if not me.alive then raise exception '你已经出局了'; end if;
    if r.phase = 'night' then
      if p_kind = 'kill' and role = 'wolf' then
        if p_target is null or not tgt.alive then raise exception '只能刀活着的玩家'; end if;
      elsif p_kind = 'check' and role = 'seer' then
        if p_target is null or not tgt.alive or p_target = me.seat then raise exception '只能查验活着的其他玩家'; end if;
        if exists (select 1 from lls_actions where room_id = p_room and day = r.day and phase = 'night' and user_id = uid) then
          raise exception '今晚已经验过了';
        end if;
        res := jsonb_build_object('seat', p_target, 'wolf', _lls_role(p_room, tgt.user_id) = 'wolf');
      elsif p_kind = 'guard' and role = 'guard' then
        if p_target is null or not tgt.alive then raise exception '只能守活着的玩家'; end if;
        if p_target = (s->>'guard_last')::int then raise exception '不能连续两晚守同一个人'; end if;
      else
        raise exception '你今晚没有这个操作';
      end if;
    elsif r.phase = 'witch' then
      if role <> 'witch' then raise exception '现在是女巫的时间'; end if;
      if exists (select 1 from lls_actions where room_id = p_room and day = r.day and phase = 'witch' and user_id = uid) then
        raise exception '今晚已经用过了';
      end if;
      k := (s->>'kill')::int;
      if p_kind = 'save' then
        if not coalesce((s->>'antidote')::boolean, false) then raise exception '解药已经用掉了'; end if;
        if k is null then raise exception '今晚没有人被刀'; end if;
        p_target := k;
      elsif p_kind = 'poison' then
        if not coalesce((s->>'poison')::boolean, false) then raise exception '毒药已经用掉了'; end if;
        if p_target is null or not tgt.alive or p_target = me.seat then raise exception '只能毒活着的其他玩家'; end if;
      elsif p_kind <> 'skip' then
        raise exception '操作不对';
      end if;
    elsif r.phase = 'day' then
      if p_kind <> 'ready' then raise exception '白天先发言，时间到了或者大家都点「发言完毕」再投票'; end if;
    elsif r.phase = 'vote' then
      if p_kind = 'vote' then
        if p_target is null or not tgt.alive then raise exception '只能投活着的玩家'; end if;
      elsif p_kind = 'abstain' then
        p_target := null;
      else
        raise exception '操作不对';
      end if;
    end if;
  end if;

  insert into lls_actions(room_id, day, phase, user_id, kind, target, result)
  values (p_room, r.day, r.phase, uid, p_kind, p_target, res)
  on conflict (room_id, day, phase, user_id) do update set kind = excluded.kind, target = excluded.target,
    result = excluded.result, at = now();
  perform _lls_touch(p_room);
  perform _lls_maybe_early(p_room);
  return coalesce(res, '{}'::jsonb);
end $$;

-- ---------- 聊天 ----------
create or replace function public.lls_send_message(p_room uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r lls_rooms; me lls_players; t text := btrim(coalesce(p_text, '')); ch text; nm text; m lls_messages;
begin
  if t = '' then raise exception '说点什么吧'; end if;
  if char_length(t) > 100 then raise exception '一条消息最多 100 个字'; end if;
  select * into r from lls_rooms where id = p_room;
  if not found then raise exception '房间不存在'; end if;
  select * into me from lls_players where room_id = p_room and user_id = uid;
  if found then nm := me.name;
  else
    select name into nm from lls_spectators where room_id = p_room and user_id = uid;
    if nm is null then raise exception '你不在这个房间'; end if;
  end if;
  if r.status <> 'playing' then ch := 'all';
  elsif me.user_id is null or not me.alive then ch := 'dead';
  elsif r.phase in ('night', 'witch') then
    if _lls_role(p_room, uid) = 'wolf' then ch := 'wolf'; else raise exception '天黑请闭眼，夜里不能说话'; end if;
  else ch := 'all';
  end if;
  if not _hub_is_admin() and (select count(*) from lls_messages where user_id = uid and created_at > now() - interval '10 seconds') >= 5 then
    raise exception '发太快了，歇一会儿';
  end if;
  insert into lls_messages(room_id, user_id, name, channel, day, text, bub) values (p_room, uid, nm, ch, r.day, t, _hub_look(uid)->>'c') returning * into m;
  delete from lls_messages where room_id = p_room and id < (select id from lls_messages where room_id = p_room order by id desc offset 300 limit 1);
  return to_jsonb(m);
end $$;

-- ---------- 观战 ----------
create or replace function public.lls_spectate(p_room uuid, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  if not exists (select 1 from lls_rooms where id = p_room) then raise exception '房间不存在'; end if;
  if exists (select 1 from lls_players where room_id = p_room and user_id = uid) then return 'player'; end if;
  delete from lls_spectators where user_id = uid and room_id <> p_room;
  delete from lls_spectators where last_seen < now() - interval '10 minutes';
  insert into lls_spectators(room_id, user_id, name) values (p_room, uid, _hub_name_for(uid, p_name))
    on conflict (room_id, user_id) do update set name = excluded.name, last_seen = now();
  return 'watch';
end $$;

-- ---------- 状态：按身份过滤 ----------
create or replace function public.lls_get_state(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r lls_rooms; me lls_players; role text; s jsonb; see_all boolean; mine jsonb; extra jsonb := '{}';
begin
  select * into r from lls_rooms where id = p_room;
  if not found then return null; end if;
  select * into me from lls_players where room_id = p_room and user_id = uid;
  role := case when me.user_id is not null then _lls_role(p_room, uid) end;
  select data into s from lls_secret where room_id = p_room;
  -- 管理员观战（不在这局里）能看所有身份；结束后所有人都能看
  see_all := r.status = 'finished' or (me.user_id is null and _hub_is_admin());
  select to_jsonb(x) - 'room_id' - 'user_id' - 'at' into mine from lls_actions x
    where x.room_id = p_room and x.day = r.day and x.phase = r.phase and x.user_id = uid;

  if r.status = 'playing' and role is not null then
    if role = 'wolf' then
      extra := extra || jsonb_build_object(
        'wolves', (select jsonb_agg(p.seat order by p.seat) from lls_players p join lls_roles x using (room_id, user_id)
                   where p.room_id = p_room and x.role = 'wolf'),
        'wolf_picks', case when r.phase = 'night' then (
          select coalesce(jsonb_object_agg(p.seat::text, a.target), '{}'::jsonb) from lls_actions a
          join lls_players p on p.room_id = a.room_id and p.user_id = a.user_id
          where a.room_id = p_room and a.day = r.day and a.phase = 'night' and a.kind = 'kill') end);
    elsif role = 'seer' then
      extra := extra || jsonb_build_object('checks', (
        select coalesce(jsonb_agg(a.result || jsonb_build_object('day', a.day) order by a.day), '[]'::jsonb)
        from lls_actions a where a.room_id = p_room and a.user_id = uid and a.kind = 'check'));
    elsif role = 'witch' then
      extra := extra || jsonb_build_object('antidote', coalesce((s->>'antidote')::boolean, false),
        'poison', coalesce((s->>'poison')::boolean, false),
        'victim', case when r.phase = 'witch' and coalesce((s->>'antidote')::boolean, false) then (s->>'kill')::int end);
    elsif role = 'guard' then
      extra := extra || jsonb_build_object('guard_last', (s->>'guard_last')::int);
    end if;
  end if;
  if r.phase = 'hunter' then extra := extra || jsonb_build_object('hunter', (s->>'hunter')::int); end if;

  return jsonb_build_object(
    'room', to_jsonb(r),
    'now', now(),
    'players', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'seat', p.seat, 'name', p.name, 'alive', p.alive,
        'beans', coalesce(w.beans, 10000), 'title', _hub_title(p.user_id), 'look', _hub_look(p.user_id), 'is_admin', exists (select 1 from hub_admins a where a.user_id = p.user_id),
        'role', case when see_all or p.user_id = uid
                       or (role = 'wolf' and r.status = 'playing' and _lls_role(p_room, p.user_id) = 'wolf')
                     then _lls_role(p_room, p.user_id) end,
        'acted', case when r.phase in ('day', 'vote') then exists (select 1 from lls_actions a where a.room_id = p_room
                   and a.day = r.day and a.phase = r.phase and a.user_id = p.user_id) end)
      order by p.seat) from lls_players p left join hub_wallets w using (user_id) where p.room_id = p_room), '[]'::jsonb),
    'spectators', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.name))
      from lls_spectators x where x.room_id = p_room and x.last_seen > now() - interval '60 seconds'), '[]'::jsonb),
    'me', case when me.user_id is not null then jsonb_build_object('seat', me.seat, 'alive', me.alive, 'role', role) end,
    'mine', mine,
    'info', extra,
    'see_all', see_all and r.status <> 'finished');
end $$;

-- ---------- 管理员 ----------
create or replace function public.lls_admin_room_action(p_room uuid, p_action text, p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  if p_action = 'dissolve' then
    delete from lls_rooms where id = p_room;
  elsif p_action = 'reset' then
    update lls_rooms set status = 'waiting', phase = null, phase_ends = null, day = 0, result = null,
      message = '管理员重置了这一局', ver = ver + 1, updated_at = now() where id = p_room;
    update lls_players set alive = true where room_id = p_room;
    delete from lls_roles where room_id = p_room;
    delete from lls_actions where room_id = p_room;
  elsif p_action = 'kick' then
    delete from lls_players where room_id = p_room and user_id = p_user;
    perform _lls_touch(p_room);
  else
    return jsonb_build_object('error', '未知操作');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- =====================================================================
-- ========== 谁是卧底（spy_）：每人一个词，有人的词不一样 ==========
-- =====================================================================
-- 谁都不会被告知自己是平民还是卧底，只能看到自己的词；身份和词在结束前只有服务器知道

create table if not exists public.spy_rooms (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  host uuid not null,
  spies int not null default 0,               -- 卧底人数，0 = 按人数自动
  blank boolean not null default false,       -- 有没有白板（没有词的人）
  speak_secs int not null default 45,         -- 每人描述多少秒
  bean_rate int not null default 100,         -- 每局输赢多少欢乐豆
  status text not null default 'waiting',     -- waiting / playing / finished
  phase text,                                 -- deal 看词 / speak 描述 / vote 投票 / reveal 公布结果
  day int not null default 0,                 -- 第几轮
  speaker int,                                -- 正在描述的座位
  queue int[] not null default '{}',          -- 后面还有谁要描述
  first_seat int,                             -- 这一轮从谁开始
  pk int[],                                   -- 平票加赛的座位；空 = 正常的一轮
  cfg jsonb,                                  -- 开局时的人数 {"n":5,"spy":1,"blank":0}
  phase_ends timestamptz,
  log jsonb not null default '[]'::jsonb,     -- 公开的记录：描述、投票、谁出局
  result jsonb,
  message text,
  ver int not null default 0,
  round int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.spy_players (
  room_id uuid not null references public.spy_rooms(id) on delete cascade,
  user_id uuid not null,
  seat int not null,
  name text not null,
  alive boolean not null default true,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id),
  unique (room_id, seat)
);
create index if not exists spy_players_user_idx on public.spy_players(user_id);

create table if not exists public.spy_spectators (
  room_id uuid not null references public.spy_rooms(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  last_seen timestamptz not null default now(),
  primary key (room_id, user_id)
);

-- 以下四张表谁都不能直接读，只能通过 spy_get_state 过滤后拿到
create table if not exists public.spy_words (
  id serial primary key,
  a text not null,
  b text not null,
  unique (a, b)
);
create table if not exists public.spy_roles (
  room_id uuid not null references public.spy_rooms(id) on delete cascade,
  user_id uuid not null,
  role text not null,                         -- civ 平民 / spy 卧底 / blank 白板
  word text,                                  -- 白板没有词
  primary key (room_id, user_id)
);
create table if not exists public.spy_secret (
  room_id uuid primary key references public.spy_rooms(id) on delete cascade,
  data jsonb not null default '{}'::jsonb     -- 这局的两个词、这个房间用过的词
);
create table if not exists public.spy_actions (
  room_id uuid not null references public.spy_rooms(id) on delete cascade,
  day int not null,
  pk boolean not null default false,          -- 是不是加赛的那次投票
  user_id uuid not null,
  target int,                                 -- 空 = 弃票
  at timestamptz not null default now(),
  primary key (room_id, day, pk, user_id)
);

create table if not exists public.spy_messages (
  id bigserial primary key,
  room_id uuid not null references public.spy_rooms(id) on delete cascade,
  user_id uuid not null,
  name text not null,
  channel text not null default 'all',        -- all 所有人 / dead 出局的人和观战
  day int not null default 0,
  text text not null,
  bub text,                                   -- 聊天气泡
  created_at timestamptz not null default now()
);
create index if not exists spy_messages_room_idx on public.spy_messages(room_id, id);

alter table public.spy_rooms enable row level security;
alter table public.spy_players enable row level security;
alter table public.spy_spectators enable row level security;
alter table public.spy_words enable row level security;
alter table public.spy_roles enable row level security;
alter table public.spy_secret enable row level security;
alter table public.spy_actions enable row level security;
alter table public.spy_messages enable row level security;
revoke all on public.spy_rooms, public.spy_players, public.spy_spectators, public.spy_words, public.spy_roles,
  public.spy_secret, public.spy_actions, public.spy_messages from anon, authenticated;
grant select on public.spy_rooms, public.spy_players, public.spy_spectators, public.spy_messages to anon, authenticated;

-- 谁能看到哪个频道的聊天
create or replace function public._spy_can_read(p_room uuid, p_channel text) returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when p_channel = 'all' then true
    when (select status from spy_rooms where id = p_room) = 'finished' then true
    when p_channel = 'dead' then not exists (select 1 from spy_players where room_id = p_room and user_id = public._hub_me() and alive)
    else false end
$$;

drop policy if exists spy_rooms_read on public.spy_rooms;
create policy spy_rooms_read on public.spy_rooms for select using (public._hub_allowed());
drop policy if exists spy_players_read on public.spy_players;
create policy spy_players_read on public.spy_players for select using (public._hub_allowed());
drop policy if exists spy_spectators_read on public.spy_spectators;
create policy spy_spectators_read on public.spy_spectators for select using (public._hub_allowed());
drop policy if exists spy_messages_read on public.spy_messages;
create policy spy_messages_read on public.spy_messages for select
  using (public._hub_allowed() and public._spy_can_read(room_id, channel));

do $$ begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'spy_rooms') then
    alter publication supabase_realtime add table public.spy_rooms;
  end if;
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'spy_messages') then
    alter publication supabase_realtime add table public.spy_messages;
  end if;
end $$;

-- ---------- 词库：哪个词给平民是随机的 ----------
insert into public.spy_words(a, b) values
  -- 吃的喝的
  ('火锅','麻辣烫'),('奶茶','果茶'),('拿铁','卡布奇诺'),('可乐','雪碧'),('豆浆','牛奶'),('包子','馒头'),('饺子','馄饨'),('汤圆','年糕'),
  ('油条','麻花'),('煎饼果子','手抓饼'),('肉夹馍','汉堡'),('披萨','馅饼'),('寿司','饭团'),('拉面','方便面'),('米线','粉丝'),('炒饭','盖浇饭'),
  ('薯条','薯片'),('炸鸡','烤鸭'),('烤肉','铁板烧'),('小龙虾','大闸蟹'),('冰淇淋','刨冰'),('蛋糕','面包'),('蛋挞','泡芙'),('布丁','果冻'),
  ('巧克力','奶糖'),('棉花糖','爆米花'),('口香糖','薄荷糖'),('西瓜','哈密瓜'),('草莓','樱桃'),('橙子','柚子'),('苹果','梨子'),('香蕉','芒果'),
  ('葡萄','蓝莓'),('榴莲','菠萝蜜'),('土豆','红薯'),('黄瓜','苦瓜'),('辣椒','花椒'),('香菜','大葱'),('臭豆腐','螺蛳粉'),('酱油','老陈醋'),
  ('番茄炒蛋','蒸鸡蛋'),('月饼','粽子'),('糖葫芦','棒棒糖'),('皮蛋','咸鸭蛋'),('柠檬水','酸梅汤'),('瓜子','花生'),
  -- 用的穿的
  ('牙刷','梳子'),('毛巾','纸巾'),('洗发水','沐浴露'),('雨伞','雨衣'),('口罩','面具'),('眼镜','放大镜'),('手表','闹钟'),('枕头','抱枕'),
  ('被子','睡袋'),('拖鞋','凉鞋'),('高跟鞋','靴子'),('书包','行李箱'),('钥匙','门禁卡'),('空调','电风扇'),('冰箱','保险柜'),('微波炉','烤箱'),
  ('洗衣机','洗碗机'),('吸尘器','扫地机器人'),('电梯','扶梯'),('镜子','窗户'),('蜡烛','台灯'),('剪刀','指甲刀'),('胶水','胶带'),('铅笔','圆珠笔'),
  ('橡皮','涂改液'),('充电宝','插线板'),('耳机','音箱'),('键盘','钢琴'),('遥控器','鼠标'),('沙发','摇椅'),('吊床','秋千'),('红包','优惠券'),
  ('身份证','驾驶证'),('气球','风筝'),('拼图','积木'),('魔方','数独'),('扑克牌','麻将'),('飞行棋','跳棋'),('玩偶','手办'),('口红','指甲油'),
  ('香水','花露水'),('项链','手链'),('帽子','头盔'),('袜子','手套'),('羽绒服','棉被'),('校服','西装'),('婚纱','晚礼服'),
  -- 地方
  ('图书馆','书店'),('电影院','KTV'),('健身房','游泳馆'),('超市','便利店'),('机场','高铁站'),('医院','药店'),('酒店','民宿'),('游乐园','动物园'),
  ('沙滩','沙漠'),('博物馆','美术馆'),('停车场','加油站'),('理发店','宠物店'),('食堂','自助餐'),('故宫','长城'),('厨房','阳台'),('夜市','菜市场'),
  -- 人
  ('老师','教练'),('医生','兽医'),('消防员','救生员'),('厨师','美食博主'),('外卖员','快递员'),('演员','主播'),('魔术师','小丑'),('导游','翻译'),
  ('程序员','设计师'),('律师','法官'),('记者','侦探'),('化妆师','发型师'),('班长','课代表'),('同桌','室友'),('宇航员','飞行员'),('裁判','评委'),
  -- 动物
  ('猫咪','兔子'),('哈士奇','野狼'),('老虎','狮子'),('熊猫','考拉'),('企鹅','北极熊'),('乌龟','蜗牛'),('青蛙','袋鼠'),('蝴蝶','蜻蜓'),
  ('蜜蜂','蚊子'),('海豚','鲨鱼'),('章鱼','水母'),('鹦鹉','猫头鹰'),('鸭子','天鹅'),('松鼠','仓鼠'),('骆驼','羊驼'),('蜘蛛','螃蟹'),
  -- 网上和平时
  ('微信','QQ'),('抖音','B站'),('微博','小红书'),('淘宝','拼多多'),('直播','短视频'),('表情包','颜文字'),('自拍','证件照'),('密码','验证码'),
  ('点赞','收藏'),('群聊','朋友圈'),('加班','补课'),('考试','面试'),('请假','迟到'),('生日','纪念日'),('相亲','家长会'),('减肥','健身'),
  ('熬夜','失眠'),('打喷嚏','打哈欠'),('做梦','发呆'),('抢红包','抽奖'),('搬家','大扫除'),
  -- 运动
  ('跑步','跳绳'),('篮球','排球'),('足球','橄榄球'),('羽毛球','网球'),('乒乓球','台球'),('滑雪','滑板'),('瑜伽','太极拳'),('潜水','冲浪'),
  ('钓鱼','捞金鱼'),('拔河','拳击'),('爬山','爬楼梯'),('捉迷藏','老鹰捉小鸡'),('广场舞','芭蕾舞'),
  -- 游戏、动画、电影
  ('王者荣耀','英雄联盟'),('斗地主','狼人杀'),('俄罗斯方块','消消乐'),('我的世界','乐高'),('马里奥','索尼克'),('皮卡丘','哆啦A梦'),('孙悟空','哪吒'),
  ('猪八戒','沙和尚'),('喜羊羊','灰太狼'),('蜘蛛侠','蝙蝠侠'),('钢铁侠','变形金刚'),('哈利波特','柯南'),('白雪公主','灰姑娘'),('圣诞老人','财神爷'),
  ('僵尸','吸血鬼'),('奥特曼','超人'),('恐龙','鳄鱼'),
  -- 自然和交通
  ('太阳','月亮'),('彩虹','极光'),('闪电','烟花'),('下雪','冰雹'),('星星','萤火虫'),('玫瑰','向日葵'),('仙人掌','刺猬'),('雪人','稻草人'),
  ('瀑布','喷泉'),('地铁','公交车'),('自行车','电动车'),('飞机','热气球'),('出租车','顺风车'),('过山车','跳楼机'),('摩天轮','旋转木马')
on conflict do nothing;

-- ---------- 小工具 ----------
create or replace function public._spy_touch(p_room uuid) returns void
language sql security definer set search_path = public as $$
  update spy_rooms set ver = ver + 1, updated_at = now() where id = p_room
$$;

create or replace function public._spy_log(p_room uuid, p_entry jsonb) returns void
language sql security definer set search_path = public as $$
  update spy_rooms set log = log || jsonb_build_array(p_entry) where id = p_room
$$;

create or replace function public._spy_set_phase(p_room uuid, p_phase text, p_secs int) returns void
language sql security definer set search_path = public as $$
  update spy_rooms set phase = p_phase, phase_ends = now() + make_interval(secs => p_secs),
    ver = ver + 1, updated_at = now() where id = p_room
$$;

-- 自动的卧底人数：3-6 人 1 个，7-9 人 2 个，10 人 3 个
create or replace function public._spy_auto(p_n int) returns int
language sql immutable as $$
  select case when p_n <= 6 then 1 when p_n <= 9 then 2 else 3 end
$$;

-- 比较描述用：去掉空格和标点，不分大小写（「火 锅！」也算说了「火锅」）
create or replace function public._spy_plain(p_text text) returns text
language sql immutable as $$
  select lower(regexp_replace(coalesce(p_text, ''), '[[:space:][:punct:]，。！？、；：…—·～“”‘’（）《》【】「」]+', '', 'g'))
$$;

-- 判断胜负：卧底和白板都出局 → 平民赢；活着的卧底加白板不比平民少 → 卧底赢
create or replace function public._spy_winner(p_room uuid) returns text
language sql stable security definer set search_path = public as $$
  select case when bad = 0 then 'civ' when bad >= good then 'spy' end from (
    select count(*) filter (where r.role <> 'civ') as bad, count(*) filter (where r.role = 'civ') as good
    from spy_players p join spy_roles r using (room_id, user_id) where p.room_id = p_room and p.alive) t
$$;

create or replace function public._spy_finish(p_room uuid, p_winner text) returns void
language plpgsql security definer set search_path = public as $$
declare r spy_rooms; pl record; win boolean; d int; nb int; who jsonb := '[]'; s jsonb;
begin
  select * into r from spy_rooms where id = p_room for update;
  select data into s from spy_secret where room_id = p_room;
  for pl in select p.user_id, p.seat, p.name, p.alive, x.role, x.word from spy_players p join spy_roles x using (room_id, user_id)
            where p.room_id = p_room order by p.seat loop
    win := (pl.role = 'civ') = (p_winner = 'civ');
    perform _hub_wallet(pl.user_id);
    select beans into nb from hub_wallets where user_id = pl.user_id for update;
    d := case when win then r.bean_rate else -least(r.bean_rate, coalesce(nb, 0)) end;
    update hub_wallets set beans = beans + d, updated_at = now() where user_id = pl.user_id;
    perform _hub_stat(pl.user_id, jsonb_build_object('spy_play', 1) || case when win then jsonb_build_object('spy_win_' || pl.role, 1) else '{}'::jsonb end);
    who := who || jsonb_build_object('user_id', pl.user_id, 'seat', pl.seat, 'name', pl.name, 'alive', pl.alive,
      'role', pl.role, 'word', pl.word, 'win', win, 'beans', d);
  end loop;
  update spy_rooms set status = 'finished', phase = null, phase_ends = null, speaker = null, queue = '{}', pk = null,
    result = jsonb_build_object('winner', p_winner, 'words', jsonb_build_object('civ', s->>'civ', 'spy', s->>'spy'),
      'players', who, 'bean_rate', r.bean_rate),
    ver = ver + 1, updated_at = now() where id = p_room;
end $$;

-- 取消这一局，回到等待状态，欢乐豆不变
create or replace function public._spy_abort(p_room uuid, p_msg text) returns void
language plpgsql security definer set search_path = public as $$
begin
  update spy_rooms set status = 'waiting', phase = null, phase_ends = null, day = 0, speaker = null, queue = '{}', pk = null,
    log = '[]', result = null, message = p_msg, ver = ver + 1, updated_at = now() where id = p_room;
  update spy_players set alive = true where room_id = p_room;
  delete from spy_roles where room_id = p_room;
  delete from spy_actions where room_id = p_room;
end $$;

-- 轮到下一个人描述；都说完了就投票
create or replace function public._spy_turn(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r spy_rooms; s int; rest int[];
begin
  select * into r from spy_rooms where id = p_room;
  rest := r.queue;
  loop
    s := rest[1]; rest := rest[2:];
    exit when s is null or exists (select 1 from spy_players where room_id = p_room and seat = s and alive);
  end loop;
  update spy_rooms set speaker = s, queue = coalesce(rest, '{}') where id = p_room;
  if s is null then perform _spy_set_phase(p_room, 'vote', 90);
  else perform _spy_set_phase(p_room, 'speak', r.speak_secs); end if;
end $$;

-- 新的一轮：第一轮从开局抽到的人开始，以后每轮往后挪一位（跳过出局的）
create or replace function public._spy_round(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r spy_rooms; f int;
begin
  select * into r from spy_rooms where id = p_room;
  if r.day = 0 then f := r.first_seat;
  else
    select seat into f from spy_players where room_id = p_room and alive order by (seat <= r.first_seat), seat limit 1;
  end if;
  update spy_rooms set day = day + 1, first_seat = f, pk = null,
    queue = array(select seat from spy_players where room_id = p_room and alive order by (seat < f), seat) where id = p_room;
  perform _spy_turn(p_room);
end $$;

-- 数票：弃票（没投也算）的人比投票的人多就无效；第一次平票，平票的人加赛；加赛还平，没人出局
create or replace function public._spy_tally(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r spy_rooms; a record; votes jsonb := '{}'; voted int := 0; blank int := 0; tops int[]; ex int; v_role text;
begin
  select * into r from spy_rooms where id = p_room;
  for a in select p.seat, t.seat as target from spy_players p
             left join spy_actions x on x.room_id = p.room_id and x.user_id = p.user_id and x.day = r.day and x.pk = (r.pk is not null)
             left join spy_players t on t.room_id = p.room_id and t.seat = x.target and t.alive
           where p.room_id = p_room and p.alive order by p.seat loop
    votes := votes || jsonb_build_object(a.seat::text, a.target);
    if a.target is null then blank := blank + 1; else voted := voted + 1; end if;
  end loop;
  if voted > 0 and blank <= voted then
    select array_agg(s order by s) into tops from (
      select v.value::int as s, rank() over (order by count(*) desc) as k from jsonb_each_text(votes) v where v.value is not null group by v.value) t
    where k = 1;
    if array_length(tops, 1) = 1 then ex := tops[1]; tops := null; end if;
  end if;
  if ex is not null then
    update spy_players set alive = false where room_id = p_room and seat = ex;
    select x.role into v_role from spy_roles x join spy_players p using (room_id, user_id) where p.room_id = p_room and p.seat = ex;
  end if;
  perform _spy_log(p_room, jsonb_build_object('kind', 'vote', 'day', r.day, 'pk', r.pk is not null, 'votes', votes, 'voted', voted, 'blank', blank,
    'out', ex, 'role', v_role, 'tie', to_jsonb(tops)));
  perform _spy_set_phase(p_room, 'reveal', case when ex is null then 5 else 7 end);
end $$;

-- 推进到下一步（时间到了，或者大家都投完了）
create or replace function public._spy_next(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r spy_rooms; w text; last jsonb; tie int[]; idle int; n int;
begin
  select * into r from spy_rooms where id = p_room for update;
  if r.status <> 'playing' then return; end if;
  if r.phase = 'deal' then
    perform _spy_round(p_room);
  elsif r.phase = 'speak' then
    perform _spy_log(p_room, jsonb_build_object('kind', 'say', 'day', r.day, 'pk', r.pk is not null, 'seat', r.speaker, 'text', null, 'voice', false));
    perform _spy_turn(p_room);
  elsif r.phase = 'vote' then
    perform _spy_tally(p_room);
  elsif r.phase = 'reveal' then
    w := _spy_winner(p_room);
    last := r.log -> -1;
    if w is not null then perform _spy_finish(p_room, w); return; end if;
    if r.pk is null and jsonb_typeof(last->'tie') = 'array' then
      -- 加赛：平票的人按发言顺序再说一次，然后只在他们里面投
      select array_agg(seat order by (seat < r.first_seat), seat) into tie from spy_players
        where room_id = p_room and alive and seat in (select value::int from jsonb_array_elements_text(last->'tie'));
      update spy_rooms set pk = tie, queue = tie where id = p_room;
      perform _spy_turn(p_room);
      return;
    end if;
    -- 这一轮超过一半的人既没描述也没投票，都在挂机，不能让剩下的人一直耗着
    select count(*), count(*) filter (where
        not exists (select 1 from jsonb_array_elements(r.log) e where e->>'kind' = 'say' and (e->>'day')::int = r.day
                    and (e->>'seat')::int = p.seat and (e->>'text' is not null or (e->>'voice')::boolean))
        and not exists (select 1 from spy_actions x where x.room_id = p_room and x.day = r.day and x.user_id = p.user_id))
      into n, idle from spy_players p where p.room_id = p_room and p.alive;
    if idle * 2 > n then perform _spy_abort(p_room, '超过一半的人没有操作，这一局取消了，欢乐豆不变'); return; end if;
    perform _spy_round(p_room);
  end if;
end $$;

-- 时间到了就推进（任何在房间里的人都可以调用；锁住以后再看一次时间，两个人同时调用也只推进一步）
create or replace function public.spy_tick(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r spy_rooms;
begin
  if not exists (select 1 from spy_rooms where id = p_room and status = 'playing' and phase_ends <= now()) then return; end if;
  select * into r from spy_rooms where id = p_room for update;
  if r.status = 'playing' and r.phase_ends <= now() then perform _spy_next(p_room); end if;
end $$;

-- ---------- 大厅 / 房间 ----------
-- 是否还在一局进行中的谁是卧底里（10 分钟没人动的对局算作已放弃，不再挡着）
create or replace function public._spy_busy(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from spy_players p join spy_rooms r on r.id = p.room_id
                 where p.user_id = p_user and r.status = 'playing' and r.updated_at > now() - interval '10 minutes')
$$;

create or replace function public._spy_leave_all(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare x record;
begin
  for x in select p.room_id, r.host from spy_players p join spy_rooms r on r.id = p.room_id
           where p.user_id = p_user and (r.status <> 'playing' or r.updated_at < now() - interval '10 minutes') loop
    delete from spy_players where room_id = x.room_id and user_id = p_user;
    if not exists (select 1 from spy_players where room_id = x.room_id) then
      delete from spy_rooms where id = x.room_id;
    else
      if x.host = p_user then
        update spy_rooms set host = (select user_id from spy_players where room_id = x.room_id order by seat limit 1) where id = x.room_id;
      end if;
      perform _spy_touch(x.room_id);
    end if;
  end loop;
  delete from spy_spectators where user_id = p_user;
end $$;

-- 进房前检查：别的游戏没打完不能进
create or replace function public._spy_enter(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if _spy_busy(p_user) then raise exception '你还有一局谁是卧底没打完'; end if;
  if _lls_busy(p_user) then raise exception '你还有一局狼人杀没打完'; end if;
  if _ddz_in_game(p_user) is not null then raise exception '你还有一局斗地主没打完'; end if;
  perform _spy_leave_all(p_user);
  perform _lls_leave_all(p_user);
  perform _ddz_leave_all(p_user);
end $$;

create or replace function public.spy_create_room(p_name text, p_room_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); rid uuid; nm text := _hub_name_for(uid, p_name); lk hub_config;
begin
  select * into lk from hub_config where id = 1;
  if lk.rooms_locked and not _hub_is_admin() then
    raise exception '%', coalesce(nullif(btrim(coalesce(lk.rooms_lock_msg, '')), ''), '管理员暂时关闭了创建房间');
  end if;
  if coalesce((select beans from hub_wallets where user_id = uid), 10000) < 100 then
    raise exception '欢乐豆不够，至少需要 100 豆';
  end if;
  perform _spy_enter(uid);
  perform _hub_wallet(uid, nm);
  delete from spy_rooms where updated_at < now() - interval '6 hours';
  insert into spy_rooms(name, host)
  values (coalesce(nullif(left(btrim(coalesce(p_room_name, '')), 20), ''), nm || '的谁是卧底'), uid) returning id into rid;
  insert into spy_players(room_id, user_id, seat, name) values (rid, uid, 0, nm);
  insert into spy_secret(room_id) values (rid);
  return rid;
end $$;

create or replace function public.spy_join_room(p_room uuid, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r spy_rooms; s int;
begin
  if exists (select 1 from spy_players where room_id = p_room and user_id = uid) then return; end if;
  select * into r from spy_rooms where id = p_room;
  if not found then raise exception '房间不存在'; end if;
  if r.status = 'playing' then raise exception '游戏进行中，无法加入'; end if;
  if coalesce((select beans from hub_wallets where user_id = uid), 10000) < r.bean_rate then
    raise exception '欢乐豆不够，这个房间至少需要 % 豆', r.bean_rate;
  end if;
  perform _spy_enter(uid);
  select * into r from spy_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.status = 'playing' then raise exception '游戏进行中，无法加入'; end if;
  select min(g) into s from generate_series(0, 9) g where g not in (select seat from spy_players where room_id = p_room);
  if s is null then raise exception '房间已满，最多 10 个人'; end if;
  insert into spy_players(room_id, user_id, seat, name) values (p_room, uid, s, _hub_name_for(uid, p_name));
  perform _hub_wallet(uid, _hub_clean_name(p_name));
  perform _spy_touch(p_room);
end $$;

create or replace function public.spy_leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  if exists (select 1 from spy_rooms where id = p_room and status = 'playing' and updated_at > now() - interval '10 minutes')
     and exists (select 1 from spy_players where room_id = p_room and user_id = uid) then
    raise exception '对局中不能离开';
  end if;
  delete from spy_spectators where room_id = p_room and user_id = uid;
  perform _spy_leave_all(uid);
end $$;

create or replace function public.spy_kick(p_room uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r spy_rooms;
begin
  select * into r from spy_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以移出玩家'; end if;
  if r.status = 'playing' then raise exception '对局中不能移出玩家'; end if;
  delete from spy_players where room_id = p_room and user_id = p_user and user_id <> r.host;
  perform _spy_touch(p_room);
end $$;

-- 房主设置，传哪个改哪个：spies 卧底人数（0 自动）、blank 白板、secs 每人描述秒数、rate 每局欢乐豆
create or replace function public.spy_set_options(p_room uuid, p_opts jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare r spy_rooms; bad int;
begin
  select * into r from spy_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以设置'; end if;
  if r.status = 'playing' then raise exception '对局进行中，不能修改'; end if;
  begin
    r.spies := coalesce((p_opts->>'spies')::int, r.spies);
    r.blank := coalesce((p_opts->>'blank')::boolean, r.blank);
    r.speak_secs := coalesce((p_opts->>'secs')::int, r.speak_secs);
    r.bean_rate := coalesce((p_opts->>'rate')::int, r.bean_rate);
  exception when others then raise exception '设置不对'; end;
  if r.spies not between 0 and 4 then raise exception '卧底最多 4 个'; end if;
  if r.speak_secs not in (30, 45, 60) then raise exception '描述时间只能选 30、45、60 秒'; end if;
  if r.bean_rate not between 1 and 10000 then raise exception '每局欢乐豆需要在 1 到 10000 之间'; end if;
  bad := r.spies + r.blank::int;
  if bad * 2 >= 10 then raise exception '卧底太多了，平民要比卧底和白板加起来多'; end if;
  update spy_rooms set spies = r.spies, blank = r.blank, speak_secs = r.speak_secs, bean_rate = r.bean_rate where id = p_room;
  perform _spy_touch(p_room);
end $$;

create or replace function public.spy_start_game(p_room uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r spy_rooms; n int; k int; b int; poor text; used jsonb; w spy_words; civ text; spy text; f int;
begin
  select * into r from spy_rooms where id = p_room for update;
  if not found then raise exception '房间不存在'; end if;
  if r.host <> _hub_uid() then raise exception '只有房主可以开始'; end if;
  if r.status = 'playing' then raise exception '游戏已经开始'; end if;
  select count(*) into n from spy_players where room_id = p_room;
  if n < 3 then raise exception '至少要 3 个人才能开始（现在 % 人）', n; end if;
  k := case when r.spies > 0 then r.spies else _spy_auto(n) end;
  b := r.blank::int;
  if b = 1 and n < 5 then raise exception '有白板的局至少要 5 个人'; end if;
  if (k + b) * 2 >= n then raise exception '平民要比卧底和白板加起来多，现在这样至少要 % 个人', (k + b) * 2 + 1; end if;
  select string_agg(p.name, '、') into poor from spy_players p left join hub_wallets h using (user_id)
    where p.room_id = p_room and coalesce(h.beans, 0) < r.bean_rate;
  if poor is not null then raise exception '欢乐豆不够这局的赌注（% 豆）：%', r.bean_rate, poor; end if;

  -- 座位重新排成 0..n-1
  with o as (select user_id, (row_number() over (order by seat) - 1)::int as s from spy_players where room_id = p_room)
  update spy_players p set seat = o.s + 1000 from o where p.room_id = p_room and p.user_id = o.user_id;
  update spy_players set seat = seat - 1000, alive = true where room_id = p_room;
  delete from spy_roles where room_id = p_room;
  delete from spy_actions where room_id = p_room;
  delete from spy_messages where room_id = p_room;

  -- 抽一对这个房间没用过的词；全用过了就重新来
  select coalesce(data->'used', '[]') into used from spy_secret where room_id = p_room;
  used := coalesce(used, '[]');
  select * into w from spy_words where not used @> to_jsonb(id) order by random() limit 1;
  if not found then
    select * into w from spy_words where to_jsonb(id) is distinct from used->-1 order by random() limit 1;
    used := '[]';
  end if;
  if random() < .5 then civ := w.a; spy := w.b; else civ := w.b; spy := w.a; end if;
  insert into spy_secret(room_id, data) values (p_room, jsonb_build_object('civ', civ, 'spy', spy, 'used', used || to_jsonb(w.id)))
    on conflict (room_id) do update set data = excluded.data;

  insert into spy_roles(room_id, user_id, role, word)
  select p_room, x.user_id, case when i <= k then 'spy' when i <= k + b then 'blank' else 'civ' end,
    case when i <= k then spy when i <= k + b then null else civ end
  from (select user_id, row_number() over (order by random()) as i from spy_players where room_id = p_room) x;
  -- 谁先说是随机的，但不会让白板第一个说（什么都没听到，没法编）
  select p.seat into f from spy_players p join spy_roles x using (room_id, user_id)
    where p.room_id = p_room and x.role <> 'blank' order by random() limit 1;
  update spy_rooms set status = 'playing', day = 0, first_seat = f, speaker = null, queue = '{}', pk = null, log = '[]', result = null,
    message = null, round = round + 1, cfg = jsonb_build_object('n', n, 'spy', k, 'blank', b) where id = p_room;
  perform _spy_set_phase(p_room, 'deal', 10);
end $$;

-- ---------- 操作：say 描述并说完了 / vote 投票 / abstain 弃票 ----------
create or replace function public.spy_act(p_room uuid, p_kind text, p_target int default null, p_text text default null, p_voice boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r spy_rooms; me spy_players; t text := btrim(regexp_replace(coalesce(p_text, ''), '\s+', ' ', 'g')); w text;
begin
  select * into r from spy_rooms where id = p_room for update;
  if not found or r.status <> 'playing' then raise exception '现在不能操作'; end if;
  select * into me from spy_players where room_id = p_room and user_id = uid;
  if not found then raise exception '你不在这局里'; end if;
  if not me.alive then raise exception '你已经出局了'; end if;

  if p_kind = 'say' then
    if r.phase <> 'speak' or r.speaker is distinct from me.seat then raise exception '还没轮到你描述'; end if;
    if r.phase_ends <= now() then raise exception '时间到了'; end if;
    if t = '' and not coalesce(p_voice, false) then raise exception '先写一句，或者开麦说'; end if;
    if char_length(t) > 40 then raise exception '描述最多 40 个字'; end if;
    if t <> '' then
      select word into w from spy_roles where room_id = p_room and user_id = uid;
      if w is not null and position(_spy_plain(w) in _spy_plain(t)) > 0 then raise exception '不能直接说出你的词'; end if;
      if _spy_plain(t) = '' then raise exception '写点能看懂的'; end if;
      if exists (select 1 from jsonb_array_elements(r.log) e where e->>'kind' = 'say' and _spy_plain(e->>'text') = _spy_plain(t)) then
        raise exception '这句已经有人说过了，换一句';
      end if;
    end if;
    perform _spy_log(p_room, jsonb_build_object('kind', 'say', 'day', r.day, 'pk', r.pk is not null, 'seat', me.seat,
      'text', nullif(t, ''), 'voice', coalesce(p_voice, false)));
    perform _spy_turn(p_room);

  elsif p_kind in ('vote', 'abstain') then
    if r.phase <> 'vote' then raise exception '现在不是投票时间'; end if;
    if r.phase_ends <= now() then raise exception '投票已经结束了'; end if;
    if p_kind = 'abstain' then p_target := null;
    else
      if p_target is null or not exists (select 1 from spy_players where room_id = p_room and seat = p_target and alive) then raise exception '只能投还在场的玩家'; end if;
      if p_target = me.seat then raise exception '不能投自己'; end if;
      if r.pk is not null and not p_target = any (r.pk) then raise exception '加赛只能投平票的人'; end if;
    end if;
    insert into spy_actions(room_id, day, pk, user_id, target) values (p_room, r.day, r.pk is not null, uid, p_target)
      on conflict (room_id, day, pk, user_id) do update set target = excluded.target, at = now();
    perform _spy_touch(p_room);
    -- 都投完了就提前公布
    if not exists (select 1 from spy_players p where p.room_id = p_room and p.alive and not exists (
        select 1 from spy_actions x where x.room_id = p_room and x.day = r.day and x.pk = (r.pk is not null) and x.user_id = p.user_id)) then
      perform _spy_next(p_room);
    end if;
  else
    raise exception '操作不对';
  end if;
end $$;

-- ---------- 聊天 ----------
create or replace function public.spy_send_message(p_room uuid, p_text text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r spy_rooms; me spy_players; t text := btrim(coalesce(p_text, '')); ch text; nm text; m spy_messages;
begin
  if t = '' then raise exception '说点什么吧'; end if;
  if char_length(t) > 100 then raise exception '一条消息最多 100 个字'; end if;
  select * into r from spy_rooms where id = p_room;
  if not found then raise exception '房间不存在'; end if;
  select * into me from spy_players where room_id = p_room and user_id = uid;
  if found then nm := me.name;
  else
    select name into nm from spy_spectators where room_id = p_room and user_id = uid;
    if nm is null then raise exception '你不在这个房间'; end if;
  end if;
  if r.status <> 'playing' then ch := 'all';
  elsif me.user_id is null or not me.alive then ch := 'dead';
  elsif r.phase in ('vote', 'reveal') then ch := 'all';
  else raise exception '描述的时候不能聊天，投票时再讨论'; end if;
  if not _hub_is_admin() and (select count(*) from spy_messages where user_id = uid and created_at > now() - interval '10 seconds') >= 5 then
    raise exception '发太快了，歇一会儿';
  end if;
  insert into spy_messages(room_id, user_id, name, channel, day, text, bub) values (p_room, uid, nm, ch, r.day, t, _hub_look(uid)->>'c') returning * into m;
  delete from spy_messages where room_id = p_room and id < (select id from spy_messages where room_id = p_room order by id desc offset 300 limit 1);
  return to_jsonb(m);
end $$;

-- ---------- 观战 ----------
create or replace function public.spy_spectate(p_room uuid, p_name text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := _hub_uid();
begin
  if not exists (select 1 from spy_rooms where id = p_room) then raise exception '房间不存在'; end if;
  if exists (select 1 from spy_players where room_id = p_room and user_id = uid) then return 'player'; end if;
  delete from spy_spectators where user_id = uid and room_id <> p_room;
  delete from spy_spectators where last_seen < now() - interval '10 minutes';
  insert into spy_spectators(room_id, user_id, name) values (p_room, uid, _hub_name_for(uid, p_name))
    on conflict (room_id, user_id) do update set name = excluded.name, last_seen = now();
  return 'watch';
end $$;

-- ---------- 状态 ----------
-- 对局中只给自己的词（不说是平民还是卧底）；出局的人公布身份但不公布词；管理员观战能看到全部；结束后所有人都能看
create or replace function public.spy_get_state(p_room uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := _hub_uid(); r spy_rooms; me spy_players; my spy_roles; act spy_actions; see_all boolean;
begin
  select * into r from spy_rooms where id = p_room;
  if not found then return null; end if;
  select * into me from spy_players where room_id = p_room and user_id = uid;
  select * into my from spy_roles where room_id = p_room and user_id = me.user_id;
  select * into act from spy_actions where room_id = p_room and day = r.day and pk = (r.pk is not null) and user_id = me.user_id;
  see_all := r.status = 'finished' or (r.status = 'playing' and me.user_id is null and _hub_is_admin());
  return jsonb_build_object(
    'room', to_jsonb(r),
    'now', now(),
    'players', coalesce((select jsonb_agg(jsonb_build_object(
        'user_id', p.user_id, 'seat', p.seat, 'name', p.name, 'alive', p.alive, 'beans', coalesce(w.beans, 10000),
        'title', _hub_title(p.user_id), 'look', _hub_look(p.user_id), 'is_admin', exists (select 1 from hub_admins a where a.user_id = p.user_id),
        'role', case when see_all or not p.alive then x.role end,
        'word', case when see_all then x.word end,
        'acted', case when r.phase = 'vote' then exists (select 1 from spy_actions a where a.room_id = p_room
                   and a.day = r.day and a.pk = (r.pk is not null) and a.user_id = p.user_id) end)
      order by p.seat) from spy_players p left join hub_wallets w using (user_id)
        left join spy_roles x on x.room_id = p.room_id and x.user_id = p.user_id where p.room_id = p_room), '[]'::jsonb),
    'spectators', coalesce((select jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.name) order by x.name)
      from spy_spectators x where x.room_id = p_room and x.last_seen > now() - interval '60 seconds'), '[]'::jsonb),
    'me', case when me.user_id is not null then jsonb_build_object('seat', me.seat, 'alive', me.alive,
      'word', my.word, 'blank', coalesce(my.role = 'blank', false)) end,
    'mine', case when act.user_id is not null and r.phase = 'vote' then jsonb_build_object('target', act.target) end,
    'see_all', see_all and r.status = 'playing');
end $$;

-- ---------- 管理员 ----------
create or replace function public.spy_admin_room_action(p_room uuid, p_action text, p_user uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r spy_rooms;
begin
  if not _hub_is_admin() then return jsonb_build_object('error', '你不是管理员'); end if;
  select * into r from spy_rooms where id = p_room for update;
  if p_action = 'dissolve' then
    delete from spy_rooms where id = p_room;
  elsif p_action = 'reset' then
    perform _spy_abort(p_room, '管理员重置了这一局');
  elsif p_action = 'kick' then
    delete from spy_players where room_id = p_room and user_id = p_user;
    if not exists (select 1 from spy_players where room_id = p_room) then
      delete from spy_rooms where id = p_room;
    else
      if r.host = p_user then
        update spy_rooms set host = (select user_id from spy_players where room_id = p_room order by seat limit 1) where id = p_room;
      end if;
      perform _spy_touch(p_room);
      -- 对局中少了一个人，可能直接分出胜负
      if r.status = 'playing' and _spy_winner(p_room) is not null then perform _spy_finish(p_room, _spy_winner(p_room)); end if;
    end if;
  else
    return jsonb_build_object('error', '未知操作');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- 前端可调用的函数；内部函数不允许前端直接调用
grant execute on all functions in schema public to anon, authenticated;
revoke execute on function public._hub_stat(uuid, jsonb, text[]), public._ddz_next(uuid, int, int), public._ddz_deal(uuid), public._ddz_abort(uuid, text), public._ddz_leave(uuid, uuid),
  public._ddz_leave_all(uuid), public._ddz_finish(uuid, int, text), public._ddz_touch(uuid), public._ddz_in_game(uuid), public._ddz_give(uuid, uuid, uuid, int), public._hub_my_ban(), public._ddz_quit_settle(uuid, uuid), public._ddz_quit_units(public.ddz_rooms), public._ddz_rate(public.ddz_rooms), public._ddz_rate_for(public.ddz_rooms, int, int, int),
  public._hub_hash(text), public.hub_set_access_key(text), public.hub_add_admin(uuid), public._hub_wallet(uuid, text), public._hub_req_ip(),
  public._lls_touch(uuid), public._lls_log(uuid, jsonb), public._lls_set_phase(uuid, text, int), public._lls_night(uuid),
  public._lls_day(uuid), public._lls_finish(uuid, text), public._lls_after_deaths(uuid, text),
  public._lls_hunter_or(uuid, int[], int, text), public._lls_dawn(uuid), public._lls_next(uuid), public._lls_maybe_early(uuid),
  public._lls_leave_all(uuid), public._lls_role(uuid, uuid), public._lls_seat_user(uuid, int), public._lls_alive_role(uuid, text),
  public._lls_winner(uuid), public._lls_sides(uuid), public._lls_wolf_target(uuid, int), public._lls_busy(uuid)
  from public, anon, authenticated;
revoke execute on function public._ddz_do_bid(uuid, uuid, int), public._ddz_do_play(uuid, uuid, int[], jsonb), public._ddz_do_pass(uuid, uuid),
  public._ddz_do_skill(uuid, uuid, int, int), public._ddz_do_gift(uuid, uuid, int, int),
  public._ddz_bot_pick(public.ddz_rooms, public.ddz_players), public._ddz_bot_bid(public.ddz_rooms, public.ddz_players)
  from public, anon, authenticated;

revoke execute on function public._hub_owns(uuid, text, text), public._hub_toss(uuid), public._hub_playing(uuid), public._hub_bump(uuid), public._hub_delete_account(uuid), public._ddz_min_beans(uuid), public._hub_net_in(uuid, interval), public._hub_needs_review(uuid), public._ddz_turn_left(public.ddz_rooms), public._hub_claim_base(uuid), public._hub_daily(int, date), public._hub_weekend(date) from public, anon, authenticated;
-- 谁是卧底的内部函数
revoke execute on function public._spy_touch(uuid), public._spy_log(uuid, jsonb), public._spy_set_phase(uuid, text, int), public._spy_winner(uuid),
  public._spy_finish(uuid, text), public._spy_abort(uuid, text), public._spy_turn(uuid), public._spy_round(uuid), public._spy_tally(uuid),
  public._spy_next(uuid), public._spy_busy(uuid), public._spy_leave_all(uuid), public._spy_enter(uuid)
  from public, anon, authenticated;

-- 最后设置访问密钥和管理员（换成你自己的）：
-- select public.hub_set_access_key('访问密钥');
-- select public.hub_add_admin('你的 UID');
