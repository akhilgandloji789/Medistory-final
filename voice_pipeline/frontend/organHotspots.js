const ORGANS = [
  { id: 'thyroid', label: 'Neck/Thyroid', aliases: ['thyroid', 'hypothyroid', 'tsh', 'levothyroxine', 'thyronorm'] },
  {
    id: 'heart',
    label: 'Heart/Circulatory',
    aliases: [
      'hypertension',
      'blood pressure',
      'heart',
      'cardiac',
      'cholesterol',
      'lipid',
      'telmisartan',
      'amlodipine',
      'losartan',
      'atenolol',
      'atorvastatin',
      'rosuvastatin',
      'telma',
    ],
  },
  {
    id: 'pancreas',
    label: 'Pancreas/Metabolic',
    aliases: ['diabetes', 'glucose', 'hba1c', 'metformin', 'glimepiride', 'sitagliptin', 'insulin', 'glucophage', 'glycomet'],
  },
  { id: 'kidneys', label: 'Kidneys', aliases: ['kidney', 'renal', 'creatinine', 'egfr'] },
  { id: 'lungs', label: 'Lungs', aliases: ['asthma', 'lung', 'salbutamol', 'budesonide', 'montelukast'] },
]

function factBlob(fact) {
  return [fact?.name, fact?.normalized_name, fact?.value, fact?.dosage, fact?.source_text, fact?.category]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

export function hasProcessedReport({ documents = [] } = {}) {
  return (documents || []).some((doc) => doc?.processing_status === 'done')
}

export function buildOrganHotspots(facts = []) {
  const documentedNames = facts
    .filter((fact) => fact.category === 'diagnosis' || fact.category === 'condition')
    .map((fact) => (fact.name || '').toLowerCase())
    .join(' ')

  return ORGANS.map((organ) => {
    const documented = []
    const indicated = []
    const salts = new Map()

    facts.forEach((fact) => {
      const blob = factBlob(fact)
      if (!organ.aliases.some((alias) => blob.includes(alias))) return
      const factId = fact.id || fact.fact_id
      if (fact.category === 'diagnosis' || fact.category === 'condition') {
        documented.push(factId)
      } else if (fact.category === 'medication') {
        const salt = (fact.normalized_name || fact.name || '').toLowerCase()
        salts.set(salt, (salts.get(salt) || 0) + 1)
        const written = organ.aliases.some((alias) => alias.length >= 4 && documentedNames.includes(alias))
        if (written) documented.push(factId)
        else indicated.push(factId)
      } else {
        indicated.push(factId)
      }
    })

    const duplicateSalt = [...salts.values()].some((count) => count > 1)
    let tier = 'none'
    let ring = 'idle'
    if (duplicateSalt) {
      tier = 'conflict'
      ring = 'pulsing_crimson'
    } else if (documented.length) {
      tier = 'documented'
      ring = 'solid_cobalt'
    } else if (indicated.length) {
      tier = 'indicated'
      ring = 'dashed_amber'
    }

    return {
      organ: organ.id,
      label: organ.label,
      tier,
      ring,
      documented_fact_ids: documented.filter(Boolean),
      indicated_fact_ids: indicated.filter(Boolean),
      fact_ids: [...new Set([...documented, ...indicated].filter(Boolean))],
    }
  })
}
