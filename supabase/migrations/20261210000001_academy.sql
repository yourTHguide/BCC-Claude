-- Host Academy (owner, 4 Dec 2026): training and on-the-night help inside
-- the host login. Built to grow into BEST Nightlife Thailand-wide hospitality
-- training: every section belongs to a programme ("track"): 'bcc' for
-- Bangkok Club Crawl today; e.g. 'private' or 'bnt' later.
-- Server-only tables (RLS on, no policies). Lessons start as drafts; hosts
-- only ever see published ones.

create table if not exists public.academy_sections (
  id         uuid primary key default gen_random_uuid(),
  track      text not null default 'bcc',
  kind       text not null default 'lessons' check (kind in ('lessons', 'situations', 'icebreakers', 'venues')),
  title      text not null,
  emoji      text,
  blurb      text,
  sort       integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.academy_sections enable row level security;

create table if not exists public.academy_lessons (
  id          uuid primary key default gen_random_uuid(),
  section_id  uuid not null references public.academy_sections(id) on delete cascade,
  title       text not null,
  video_url   text,
  steps       text,               -- one per line, shown numbered
  notes       text,               -- free text (a "Don't" box for situations)
  tag         text,               -- icebreakers: "First bar · 5 min"
  required    boolean not null default false,
  published   boolean not null default false,
  sort        integer not null default 0,
  updated_at  timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index if not exists academy_lessons_section_idx on public.academy_lessons (section_id, sort);
alter table public.academy_lessons enable row level security;

create table if not exists public.academy_progress (
  user_id   uuid not null references public.admin_users(user_id) on delete cascade,
  lesson_id uuid not null references public.academy_lessons(id) on delete cascade,
  done_at   timestamptz not null default now(),
  primary key (user_id, lesson_id)
);
alter table public.academy_progress enable row level security;

-- Starting drafts from the mock-up (unpublished; the owner edits and publishes).
do $$
declare s_start uuid; s_app uuid; s_night uuid; s_sit uuid; s_ice uuid; s_ven uuid;
begin
  if exists (select 1 from public.academy_sections) then return; end if;
  insert into public.academy_sections (track, kind, title, emoji, blurb, sort) values ('bcc', 'lessons', 'Start here', '👋', 'Welcome, our hospitality standard, pay', 1) returning id into s_start;
  insert into public.academy_sections (track, kind, title, emoji, blurb, sort) values ('bcc', 'lessons', 'Using the app', '📱', 'Scan tickets, expenses, your report', 2) returning id into s_app;
  insert into public.academy_sections (track, kind, title, emoji, blurb, sort) values ('bcc', 'lessons', 'The night, step by step', '🌙', 'Before, meet-up, venues, wrap-up', 3) returning id into s_night;
  insert into public.academy_sections (track, kind, title, emoji, blurb, sort) values ('bcc', 'situations', 'Situations', '🆘', 'What to do when things go wrong', 4) returning id into s_sit;
  insert into public.academy_sections (track, kind, title, emoji, blurb, sort) values ('bcc', 'icebreakers', 'Icebreakers', '🎲', 'Games to get the group talking', 5) returning id into s_ice;
  insert into public.academy_sections (track, kind, title, emoji, blurb, sort) values ('bcc', 'venues', 'Venue notes', '📍', 'Door contacts, entry rules, best timing', 6) returning id into s_ven;

  insert into public.academy_lessons (section_id, title, steps, notes, required, sort) values
    (s_start, 'Welcome to the team', null, '[YOUR WELCOME — who we are, what a great night looks like]', true, 1),
    (s_start, 'Our hospitality standard', null, '[YOUR HOSPITALITY STANDARD — e.g. every guest greeted by name, nobody left alone, the host is the last to leave]', true, 2),
    (s_app, 'Scanning tickets and checking in', E'Open Scan Ticket from your host page\nPoint the camera at the guest''s QR\nNo QR? Find their name in the Guests list and tap Check in', null, true, 1),
    (s_app, 'Expenses and your report', E'Add each expense with a photo of every receipt\nWrite your report after the night — Overall vibe is the only must\nYour pay is ready once the owner reviews it', null, true, 2),
    (s_night, 'Before the night', E'Morning: check the brief — guests, route, van contact\nBy 7 PM: welcome message + meeting point in the WhatsApp group\nConfirm the first venue with the door contact\nArrive 9:00 PM, phone charged, scanner open', null, true, 1),
    (s_night, 'Meet-up and first bar', E'Greet every guest by name as they arrive\nCheck ID and dress code at the door\nWelcome shot and an icebreaker in the first 15 minutes', null, true, 2),
    (s_night, 'Moving between venues', E'Count heads before every move\nNobody walks alone — wait for stragglers\nTell the next venue you''re 10 minutes out', null, true, 3),
    (s_sit, 'A guest has had too much to drink', E'Stay calm, stay kind: take them aside — water, food, a seat\nFind their friend and agree who looks after them\nGet them home safely: book a Grab to their hotel and share the trip', 'Don''t leave them alone, let them drive, or let a venue throw them out without you there.', false, 1),
    (s_sit, 'Door refusal', null, '[WHAT TO DO]', false, 2),
    (s_sit, 'Lost guest', null, '[WHAT TO DO]', false, 3),
    (s_ice, 'Where are you from, really?', 'Everyone says their name, where they''re from, and one thing nobody would guess about their hometown.', null, false, 1),
    (s_ice, 'Two truths and a lie', 'Go round the table. The group votes on the lie; whoever fools the most picks the next toast.', null, false, 2),
    (s_ice, 'Van DJ', 'One guest per ride picks the song and explains why it''s their going-out song.', null, false, 3),
    (s_ice, 'Pair-up mission', 'Pair people who came alone. Each pair finds 3 things in common before the next venue.', null, false, 4);
  update public.academy_lessons set tag = 'First bar · 5 min' where title = 'Where are you from, really?';
  update public.academy_lessons set tag = 'Any group · 10 min' where title = 'Two truths and a lie';
  update public.academy_lessons set tag = 'In the van · 2 min' where title = 'Van DJ';
  update public.academy_lessons set tag = 'Quiet group · 10 min' where title = 'Pair-up mission';
end $$;
