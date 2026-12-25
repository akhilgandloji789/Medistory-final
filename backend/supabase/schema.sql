-- MEDISTORY AI — Complete PostgreSQL Schema, Indexes, Views, Trigger, Storage & RLS
-- Apply once via Supabase SQL Editor (or psql). Synthetic data only.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Enums
DO $$ BEGIN
    CREATE TYPE user_role AS ENUM ('admin', 'doctor', 'patient');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE access_status AS ENUM ('pending', 'active', 'revoked', 'expired');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE document_processing_status AS ENUM ('uploaded', 'extracting', 'analysing', 'done', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE extraction_method_type AS ENUM ('text', 'vision');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE visit_type_enum AS ENUM ('admission', 'discharge', 'outpatient', 'lab', 'unknown');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE date_precision_enum AS ENUM ('day', 'month', 'year', 'unknown');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE fact_category_enum AS ENUM (
        'diagnosis', 'condition', 'medication', 'allergy',
        'procedure', 'lab', 'observation', 'followup'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE confidence_enum AS ENUM ('high', 'medium', 'low');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE verification_status_enum AS ENUM ('unverified', 'verified', 'rejected', 'uncertain');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE severity_enum AS ENUM ('high', 'medium', 'low');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE resolution_status_enum AS ENUM ('open', 'reviewed', 'resolved');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Tables
CREATE TABLE IF NOT EXISTS public.profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role user_role NOT NULL DEFAULT 'patient',
    full_name text NOT NULL DEFAULT '',
    email text NOT NULL DEFAULT '',
    specialty text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.patients (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    profile_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE SET NULL,
    patient_code text NOT NULL UNIQUE,
    full_name text NOT NULL,
    date_of_birth date,
    sex text,
    blood_group text,
    emergency_contact_name text,
    emergency_contact_phone text,
    detailed_summary text,
    summary_storage_path text,
    summary_updated_at timestamptz,
    is_synthetic boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS detailed_summary text;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS summary_storage_path text;
ALTER TABLE public.patients ADD COLUMN IF NOT EXISTS summary_updated_at timestamptz;

CREATE TABLE IF NOT EXISTS public.doctor_patient_access (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    doctor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    status access_status NOT NULL DEFAULT 'pending',
    granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    consent_given_at timestamptz,
    expires_at timestamptz,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (doctor_id, patient_id)
);

CREATE TABLE IF NOT EXISTS public.medical_documents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    filename text NOT NULL,
    storage_path text NOT NULL,
    file_hash text NOT NULL,
    doc_type text,
    hospital_name text,
    document_date date,
    page_count integer NOT NULL DEFAULT 0,
    processing_status document_processing_status NOT NULL DEFAULT 'uploaded',
    error_message text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (patient_id, file_hash)
);

CREATE TABLE IF NOT EXISTS public.document_pages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id uuid NOT NULL REFERENCES public.medical_documents(id) ON DELETE CASCADE,
    page_number integer NOT NULL,
    text text NOT NULL DEFAULT '',
    extraction_method extraction_method_type NOT NULL DEFAULT 'text',
    UNIQUE (document_id, page_number)
);

CREATE TABLE IF NOT EXISTS public.medical_visits (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    document_id uuid NOT NULL REFERENCES public.medical_documents(id) ON DELETE CASCADE,
    hospital_name text,
    visit_type visit_type_enum NOT NULL DEFAULT 'unknown',
    visit_date date,
    date_precision date_precision_enum NOT NULL DEFAULT 'unknown',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.medical_facts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    document_id uuid NOT NULL REFERENCES public.medical_documents(id) ON DELETE CASCADE,
    visit_id uuid REFERENCES public.medical_visits(id) ON DELETE SET NULL,
    category fact_category_enum NOT NULL,
    name text NOT NULL,
    normalized_name text NOT NULL,
    value text,
    unit text,
    dosage text,
    frequency text,
    event_date date,
    date_precision date_precision_enum NOT NULL DEFAULT 'unknown',
    source_page integer NOT NULL,
    source_text text NOT NULL,
    source_text_matched boolean NOT NULL DEFAULT false,
    bbox jsonb,
    confidence confidence_enum NOT NULL DEFAULT 'medium',
    verification_status verification_status_enum NOT NULL DEFAULT 'unverified',
    verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    verified_at timestamptz,
    edit_history jsonb NOT NULL DEFAULT '[]'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.discrepancies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    type text NOT NULL,
    severity severity_enum NOT NULL DEFAULT 'medium',
    fact_a_id uuid REFERENCES public.medical_facts(id) ON DELETE CASCADE,
    fact_b_id uuid REFERENCES public.medical_facts(id) ON DELETE CASCADE,
    explanation text NOT NULL,
    status resolution_status_enum NOT NULL DEFAULT 'open',
    resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolution_note text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.missing_items (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    type text NOT NULL,
    description text NOT NULL,
    related_document_id uuid REFERENCES public.medical_documents(id) ON DELETE SET NULL,
    priority severity_enum NOT NULL DEFAULT 'medium',
    reason text NOT NULL,
    status resolution_status_enum NOT NULL DEFAULT 'open',
    resolved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    resolution_note text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.patient_summaries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    kind text NOT NULL DEFAULT 'brief',
    compare_key text NOT NULL DEFAULT '',
    facts_hash text NOT NULL,
    content jsonb NOT NULL,
    generated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (patient_id, kind, compare_key, facts_hash)
);

CREATE TABLE IF NOT EXISTS public.chat_conversations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    doctor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    title text NOT NULL DEFAULT 'Clinical Evidence Chat',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.chat_messages (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    conversation_id uuid NOT NULL REFERENCES public.chat_conversations(id) ON DELETE CASCADE,
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    sender text NOT NULL CHECK (sender IN ('doctor', 'assistant')),
    content jsonb NOT NULL,
    cited_fact_ids uuid[] NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
    action text NOT NULL,
    patient_id uuid REFERENCES public.patients(id) ON DELETE SET NULL,
    resource_type text NOT NULL,
    resource_id text,
    ip text,
    created_at timestamptz NOT NULL DEFAULT now(),
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE TABLE IF NOT EXISTS public.patient_sharing_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    scope text NOT NULL DEFAULT 'emergency_passport' CHECK (scope = 'emergency_passport'),
    access_count integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Unified Timeline View (never drifts out of sync)
CREATE OR REPLACE VIEW public.medical_timeline AS
SELECT
    'fact'::text AS entry_type,
    f.id AS id,
    f.patient_id,
    f.document_id,
    d.filename AS document_filename,
    d.hospital_name,
    f.visit_id,
    f.category::text AS category,
    f.name,
    f.normalized_name,
    f.value,
    f.unit,
    f.dosage,
    f.frequency,
    f.event_date,
    f.date_precision::text AS date_precision,
    f.source_page,
    f.source_text,
    f.source_text_matched,
    f.bbox,
    f.confidence::text AS confidence,
    f.verification_status::text AS verification_status,
    f.created_at
FROM public.medical_facts f
JOIN public.medical_documents d ON d.id = f.document_id
UNION ALL
SELECT
    'visit'::text AS entry_type,
    v.id AS id,
    v.patient_id,
    v.document_id,
    d.filename AS document_filename,
    COALESCE(v.hospital_name, d.hospital_name) AS hospital_name,
    v.id AS visit_id,
    'hospital_visit'::text AS category,
    INITCAP(v.visit_type::text) || ' Visit' AS name,
    v.visit_type::text AS normalized_name,
    NULL::text AS value,
    NULL::text AS unit,
    NULL::text AS dosage,
    NULL::text AS frequency,
    v.visit_date AS event_date,
    v.date_precision::text AS date_precision,
    1 AS source_page,
    COALESCE(v.hospital_name, d.filename) AS source_text,
    true AS source_text_matched,
    NULL::jsonb AS bbox,
    'high'::text AS confidence,
    'unverified'::text AS verification_status,
    v.created_at
FROM public.medical_visits v
JOIN public.medical_documents d ON d.id = v.document_id;

-- 4. Indexes
CREATE INDEX IF NOT EXISTS idx_access_patient_id ON public.doctor_patient_access(patient_id);
CREATE INDEX IF NOT EXISTS idx_access_doctor_patient ON public.doctor_patient_access(doctor_id, patient_id);
CREATE INDEX IF NOT EXISTS idx_documents_patient_id ON public.medical_documents(patient_id);
CREATE INDEX IF NOT EXISTS idx_pages_document_id ON public.document_pages(document_id);
CREATE INDEX IF NOT EXISTS idx_visits_patient_id ON public.medical_visits(patient_id);
CREATE INDEX IF NOT EXISTS idx_facts_patient_id ON public.medical_facts(patient_id);
CREATE INDEX IF NOT EXISTS idx_facts_patient_cat_date ON public.medical_facts(patient_id, category, event_date);
CREATE INDEX IF NOT EXISTS idx_facts_fts ON public.medical_facts USING GIN (
    to_tsvector('english', coalesce(name, '') || ' ' || coalesce(value, '') || ' ' || coalesce(source_text, ''))
);
CREATE INDEX IF NOT EXISTS idx_discrepancies_patient_id ON public.discrepancies(patient_id);
CREATE INDEX IF NOT EXISTS idx_missing_patient_id ON public.missing_items(patient_id);
CREATE INDEX IF NOT EXISTS idx_summaries_patient_id ON public.patient_summaries(patient_id);
CREATE INDEX IF NOT EXISTS idx_chat_conv_patient_id ON public.chat_conversations(patient_id);
CREATE INDEX IF NOT EXISTS idx_chat_msg_patient_id ON public.chat_messages(patient_id);
CREATE INDEX IF NOT EXISTS idx_audit_patient_id ON public.audit_logs(patient_id);
CREATE INDEX IF NOT EXISTS idx_audit_created_at ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sharing_patient_id ON public.patient_sharing_sessions(patient_id);

-- 5. Signup Trigger (defaults to 'patient'; backend Admin updates role exclusively)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    INSERT INTO public.profiles (id, email, full_name, role, is_active)
    VALUES (
        NEW.id,
        COALESCE(NEW.email, ''),
        COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
        'patient',
        true
    )
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 6. Row Level Security (Deny-by-default on every table; backend uses service_role + require_patient_access)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.doctor_patient_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_visits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medical_facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.discrepancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.missing_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_sharing_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own profile" ON public.profiles;
CREATE POLICY "Users can read own profile"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (auth.uid() = id);

-- 7. Private Storage Bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('medical-documents', 'medical-documents', false)
ON CONFLICT (id) DO UPDATE SET public = false;
