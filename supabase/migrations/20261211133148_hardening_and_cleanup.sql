-- Hardening and housekeeping for the invitation and member systems.

create index if not exists invite_attempt_limits_window_started_at_idx
  on public.invite_attempt_limits(window_started_at);

create index if not exists invite_tokens_expires_at_idx
  on public.invite_tokens(expires_at);

create index if not exists gang_applications_created_at_idx
  on public.gang_applications(created_at desc);

create or replace function public.consume_invite_attempt(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_attempts integer;
begin
  insert into public.invite_attempt_limits(ip_hash, window_started_at, attempts)
  values (p_ip_hash, pg_catalog.now(), 1)
  on conflict (ip_hash) do update
    set attempts = case
      when public.invite_attempt_limits.window_started_at < pg_catalog.now() - interval '15 minutes' then 1
      else public.invite_attempt_limits.attempts + 1
    end,
    window_started_at = case
      when public.invite_attempt_limits.window_started_at < pg_catalog.now() - interval '15 minutes' then pg_catalog.now()
      else public.invite_attempt_limits.window_started_at
    end
  returning attempts into current_attempts;

  delete from public.invite_attempt_limits
   where window_started_at < pg_catalog.now() - interval '1 day';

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
set search_path = pg_catalog, public
as $$
begin
  update public.invite_tokens
     set used_at = pg_catalog.now()
   where token_hash = p_token_hash
     and used_at is null
     and expires_at > pg_catalog.now();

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

drop policy if exists "Members can read their own active access" on public.member_access;
create policy "Members can read their own active access"
  on public.member_access for select to authenticated
  using ((select auth.uid()) = user_id and active = true);

drop policy if exists "Active members can read member announcements" on public.member_announcements;
create policy "Active members can read member announcements"
  on public.member_announcements for select to authenticated
  using (
    exists (
      select 1 from public.member_access
      where member_access.user_id = (select auth.uid())
        and member_access.active = true
    )
  );
