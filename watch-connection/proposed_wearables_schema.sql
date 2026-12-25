-- watch-connection/proposed_wearables_schema.sql
--
-- PROPOSED MIGRATION. NOT APPLIED.
-- Do not run against the live Supabase project without Akhil's explicit approval.
-- Review only. Wearable readings are device data and must NOT go into medical_facts.
--
-- Access model matches backend/supabase/schema.sql: RLS enabled, no client policies
-- (deny by default). The FastAPI backend uses the service role and enforces
-- verify_patient_access / resolve_self_patient in code.

CREATE TABLE IF NOT EXISTS public.wearable_connections (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    provider text NOT NULL DEFAULT 'health_connect' CHECK (provider = 'health_connect'),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'permission_denied')),
    granted_metrics text[] NOT NULL DEFAULT '{}',
    device_name text,
    consented_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    last_sync_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wearable_samples (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
    connection_id uuid NOT NULL REFERENCES public.wearable_connections(id) ON DELETE CASCADE,
    metric text NOT NULL CHECK (metric IN ('heart_rate', 'steps', 'sleep', 'spo2', 'blood_pressure')),
    value double precision NOT NULL CHECK (value >= 0),
    secondary_value double precision,            -- diastolic mmHg for blood_pressure
    unit text NOT NULL CHECK (unit IN ('bpm', 'count', 'min', '%', 'mmHg')),
    started_at timestamptz NOT NULL,
    ended_at timestamptz,
    source text NOT NULL DEFAULT 'health_connect' CHECK (source = 'health_connect'),
    source_record_id text NOT NULL,              -- Health Connect metadata.id (+ '#index' for heart-rate series)
    source_app text,                             -- package that wrote the record into Health Connect
    device_name text,
    ingested_at timestamptz NOT NULL DEFAULT now(),
    CHECK (ended_at IS NULL OR ended_at >= started_at),
    CHECK (metric <> 'blood_pressure' OR secondary_value IS NOT NULL),
    UNIQUE (patient_id, source, source_record_id, metric)
);

CREATE INDEX IF NOT EXISTS idx_wearable_connections_patient ON public.wearable_connections(patient_id);
CREATE INDEX IF NOT EXISTS idx_wearable_samples_patient_metric_time
    ON public.wearable_samples(patient_id, metric, started_at DESC);

ALTER TABLE public.wearable_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wearable_samples ENABLE ROW LEVEL SECURITY;
-- No policies on purpose: anon/authenticated clients cannot read or write directly.
