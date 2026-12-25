-- Medistory Supabase Postgres Schema: Perceptual-Hash Typed Transcript Cache + Append-Only Clinical Audit Log
-- Designed for multi-tenant Indian clinics/hospitals with Row-Level Security (RLS)

create extension if not exists "pgcrypto";

-- 1. Active cached typed prescription transcripts indexed by 64-bit perceptual hash (dHash)
create table if not exists public.prescription_transcripts (
    id uuid primary key default gen_random_uuid(),
    hospital_id uuid,
    patient_id uuid,
    perceptual_hash char(16) not null,           -- 64-bit dHash hex string (match within Hamming distance <= 6)
    image_sha256 char(64) not null,
    status text not null default 'ai_extracted' check (status in ('ai_extracted', 'needs_verification', 'doctor_verified')),
    model_version text not null default 'gemini-2.5-flash+formulary-v1',
    raw_ai_extraction_json jsonb not null,       -- Immutable original AI extraction
    active_transcript_json jsonb not null,       -- Current clean typed prescription transcript (updated on doctor verification)
    verified_by_doctor_id uuid,
    verified_at timestamptz,
    hit_count integer not null default 1,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_rx_transcripts_phash on public.prescription_transcripts (perceptual_hash);
create index if not exists idx_rx_transcripts_hospital on public.prescription_transcripts (hospital_id, created_at desc);
create index if not exists idx_rx_transcripts_patient on public.prescription_transcripts (patient_id, created_at desc);

-- 2. Append-only clinical audit history (DPDP Act 1-year retention + zero silent edits)
create table if not exists public.prescription_audit_log (
    id bigint generated always as identity primary key,
    transcript_id uuid not null references public.prescription_transcripts(id) on delete cascade,
    hospital_id uuid,
    actor_type text not null check (actor_type in ('ai_pipeline', 'doctor', 'pharmacist', 'patient')),
    actor_id text,
    action text not null check (action in ('initial_extraction', 'verification_tray_confirm', 'strength_picker_select', 'manual_field_edit')),
    before_json jsonb,
    after_json jsonb not null,
    diff_summary text,
    created_at timestamptz not null default now()
);

create index if not exists idx_rx_audit_transcript on public.prescription_audit_log (transcript_id, created_at asc);

-- 3. Multi-tenant Row-Level Security (RLS)
alter table public.prescription_transcripts enable row level security;
alter table public.prescription_audit_log enable row level security;

-- Hospital staff only see transcripts belonging to their hospital_id JWT claim; patients see their own patient_id
create policy "hospital_or_patient_read_transcripts"
on public.prescription_transcripts for select
using (
    hospital_id::text = coalesce(auth.jwt() ->> 'hospital_id', '')
    or patient_id = auth.uid()
);

-- Audit log is append-only (INSERT + SELECT only; NO UPDATE or DELETE policies)
create policy "hospital_insert_audit_log"
on public.prescription_audit_log for insert
with check (hospital_id::text = coalesce(auth.jwt() ->> 'hospital_id', ''));

create policy "hospital_read_audit_log"
on public.prescription_audit_log for select
using (hospital_id::text = coalesce(auth.jwt() ->> 'hospital_id', ''));
