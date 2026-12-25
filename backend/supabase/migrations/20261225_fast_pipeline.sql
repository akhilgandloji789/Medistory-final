-- Additive fast-pipeline upgrade. Safe to re-run. Does not drop existing data.

CREATE INDEX IF NOT EXISTS idx_facts_patient_date
    ON public.medical_facts (patient_id, event_date DESC);
CREATE INDEX IF NOT EXISTS idx_facts_document
    ON public.medical_facts (document_id);
CREATE INDEX IF NOT EXISTS idx_visits_document
    ON public.medical_visits (document_id);
CREATE INDEX IF NOT EXISTS idx_docs_patient_created
    ON public.medical_documents (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visits_patient_date
    ON public.medical_visits (patient_id, visit_date DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_email_lower
    ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_disc_patient_status
    ON public.discrepancies (patient_id, status);

ALTER VIEW public.medical_timeline SET (security_invoker = true);

ALTER TABLE public.patients
    ADD COLUMN IF NOT EXISTS data_version bigint NOT NULL DEFAULT 1;

CREATE OR REPLACE FUNCTION public.bump_patient_data_version()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
    pid uuid;
BEGIN
    pid := COALESCE(NEW.patient_id, OLD.patient_id);
    IF pid IS NOT NULL THEN
        UPDATE public.patients
        SET data_version = COALESCE(data_version, 1) + 1
        WHERE id = pid;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

DROP TRIGGER IF EXISTS trg_facts_bump_data_version ON public.medical_facts;
CREATE TRIGGER trg_facts_bump_data_version
AFTER INSERT OR UPDATE OR DELETE ON public.medical_facts
FOR EACH ROW EXECUTE PROCEDURE public.bump_patient_data_version();

DROP TRIGGER IF EXISTS trg_visits_bump_data_version ON public.medical_visits;
CREATE TRIGGER trg_visits_bump_data_version
AFTER INSERT OR UPDATE OR DELETE ON public.medical_visits
FOR EACH ROW EXECUTE PROCEDURE public.bump_patient_data_version();

DROP TRIGGER IF EXISTS trg_docs_bump_data_version ON public.medical_documents;
CREATE TRIGGER trg_docs_bump_data_version
AFTER INSERT OR UPDATE OR DELETE ON public.medical_documents
FOR EACH ROW EXECUTE PROCEDURE public.bump_patient_data_version();

CREATE OR REPLACE FUNCTION public.get_patient_snapshot(p_patient_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    payload jsonb;
BEGIN
    SELECT jsonb_build_object(
        'patient', COALESCE((
            SELECT to_jsonb(p) FROM (
                SELECT id, full_name, patient_code, sex, data_version
                FROM public.patients
                WHERE id = p_patient_id
            ) p
        ), jsonb_build_object('id', p_patient_id)),
        'facts', COALESCE((
            SELECT jsonb_agg(to_jsonb(f) ORDER BY f.event_date DESC NULLS LAST)
            FROM public.medical_facts f
            WHERE f.patient_id = p_patient_id
              AND f.verification_status <> 'rejected'
        ), '[]'::jsonb),
        'visits', COALESCE((
            SELECT jsonb_agg(to_jsonb(v) ORDER BY v.visit_date DESC NULLS LAST)
            FROM public.medical_visits v
            WHERE v.patient_id = p_patient_id
        ), '[]'::jsonb),
        'discrepancies', COALESCE((
            SELECT jsonb_agg(to_jsonb(d))
            FROM public.discrepancies d
            WHERE d.patient_id = p_patient_id
        ), '[]'::jsonb),
        'missing_items', COALESCE((
            SELECT jsonb_agg(to_jsonb(m))
            FROM public.missing_items m
            WHERE m.patient_id = p_patient_id
        ), '[]'::jsonb),
        'documents', COALESCE((
            SELECT jsonb_agg(to_jsonb(doc) ORDER BY doc.created_at DESC)
            FROM public.medical_documents doc
            WHERE doc.patient_id = p_patient_id
        ), '[]'::jsonb),
        'data_version', COALESCE((
            SELECT data_version FROM public.patients WHERE id = p_patient_id
        ), 1)
    ) INTO payload;
    RETURN payload;
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_document_extraction(
    p_document_id uuid,
    p_patient_id uuid,
    p_pages jsonb,
    p_visits jsonb,
    p_facts jsonb,
    p_document_update jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
AS $$
DECLARE
    page_row jsonb;
    visit_row jsonb;
    fact_row jsonb;
    inserted_visit_id uuid;
    updated_doc jsonb;
BEGIN
    DELETE FROM public.medical_facts WHERE document_id = p_document_id;
    DELETE FROM public.medical_visits WHERE document_id = p_document_id;
    DELETE FROM public.document_pages WHERE document_id = p_document_id;

    FOR page_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_pages, '[]'::jsonb))
    LOOP
        INSERT INTO public.document_pages (document_id, page_number, text, extraction_method)
        VALUES (
            p_document_id,
            COALESCE((page_row->>'page_number')::integer, 1),
            COALESCE(page_row->>'text', ''),
            COALESCE(page_row->>'extraction_method', 'text')::extraction_method_type
        );
    END LOOP;

    inserted_visit_id := NULL;
    FOR visit_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_visits, '[]'::jsonb))
    LOOP
        INSERT INTO public.medical_visits (
            patient_id, document_id, hospital_name, visit_type, visit_date, date_precision
        ) VALUES (
            p_patient_id,
            p_document_id,
            visit_row->>'hospital_name',
            COALESCE(visit_row->>'visit_type', 'unknown')::visit_type_enum,
            NULLIF(visit_row->>'visit_date', '')::date,
            COALESCE(visit_row->>'date_precision', 'unknown')::date_precision_enum
        )
        RETURNING id INTO inserted_visit_id;
    END LOOP;

    FOR fact_row IN SELECT * FROM jsonb_array_elements(COALESCE(p_facts, '[]'::jsonb))
    LOOP
        INSERT INTO public.medical_facts (
            patient_id, document_id, visit_id, category, name, normalized_name, value, unit,
            dosage, frequency, event_date, date_precision, source_page, source_text,
            source_text_matched, bbox, confidence, verification_status
        ) VALUES (
            p_patient_id,
            p_document_id,
            inserted_visit_id,
            (fact_row->>'category')::fact_category_enum,
            fact_row->>'name',
            fact_row->>'normalized_name',
            fact_row->>'value',
            fact_row->>'unit',
            fact_row->>'dosage',
            fact_row->>'frequency',
            NULLIF(fact_row->>'event_date', '')::date,
            COALESCE(fact_row->>'date_precision', 'unknown')::date_precision_enum,
            COALESCE((fact_row->>'source_page')::integer, 1),
            COALESCE(fact_row->>'source_text', ''),
            COALESCE((fact_row->>'source_text_matched')::boolean, false),
            fact_row->'bbox',
            COALESCE(fact_row->>'confidence', 'medium')::confidence_enum,
            COALESCE(fact_row->>'verification_status', 'unverified')::verification_status_enum
        );
    END LOOP;

    UPDATE public.medical_documents
    SET
        doc_type = COALESCE(p_document_update->>'doc_type', doc_type),
        hospital_name = COALESCE(p_document_update->>'hospital_name', hospital_name),
        document_date = COALESCE(NULLIF(p_document_update->>'document_date', '')::date, document_date),
        processing_status = 'done',
        error_message = NULL
    WHERE id = p_document_id
    RETURNING to_jsonb(medical_documents.*) INTO updated_doc;

    RETURN jsonb_build_object(
        'document', updated_doc,
        'facts_count', jsonb_array_length(COALESCE(p_facts, '[]'::jsonb)),
        'visits_count', jsonb_array_length(COALESCE(p_visits, '[]'::jsonb))
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_patient_snapshot(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.commit_document_extraction(uuid, uuid, jsonb, jsonb, jsonb, jsonb) TO authenticated, service_role;
