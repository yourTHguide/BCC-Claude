-- Host expenses can carry more than one receipt (owner, 4 Dec 2026).
-- receipt_path stays the first; extra_receipts holds the rest (up to 4 more).
alter table public.host_expenses add column if not exists extra_receipts text[] not null default '{}';
