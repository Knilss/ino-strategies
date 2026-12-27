-- INO strategies: seguridad y mensajería
-- Ejecutar en Supabase SQL Editor después de verificar el proyecto.
-- No modifica ni elimina las columnas actuales de public.profiles.

create table if not exists public.user_roles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'collaborator')),
  assigned_at timestamptz not null default now(),
  assigned_by uuid references auth.users(id) on delete set null
);

alter table public.user_roles enable row level security;

create or replace function public.ino_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = (select auth.uid()) and role = 'admin'
  );
$$;

revoke all on function public.ino_is_admin() from public;
grant execute on function public.ino_is_admin() to authenticated;

drop policy if exists "Users can view own role" on public.user_roles;
create policy "Users can view own role"
on public.user_roles for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Admins can view all roles" on public.user_roles;
create policy "Admins can view all roles"
on public.user_roles for select to authenticated
using ((select public.ino_is_admin()));

drop policy if exists "Admins can insert roles" on public.user_roles;
create policy "Admins can insert roles"
on public.user_roles for insert to authenticated
with check ((select public.ino_is_admin()));

drop policy if exists "Admins can update roles" on public.user_roles;
create policy "Admins can update roles"
on public.user_roles for update to authenticated
using ((select public.ino_is_admin()))
with check ((select public.ino_is_admin()));

drop policy if exists "Admins can delete roles" on public.user_roles;
create policy "Admins can delete roles"
on public.user_roles for delete to authenticated
using ((select public.ino_is_admin()));

create table if not exists public.collaborator_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'suspended')),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.collaborator_access enable row level security;

drop policy if exists "Users can view own collaborator status" on public.collaborator_access;
create policy "Users can view own collaborator status"
on public.collaborator_access for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Admins can view all collaborator access" on public.collaborator_access;
create policy "Admins can view all collaborator access"
on public.collaborator_access for select to authenticated
using ((select public.ino_is_admin()));

drop policy if exists "Admins can insert collaborator access" on public.collaborator_access;
create policy "Admins can insert collaborator access"
on public.collaborator_access for insert to authenticated
with check ((select public.ino_is_admin()));

drop policy if exists "Admins can update collaborator access" on public.collaborator_access;
create policy "Admins can update collaborator access"
on public.collaborator_access for update to authenticated
using ((select public.ino_is_admin()))
with check ((select public.ino_is_admin()));

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  subject text not null default 'Conversación con INO Admin',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.conversations enable row level security;

drop policy if exists "Users can view own conversation" on public.conversations;
create policy "Users can view own conversation"
on public.conversations for select to authenticated
using (user_id = (select auth.uid()));

drop policy if exists "Users can create own conversation" on public.conversations;
create policy "Users can create own conversation"
on public.conversations for insert to authenticated
with check (user_id = (select auth.uid()));

drop policy if exists "Admins can view all conversations" on public.conversations;
create policy "Admins can view all conversations"
on public.conversations for select to authenticated
using ((select public.ino_is_admin()));

drop policy if exists "Admins can update conversations" on public.conversations;
create policy "Admins can update conversations"
on public.conversations for update to authenticated
using ((select public.ino_is_admin()))
with check ((select public.ino_is_admin()));

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(trim(body)) between 1 and 5000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists messages_conversation_created_idx
on public.messages (conversation_id, created_at);

alter table public.messages enable row level security;

drop policy if exists "Participants can view conversation messages" on public.messages;
create policy "Participants can view conversation messages"
on public.messages for select to authenticated
using (
  exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and (c.user_id = (select auth.uid()) or (select public.ino_is_admin()))
  )
);

drop policy if exists "Participants can send conversation messages" on public.messages;
create policy "Participants can send conversation messages"
on public.messages for insert to authenticated
with check (
  sender_id = (select auth.uid())
  and exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and (c.user_id = (select auth.uid()) or (select public.ino_is_admin()))
  )
);

drop policy if exists "Participants can mark messages read" on public.messages;
create policy "Recipients can mark messages read"
on public.messages for update to authenticated
using (
  sender_id <> (select auth.uid())
  and exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and (c.user_id = (select auth.uid()) or (select public.ino_is_admin()))
  )
)
with check (
  sender_id <> (select auth.uid())
  and exists (
    select 1 from public.conversations c
    where c.id = conversation_id
      and (c.user_id = (select auth.uid()) or (select public.ino_is_admin()))
  )
);

-- Limita las actualizaciones de mensajes exclusivamente al marcador de lectura.
revoke update on public.messages from authenticated;
grant update (read_at) on public.messages to authenticated;

-- El usuario autenticado puede solicitar una conversación propia.
-- No se concede acceso a conversaciones de otros usuarios.
create or replace function public.ino_get_or_create_my_conversation()
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  conversation_uuid uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  insert into public.conversations (user_id)
  values (auth.uid())
  on conflict (user_id) do nothing;

  select id into conversation_uuid
  from public.conversations
  where user_id = auth.uid();

  return conversation_uuid;
end;
$$;

revoke all on function public.ino_get_or_create_my_conversation() from public;
grant execute on function public.ino_get_or_create_my_conversation() to authenticated;

-- IMPORTANTE: tras crear tu propia cuenta, asigna el rol admin desde SQL Editor.
-- Sustituye el UUID por el id real del usuario en Authentication > Users:
-- insert into public.user_roles (user_id, role)
-- values ('UUID-DEL-USUARIO-ADMIN', 'admin')
-- on conflict (user_id) do update set role = 'admin';
--
-- No expongas nunca la service_role key en el navegador.


-- Cada nuevo registro solicita acceso como colaborador, pero queda pendiente.
create or replace function public.ino_create_pending_access()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.collaborator_access (user_id, status)
  values (new.id, 'pending')
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists ino_auth_user_pending_access on auth.users;
create trigger ino_auth_user_pending_access
after insert on auth.users
for each row execute function public.ino_create_pending_access();

-- Compatibilidad para cuentas existentes que aún no tengan solicitud.
create or replace function public.ino_ensure_my_access()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare current_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  insert into public.collaborator_access (user_id, status)
  values (auth.uid(), 'pending')
  on conflict (user_id) do nothing;

  select status into current_status
  from public.collaborator_access
  where user_id = auth.uid();

  return current_status;
end;
$$;

revoke all on function public.ino_ensure_my_access() from public;
grant execute on function public.ino_ensure_my_access() to authenticated;

-- El administrador puede consultar los perfiles para revisar solicitudes.
drop policy if exists "Admins can view all profiles" on public.profiles;
create policy "Admins can view all profiles"
on public.profiles for select to authenticated
using ((select public.ino_is_admin()));


-- Ordena las conversaciones por la actividad del último mensaje.
create or replace function public.ino_touch_conversation_on_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations
  set updated_at = new.created_at
  where id = new.conversation_id;
  return new;
end;
$$;

drop trigger if exists ino_message_updates_conversation on public.messages;
create trigger ino_message_updates_conversation
after insert on public.messages
for each row execute function public.ino_touch_conversation_on_message();


-- Permisos SQL base para el cliente autenticado; RLS sigue decidiendo cada fila.
grant select, insert, update, delete on public.user_roles to authenticated;
grant select, insert, update on public.collaborator_access to authenticated;
grant select, insert, update on public.conversations to authenticated;
grant select, insert on public.messages to authenticated;
grant update (read_at) on public.messages to authenticated;
