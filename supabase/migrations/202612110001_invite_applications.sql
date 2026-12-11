-- Private invitation-gated applications.
create table if not exists public.invite_attempt_limits (
  ip_hash text primary key,
  window_started_at timestamptz not null default now(),
  attempts integer not null default 0
);

create table if not exists public.invite_tokens (
  token_hash text primary key,
  expires_at timestamptz not null,
  used_at timestamptz
);

create table if not exists public.gang_applications (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  alias text,
  email text not null,
  reason text not null,
  favorite text,
  created_at timestamptz not null default now()
);

alter table public.invite_attempt_limits enable row level security;
alter table public.invite_tokens enable row level security;
alter table public.gang_applications enable row level security;

-- No anon/authenticated policies: browser clients cannot read or write these tables.
revoke all on public.invite_attempt_limits, public.invite_tokens, public.gang_applications from anon, authenticated;
grant all on public.invite_attempt_limits, public.invite_tokens, public.gang_applications to service_role;

create or replace function public.consume_invite_attempt(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_attempts integer;
begin
  insert into public.invite_attempt_limits(ip_hash, window_started_at, attempts)
  values (p_ip_hash, now(), 1)
  on conflict (ip_hash) do update
    set attempts = case
      when public.invite_attempt_limits.window_started_at < now() - interval '15 minutes' then 1
      else public.invite_attempt_limits.attempts + 1
    end,
    window_started_at = case
      when public.invite_attempt_limits.window_started_at < now() - interval '15 minutes' then now()
      else public.invite_attempt_limits.window_started_at
    end
  returning attempts into current_attempts;
  return current_attempts <= 8;
end;
$$;

create or replace function public.submit_invited_application(
  p_token_hash text,
  p_full_name text,
  p_alias text,
  p_email text,
  p_reason text,
  p_favorite text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.invite_tokens
     set used_at = now()
   where token_hash = p_token_hash
     and used_at is null
     and expires_at > now();

  if not found then
    return false;
  end if;

  insert into public.gang_applications(full_name, alias, email, reason, favorite)
  values (p_full_name, nullif(p_alias, ''), p_email, p_reason, nullif(p_favorite, ''));

  return true;
end;
$$;

revoke all on function public.consume_invite_attempt(text) from public, anon, authenticated;
revoke all on function public.submit_invited_application(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.consume_invite_attempt(text) to service_role;
grant execute on function public.submit_invited_application(text, text, text, text, text, text) to service_role;
