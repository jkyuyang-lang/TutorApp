-- Stripe Connect: payout tracking for tutor direct deposits

-- Track tutor payouts (issued on 1st and 15th of each month)
create table if not exists tutor_payouts (
  id uuid primary key default gen_random_uuid(),
  tutor_id uuid not null references tutors(id) on delete cascade,
  stripe_payout_id text,
  stripe_transfer_id text,
  amount_cents int not null,
  currency text not null default 'usd',
  status text not null default 'pending' check (status in ('pending', 'in_transit', 'paid', 'failed', 'canceled')),
  period_start date not null,
  period_end date not null,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index idx_tutor_payouts_tutor on tutor_payouts(tutor_id);
create index idx_tutor_payouts_status on tutor_payouts(status);
create index idx_tutor_payouts_period on tutor_payouts(period_start, period_end);

-- Add stripe_connect_onboarding_complete flag to tutors
alter table tutors add column if not exists stripe_onboarding_complete boolean not null default false;

-- RLS for tutor_payouts
alter table tutor_payouts enable row level security;

-- Tutors can view their own payouts
create policy "Tutors can view own payouts"
  on tutor_payouts for select
  using (
    tutor_id in (
      select t.id from tutors t
      join profiles p on p.id = t.profile_id
      where p.user_id = auth.uid()
    )
  );

-- Admins can view all payouts
create policy "Admins can view all payouts"
  on tutor_payouts for select
  using (
    exists (
      select 1 from profiles
      where user_id = auth.uid() and role in ('admin', 'superadmin')
    )
  );
