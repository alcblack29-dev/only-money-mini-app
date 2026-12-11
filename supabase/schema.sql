-- ONLY MONEY schema. Run in Supabase SQL editor.
create table app_settings(key text primary key, value numeric not null);
insert into app_settings values('checkin_reward',1),('referral_reward',2),('min_withdraw',50);

create table profiles(
  id uuid primary key references auth.users on delete cascade,
  tg_id bigint unique not null, username text, first_name text, photo_url text,
  balance numeric(12,2) not null default 0 check (balance>=0),
  total_earned numeric(12,2) not null default 0,
  referral_code text unique not null default substr(md5(gen_random_uuid()::text),1,8),
  referred_by uuid references profiles(id), referral_count int not null default 0,
  last_checkin date, is_admin boolean not null default false, banned boolean not null default false,
  created_at timestamptz default now());

create table tasks(
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('checkin','referral','website','ads','channel','group')),
  title text not null, reward numeric(10,2) not null default 0, url text, chat_id text,
  min_seconds int not null default 0, daily_limit int not null default 1,
  repeat text not null default 'once' check (repeat in ('once','daily')),
  active boolean not null default true, sort int not null default 0);

create table task_starts(user_id uuid, task_id uuid, started_at timestamptz default now(), primary key(user_id,task_id));
create table task_claims(id bigserial primary key, user_id uuid not null, task_id uuid not null references tasks, claim_day date not null, created_at timestamptz default now());
create index on task_claims(user_id,task_id);

create table quizzes(id uuid primary key default gen_random_uuid(), question text not null, options jsonb not null, correct int not null, reward numeric(10,2) not null default 1, active boolean default true);
create table quiz_answers(user_id uuid, quiz_id uuid references quizzes, choice int, correct boolean, primary key(user_id,quiz_id));

create table transactions(id bigserial primary key, user_id uuid not null references profiles, amount numeric(12,2) not null, type text not null, note text, created_at timestamptz default now());
create table withdrawals(id uuid primary key default gen_random_uuid(), user_id uuid not null references profiles, method text not null check (method in ('bKash','Nagad')), account text not null, amount numeric(12,2) not null, status text not null default 'pending' check (status in ('pending','approved','rejected')), note text, created_at timestamptz default now());

create function _today() returns date language sql stable as $$ select (now() at time zone 'Asia/Dhaka')::date $$;
create function is_admin() returns boolean language sql security definer stable set search_path=public as $$ select coalesce((select p.is_admin from profiles p where p.id=auth.uid()),false) $$;

create function _reward(u uuid,a numeric,t text,n text) returns void language plpgsql security definer set search_path=public as $$
begin
  update profiles set balance=balance+a, total_earned=total_earned+a where id=u;
  insert into transactions(user_id,amount,type,note) values(u,a,t,n);
end $$;
revoke all on function _reward(uuid,numeric,text,text) from public,anon,authenticated;

create function _me() returns profiles language plpgsql security definer set search_path=public as $$
declare p profiles; begin
  select * into p from profiles where id=auth.uid() for update;
  if not found or p.banned then raise exception 'Account unavailable'; end if; return p; end $$;
revoke all on function _me() from public,anon,authenticated;

create function daily_checkin() returns numeric language plpgsql security definer set search_path=public as $$
declare p profiles; r numeric; begin
  p:=_me();
  if p.last_checkin=_today() then raise exception 'Already checked in today'; end if;
  select value into r from app_settings where key='checkin_reward';
  update profiles set last_checkin=_today() where id=p.id;
  perform _reward(p.id,r,'checkin','Daily check-in'); return r; end $$;

create function start_task(p_task uuid) returns void language plpgsql security definer set search_path=public as $$
declare p profiles; begin p:=_me();
  insert into task_starts values(p.id,p_task,now()) on conflict (user_id,task_id) do update set started_at=now(); end $$;

create function claim_task(p_task uuid) returns numeric language plpgsql security definer set search_path=public as $$
declare p profiles; t tasks; s timestamptz; c int; begin
  p:=_me();
  select * into t from tasks where id=p_task and active;
  if not found or t.kind not in ('website','ads') then raise exception 'Task unavailable'; end if;
  select started_at into s from task_starts where user_id=p.id and task_id=t.id;
  if s is null or now()-s < make_interval(secs=>t.min_seconds) then raise exception 'Finish the task first'; end if;
  if now()-s > interval '1 hour' then raise exception 'Expired, start again'; end if;
  select count(*) into c from task_claims where user_id=p.id and task_id=t.id and (t.repeat='once' or claim_day=_today());
  if c>=t.daily_limit then raise exception 'Limit reached'; end if;
  delete from task_starts where user_id=p.id and task_id=t.id;
  insert into task_claims(user_id,task_id,claim_day) values(p.id,t.id,_today());
  perform _reward(p.id,t.reward,'task',t.title); return t.reward; end $$;

-- service role only (called by verify-join after Telegram confirms membership)
create function grant_task(u uuid,p_task uuid) returns numeric language plpgsql security definer set search_path=public as $$
declare t tasks; begin
  perform 1 from profiles where id=u and not banned for update; if not found then raise exception 'Account unavailable'; end if;
  select * into t from tasks where id=p_task and active and kind in ('channel','group');
  if not found then raise exception 'Task unavailable'; end if;
  if exists(select 1 from task_claims where user_id=u and task_id=t.id) then raise exception 'Already claimed'; end if;
  insert into task_claims(user_id,task_id,claim_day) values(u,t.id,_today());
  perform _reward(u,t.reward,'task',t.title); return t.reward; end $$;
revoke all on function grant_task(uuid,uuid) from public,anon,authenticated;
grant execute on function grant_task(uuid,uuid) to service_role;

-- service role only (called by telegram-auth on first sign-in)
create function apply_referral(u uuid,code text) returns void language plpgsql security definer set search_path=public as $$
declare r profiles; amt numeric; begin
  select * into r from profiles where referral_code=code and id<>u and not banned;
  if not found then return; end if;
  update profiles set referred_by=r.id where id=u and referred_by is null;
  if not found then return; end if;
  select value into amt from app_settings where key='referral_reward';
  update profiles set referral_count=referral_count+1 where id=r.id;
  perform _reward(r.id,amt,'referral','Referral bonus'); end $$;
revoke all on function apply_referral(uuid,text) from public,anon,authenticated;
grant execute on function apply_referral(uuid,text) to service_role;

create function get_quizzes() returns table(id uuid,question text,options jsonb,reward numeric,answered boolean) language sql security definer stable set search_path=public as $$
  select q.id,q.question,q.options,q.reward,exists(select 1 from quiz_answers a where a.quiz_id=q.id and a.user_id=auth.uid()) from quizzes q where q.active $$;

create function submit_quiz(p_quiz uuid,p_choice int) returns boolean language plpgsql security definer set search_path=public as $$
declare p profiles; q quizzes; ok boolean; begin
  p:=_me(); select * into q from quizzes where id=p_quiz and active;
  if not found then raise exception 'Quiz unavailable'; end if;
  ok:=(q.correct=p_choice);
  begin insert into quiz_answers values(p.id,q.id,p_choice,ok);
  exception when unique_violation then raise exception 'Already answered'; end;
  if ok then perform _reward(p.id,q.reward,'quiz','Quiz reward'); end if; return ok; end $$;

create function request_withdraw(p_method text,p_account text,p_amount numeric) returns void language plpgsql security definer set search_path=public as $$
declare p profiles; m numeric; begin
  p:=_me(); select value into m from app_settings where key='min_withdraw';
  if p_method not in ('bKash','Nagad') then raise exception 'Invalid method'; end if;
  if p_account !~ '^01[3-9][0-9]{8}$' then raise exception 'Invalid account number'; end if;
  if p_amount is null or p_amount<=0 then raise exception 'Enter a valid withdrawal amount'; end if;
  if p_amount<m then raise exception 'Minimum withdrawal is %',m; end if;
  if p_amount>p.balance then raise exception 'Insufficient balance'; end if;
  update profiles set balance=balance-p_amount where id=p.id;
  insert into withdrawals(user_id,method,account,amount) values(p.id,p_method,p_account,p_amount);
  insert into transactions(user_id,amount,type,note) values(p.id,-p_amount,'withdraw',p_method); end $$;

create function admin_set_withdrawal(p_id uuid,p_status text,p_note text default null) returns void language plpgsql security definer set search_path=public as $$
declare w withdrawals; begin
  if not is_admin() then raise exception 'Forbidden'; end if;
  if p_status not in ('approved','rejected') then raise exception 'Invalid status'; end if;
  select * into w from withdrawals where id=p_id and status='pending' for update;
  if not found then raise exception 'Not pending'; end if;
  update withdrawals set status=p_status,note=p_note where id=p_id;
  if p_status='rejected' then
    update profiles set balance=balance+w.amount where id=w.user_id;
    insert into transactions(user_id,amount,type,note) values(w.user_id,w.amount,'refund','Withdrawal rejected'); end if; end $$;

create function admin_ban(u uuid,b boolean) returns void language plpgsql security definer set search_path=public as $$
begin if not is_admin() then raise exception 'Forbidden'; end if; update profiles set banned=b where id=u; end $$;

revoke all on function daily_checkin(),start_task(uuid),claim_task(uuid),get_quizzes(),submit_quiz(uuid,int),request_withdraw(text,text,numeric),admin_set_withdrawal(uuid,text,text),admin_ban(uuid,boolean),is_admin() from public,anon;
grant execute on function daily_checkin(),start_task(uuid),claim_task(uuid),get_quizzes(),submit_quiz(uuid,int),request_withdraw(text,text,numeric),admin_set_withdrawal(uuid,text,text),admin_ban(uuid,boolean),is_admin() to authenticated;

-- RLS: users can only READ their own rows. All writes go through the functions above.
alter table app_settings enable row level security; alter table profiles enable row level security;
alter table tasks enable row level security; alter table task_starts enable row level security;
alter table task_claims enable row level security; alter table quizzes enable row level security;
alter table quiz_answers enable row level security; alter table transactions enable row level security;
alter table withdrawals enable row level security;
create policy s_read on app_settings for select to authenticated using(true);
create policy s_admin on app_settings for update to authenticated using(is_admin());
create policy p_read on profiles for select to authenticated using(id=auth.uid() or is_admin());
create policy t_read on tasks for select to authenticated using(active or is_admin());
create policy t_admin on tasks for all to authenticated using(is_admin()) with check(is_admin());
create policy c_read on task_claims for select to authenticated using(user_id=auth.uid());
create policy q_admin on quizzes for all to authenticated using(is_admin()) with check(is_admin());
create policy qa_read on quiz_answers for select to authenticated using(user_id=auth.uid());
create policy x_read on transactions for select to authenticated using(user_id=auth.uid() or is_admin());
create policy w_read on withdrawals for select to authenticated using(user_id=auth.uid() or is_admin());


insert into tasks(kind,title,reward,url,chat_id,min_seconds,daily_limit,repeat,sort) values
('checkin','Daily Check-in',0,null,null,0,1,'daily',1),
('referral','Invite Friends',0,null,null,0,1,'once',2),
('website','Visit Website',1,'https://example.com',null,15,1,'daily',3),
('ads','Watch Ad',0.5,'https://example.com/ad',null,20,5,'daily',4),
('channel','Join Telegram Channel',2,'https://t.me/YOUR_CHANNEL','@YOUR_CHANNEL',0,1,'once',5),
('group','Join Telegram Group',2,'https://t.me/YOUR_GROUP','@YOUR_GROUP',0,1,'once',6);
insert into quizzes(question,options,correct,reward) values('Sample: 2 + 2 = ?','["3","4","5"]',1,1);
