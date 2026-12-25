/**
 * watch-connection/healthTypes.js
 *
 * Health data models for the Android-only Health Connect integration.
 * The frontend is plain JavaScript (JSX), so shapes are documented with JSDoc
 * instead of TypeScript.
 *
 * Every stored row is scoped by patient_id (public.patients.id). The Android
 * app never chooses patient_id: the backend resolves it from the signed-in
 * patient's patients.profile_id. Responses include patient_id so the web UI
 * can confirm which record it is showing.
 *
 * Wearable readings are device data. They are not clinical measurements and
 * are never written into medical_facts (those are document-extracted facts).
 */

/** @typedef {'health_connect'} HealthProvider */

/**
 * Metrics read from Health Connect.
 * heart_rate      -> HeartRateRecord (series of bpm samples)
 * steps           -> StepsRecord (interval count)
 * sleep           -> SleepSessionRecord (interval; value = minutes asleep)
 * spo2            -> OxygenSaturationRecord (percentage)
 * blood_pressure  -> BloodPressureRecord (systolic + diastolic, mmHg)
 * @typedef {'heart_rate' | 'steps' | 'sleep' | 'spo2' | 'blood_pressure'} HealthMetric
 */

/** @typedef {'active' | 'revoked' | 'permission_denied'} HealthConnectionStatus */

/**
 * One uploaded reading, as sent by the Android companion app.
 * patient_id is intentionally absent: the server assigns it.
 * @typedef {Object} HealthSampleUpload
 * @property {HealthMetric} metric
 * @property {number} value            Primary value: bpm, step count, sleep minutes, SpO2 %, or systolic mmHg.
 * @property {number | null} [secondary_value] Diastolic mmHg for blood_pressure; null otherwise.
 * @property {string} unit             'bpm' | 'count' | 'min' | '%' | 'mmHg'
 * @property {string} started_at       ISO-8601 UTC instant.
 * @property {string | null} [ended_at] ISO-8601 UTC instant for interval records (steps, sleep).
 * @property {string} source_record_id Health Connect record metadata.id (plus sample index for heart-rate series).
 * @property {string | null} [source_app] Package that wrote the record into Health Connect (metadata.dataOrigin).
 * @property {string | null} [device_name] Device manufacturer/model if Health Connect reports it.
 */

/**
 * Body of POST /wearables/samples/batch.
 * @typedef {Object} HealthBatchUpload
 * @property {HealthProvider} provider
 * @property {string} connection_id
 * @property {HealthSampleUpload[]} samples
 * @property {string[]} [deleted_source_record_ids] Records deleted in Health Connect since the last sync.
 * @property {string} client_synced_at ISO-8601 time the phone finished reading.
 */

/**
 * Result of a batch upload.
 * @typedef {Object} HealthBatchResult
 * @property {number} accepted
 * @property {number} duplicates  Rows skipped because (patient_id, source, source_record_id, metric) already existed.
 * @property {number} rejected
 * @property {{ index: number, reason: string }[]} [errors]
 * @property {string} server_time
 */

/**
 * A stored reading as returned to the web app.
 * @typedef {HealthSampleUpload & Object} HealthSample
 * @property {string} id
 * @property {string} patient_id
 * @property {string} connection_id
 * @property {HealthProvider} source
 * @property {string} ingested_at
 */

/**
 * A patient's link to Health Connect on one Android device.
 * @typedef {Object} HealthConnection
 * @property {string} id
 * @property {string} patient_id
 * @property {HealthProvider} provider
 * @property {HealthConnectionStatus} status
 * @property {HealthMetric[]} granted_metrics
 * @property {string | null} device_name
 * @property {string} consented_at
 * @property {string | null} revoked_at
 * @property {string | null} last_sync_at
 */

/**
 * Latest stored value for one metric.
 * @typedef {Object} HealthLatestValue
 * @property {HealthMetric} metric
 * @property {number} value
 * @property {number | null} secondary_value
 * @property {string} unit
 * @property {string} measured_at
 * @property {string | null} source_app
 */

/**
 * Response of GET /patients/{patient_id}/wearables/summary.
 * Missing metrics are simply absent; the UI must show "No reading", never a made-up value.
 * @typedef {Object} HealthSummary
 * @property {string} patient_id
 * @property {HealthConnection[]} connections
 * @property {Partial<Record<HealthMetric, HealthLatestValue>>} latest
 * @property {{ metric: 'steps', day: string, total: number } | null} steps_today
 * @property {{ metric: 'sleep', started_at: string, ended_at: string, minutes: number } | null} last_sleep
 * @property {string | null} last_sync_at
 */

export const HEALTH_PROVIDER = 'health_connect'

/** @type {HealthMetric[]} */
export const HEALTH_METRICS = ['heart_rate', 'steps', 'sleep', 'spo2', 'blood_pressure']

export const METRIC_META = {
  heart_rate: { label: 'Heart rate', unit: 'bpm', record: 'HeartRateRecord' },
  steps: { label: 'Steps', unit: 'count', record: 'StepsRecord' },
  sleep: { label: 'Sleep', unit: 'min', record: 'SleepSessionRecord' },
  spo2: { label: 'SpO2', unit: '%', record: 'OxygenSaturationRecord' },
  blood_pressure: { label: 'Blood pressure', unit: 'mmHg', record: 'BloodPressureRecord' },
}

/** Polling window requested for the Android sync, in minutes. */
export const POLL_MIN_MINUTES = 5
export const POLL_MAX_MINUTES = 10

/** Maximum samples per batch upload. */
export const MAX_BATCH_SIZE = 500

/**
 * Validate one upload sample. Returns a list of problems (empty = valid).
 * Ranges only reject impossible device values; they are not clinical thresholds.
 * @param {Partial<HealthSampleUpload>} s
 * @returns {string[]}
 */
export function validateSample(s) {
  const problems = []
  if (!s || typeof s !== 'object') return ['sample must be an object']
  if (!HEALTH_METRICS.includes(/** @type {HealthMetric} */ (s.metric))) problems.push('unknown metric')
  const meta = METRIC_META[s.metric]
  if (meta && s.unit !== meta.unit) problems.push(`unit must be ${meta.unit}`)
  if (typeof s.value !== 'number' || !Number.isFinite(s.value)) problems.push('value must be a finite number')
  else if (s.value < 0) problems.push('value must not be negative')
  if (s.metric === 'spo2' && typeof s.value === 'number' && s.value > 100) problems.push('spo2 must be <= 100')
  if (s.metric === 'blood_pressure') {
    if (typeof s.secondary_value !== 'number' || !Number.isFinite(s.secondary_value)) {
      problems.push('blood_pressure needs secondary_value (diastolic)')
    }
  }
  if (!s.started_at || Number.isNaN(Date.parse(s.started_at))) problems.push('started_at must be ISO-8601')
  if (s.ended_at && Number.isNaN(Date.parse(s.ended_at))) problems.push('ended_at must be ISO-8601')
  if (s.started_at && s.ended_at && Date.parse(s.ended_at) < Date.parse(s.started_at)) {
    problems.push('ended_at is before started_at')
  }
  if (!s.source_record_id || typeof s.source_record_id !== 'string') problems.push('source_record_id is required')
  return problems
}

/**
 * Format a stored reading for display. Returns 'No reading' when absent.
 * @param {HealthMetric} metric
 * @param {{ value?: number | null, secondary_value?: number | null } | null | undefined} reading
 */
export function formatReading(metric, reading) {
  if (!reading || typeof reading.value !== 'number') return 'No reading'
  if (metric === 'blood_pressure') {
    return typeof reading.secondary_value === 'number'
      ? `${Math.round(reading.value)}/${Math.round(reading.secondary_value)} mmHg`
      : 'No reading'
  }
  if (metric === 'sleep') {
    const mins = Math.round(reading.value)
    return `${Math.floor(mins / 60)} h ${mins % 60} min`
  }
  if (metric === 'steps') return `${Math.round(reading.value).toLocaleString('en-IN')} steps`
  return `${Math.round(reading.value * 10) / 10} ${METRIC_META[metric]?.unit || ''}`.trim()
}
