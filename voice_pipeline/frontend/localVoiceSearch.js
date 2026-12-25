import { buildOrganHotspots } from './organHotspots'

const QUERY_ALIASES = {
  diabetes: ['diabetes', 'sugar', 'metformin', 'glucophage', 'glycomet', 'insulin', 'hba1c', 'glucose'],
  thyroid: ['thyroid', 'hypothyroid', 'levothyroxine', 'thyronorm', 'tsh'],
  'blood pressure': ['blood pressure', 'hypertension', 'telmisartan', 'amlodipine', 'telma', 'bp'],
  hypertension: ['hypertension', 'blood pressure', 'telmisartan', 'amlodipine', 'telma'],
  cholesterol: ['cholesterol', 'lipid', 'atorvastatin', 'rosuvastatin'],
  asthma: ['asthma', 'salbutamol', 'budesonide', 'montelukast'],
  kidney: ['kidney', 'renal', 'creatinine', 'egfr'],
}

function blob(row) {
  return [row?.name, row?.normalized_name, row?.value, row?.dosage, row?.source_text, row?.filename, row?.event_date]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function queryTokens(query) {
  const q = String(query || '').trim().toLowerCase()
  const extra = QUERY_ALIASES[q] || []
  return [q, ...extra]
}

function matchesQuery(row, tokens) {
  const text = blob(row)
  return tokens.some((token) => token && text.includes(token))
}

export function localSearchSnapshot(snapshot, query) {
  const q = String(query || '').trim().toLowerCase()
  const facts = snapshot?.facts || []
  const documents = snapshot?.documents || []
  const tokens = queryTokens(q)
  if (!q) {
    return {
      query,
      documented_condition: [],
      medication_indicated_context: [],
      matching_tablets: [],
      matching_records: [],
      same_salt_duplicates: (snapshot?.duplicate_medications || []).filter((item) => {
        const salt = String(item.normalized_name || '').toLowerCase()
        return Boolean(salt) && tokens.some((token) => token && (salt.includes(token) || token.includes(salt)))
      }),
      all_organ_hotspots: snapshot?.organ_hotspots || buildOrganHotspots(facts),
      answer_text: '',
      llm_used: false,
    }
  }

  const documented = []
  const indicated = []
  const tablets = []
  const records = []
  const documentedHits = facts.filter(
    (fact) => (fact.category === 'diagnosis' || fact.category === 'condition') && matchesQuery(fact, tokens)
  )

  facts.forEach((fact) => {
    if (!matchesQuery(fact, tokens)) return
    const payload = {
      fact_id: fact.id,
      name: fact.name,
      category: fact.category,
      dosage: fact.dosage,
      event_date: fact.event_date,
      document_id: fact.document_id,
      normalized_name: fact.normalized_name,
    }
    records.push(payload)
    if (fact.category === 'diagnosis' || fact.category === 'condition') {
      documented.push({ ...payload, tier: 'documented_condition', label: 'Documented Condition' })
    } else if (fact.category === 'medication') {
      tablets.push({ ...payload, salt: fact.normalized_name, tier: 'tablet' })
      if (!documentedHits.length) {
        indicated.push({
          ...payload,
          tier: 'medication_indicated_context',
          label: 'Medication-Indicated Context',
          note: 'no written diagnosis on file',
        })
      }
    }
  })

  documents.forEach((doc) => {
    if (matchesQuery(doc, tokens) || String(doc.document_date || '').includes(q)) {
      records.push({
        document_id: doc.id,
        name: doc.filename,
        category: 'document',
        event_date: doc.document_date,
      })
    }
  })

  const parts = []
  if (documented.length) parts.push(`Documented Condition: ${documented.map((item) => item.name).join(', ')}.`)
  if (indicated.length) {
    parts.push(
      `Medication-Indicated Context (no written diagnosis on file): ${indicated
        .map((item) => `${item.name} ${item.dosage || ''}`.trim())
        .join(', ')}.`
    )
  }
  if (!parts.length && tablets.length) {
    parts.push(`Matching tablets: ${tablets.map((item) => `${item.name} ${item.dosage || ''}`.trim()).join(', ')}.`)
  }
  if (!parts.length) parts.push('No matching tablets or records were found in this patient history.')

  return {
    query,
    documented_condition: documented,
    medication_indicated_context: indicated,
    matching_tablets: tablets,
    matching_records: records,
    same_salt_duplicates: (snapshot?.duplicate_medications || []).filter((item) => {
      const salt = String(item.normalized_name || '').toLowerCase()
      return Boolean(salt) && tokens.some((token) => token && (salt.includes(token) || token.includes(salt)))
    }),
    matched_condition: null,
    all_organ_hotspots: snapshot?.organ_hotspots || buildOrganHotspots(facts),
    answer_text: `${parts.join(' ')} This is a stored-record lookup, not a diagnosis.`,
    llm_used: false,
    local: true,
  }
}
