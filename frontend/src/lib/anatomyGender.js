const FEMALE_NAMES = new Set([
  'lakshmi', 'devi', 'meera', 'ananya', 'priya', 'kavya', 'sita', 'radha',
  'padma', 'sarita', 'sunita', 'rekha', 'anita', 'divya', 'pooja', 'neha',
  'shreya', 'nisha', 'geeta', 'usha', 'latha', 'vijaya', 'parvati', 'maya',
  'maria', 'anna', 'emma', 'sophia', 'olivia', 'sarah', 'emily', 'claire',
  'elena', 'fatima', 'aisha', 'zara', 'grace', 'rachel', 'hannah', 'nina',
  'swathi', 'bhavani', 'gayathri', 'kamala', 'saraswati', 'revathi', 'deepa',
  'uma', 'rani', 'aruna', 'malini', 'sudha', 'kalpana', 'shanti',
])

const MALE_NAMES = new Set([
  'raghavendra', 'vikram', 'arjun', 'suresh', 'ramesh', 'rajesh', 'mahesh',
  'naresh', 'dinesh', 'ganesh', 'karthik', 'sanjay', 'ajay', 'vijay', 'arun',
  'ravi', 'mohan', 'rohan', 'prakash', 'deepak', 'anil', 'sunil', 'manoj',
  'srinivas', 'venkat', 'krishna', 'ram', 'shiva', 'gopal', 'harish', 'rahul',
  'amit', 'rohit', 'nikhil', 'john', 'james', 'michael', 'david', 'robert',
  'william', 'daniel', 'mark', 'paul', 'omar', 'ali', 'hassan', 'peter',
  'thomas', 'george', 'joseph', 'charles', 'matthew', 'anthony', 'richard',
])

const FEMALE_SUFFIX_TOKENS = new Set(['devi', 'kumari', 'bai', 'begum', 'lakshmi'])
const MALE_SUFFIX_TOKENS = new Set(['rao', 'kumar', 'raj', 'singh', 'nath', 'babu'])

/**
 * Resolves anterior anatomy figure gender from a patient record.
 * Priority: explicit `sex` field -> name inference -> 'neutral'.
 *
 * @param {{ sex?: string | null, full_name?: string | null } | null | undefined} patient
 * @returns {{ gender: 'female' | 'male' | 'neutral', source: 'record' | 'inferred' | 'fallback' }}
 */
export function detectAnatomyGender(patient) {
  const rawSex = String(patient?.sex || '').trim().toLowerCase()
  if (rawSex === 'female' || rawSex === 'f' || rawSex === 'woman' || rawSex === 'fem') {
    return { gender: 'female', source: 'record' }
  }
  if (rawSex === 'male' || rawSex === 'm' || rawSex === 'man') {
    return { gender: 'male', source: 'record' }
  }

  const rawName = String(patient?.full_name || '').trim().toLowerCase()
  if (!rawName) return { gender: 'neutral', source: 'fallback' }

  // Check honorific prefixes first
  if (/^(mrs|ms|miss|lady)\.?\s/.test(rawName)) {
    return { gender: 'female', source: 'inferred' }
  }
  if (/^(mr|sir)\.?\s/.test(rawName)) {
    return { gender: 'male', source: 'inferred' }
  }

  // Remove honorifics like Dr. and split tokens
  const cleaned = rawName.replace(/^(dr|prof|mr|mrs|ms|miss)\.?\s+/i, '')
  const tokens = cleaned
    .split(/[^a-z]+/i)
    .map((t) => t.trim())
    .filter(Boolean)

  if (tokens.length === 0) return { gender: 'neutral', source: 'fallback' }

  // First name match takes precedence
  const first = tokens[0]
  if (FEMALE_NAMES.has(first)) return { gender: 'female', source: 'inferred' }
  if (MALE_NAMES.has(first)) return { gender: 'male', source: 'inferred' }

  // Any explicit feminine/masculine token check (e.g., "Lakshmi Devi", "Raghavendra Rao")
  if (tokens.some((t) => FEMALE_SUFFIX_TOKENS.has(t) || FEMALE_NAMES.has(t))) {
    return { gender: 'female', source: 'inferred' }
  }
  if (tokens.some((t) => MALE_SUFFIX_TOKENS.has(t) || MALE_NAMES.has(t))) {
    return { gender: 'male', source: 'inferred' }
  }

  return { gender: 'neutral', source: 'fallback' }
}
