/**
 * watch-connection/healthApiClient.js
 *
 * Web-side API client for stored Health Connect readings.
 *
 * It reuses the existing frontend helper frontend/src/lib/api.js, so it gets the
 * same base URL rule (VITE_API_BASE_URL, falling back to '/api') and the same
 * Bearer token order (demo token, then Firebase ID token, then Supabase session).
 * Paths below are written the same way existing calls are, e.g. '/patients/:id/timeline'.
 *
 * NOTE: the /wearables endpoints are PROPOSED. They do not exist on the Render
 * medistory-api service yet. Until they are added, calls fail with 404 and the
 * vitals panel shows that device data is not available yet.
 *
 * Why '/wearables' and not '/health': the backend already serves GET /health and
 * GET /health/gemini-test as service liveness checks.
 *
 * The browser only READS stored readings here. It cannot read Health Connect.
 * Batch upload is done by the native Android app (see android/).
 */

import { apiRequest, ApiError } from '../frontend/src/lib/api'
import { HEALTH_METRICS, MAX_BATCH_SIZE, validateSample } from './healthTypes'

export { ApiError }

/**
 * Latest stored values, connection state and last sync for one patient.
 * Backend must run the existing verify_patient_access check for patient_id.
 * @param {string} patientId public.patients.id
 * @returns {Promise<import('./healthTypes').HealthSummary>}
 */
export function getHealthSummary(patientId) {
  return apiRequest(`/patients/${encodeURIComponent(patientId)}/wearables/summary`)
}

/**
 * Stored readings for a time window, newest first, for the timeline.
 * @param {string} patientId
 * @param {{ metric?: import('./healthTypes').HealthMetric, from?: string, to?: string, limit?: number }} [opts]
 * @returns {Promise<{ patient_id: string, items: import('./healthTypes').HealthSample[] }>}
 */
export function getHealthSamples(patientId, opts = {}) {
  const params = new URLSearchParams()
  if (opts.metric) {
    if (!HEALTH_METRICS.includes(opts.metric)) throw new ApiError(422, 'INVALID_METRIC', 'Unknown health metric')
    params.set('metric', opts.metric)
  }
  if (opts.from) params.set('from', opts.from)
  if (opts.to) params.set('to', opts.to)
  if (opts.limit) params.set('limit', String(opts.limit))
  const qs = params.toString()
  return apiRequest(`/patients/${encodeURIComponent(patientId)}/wearables/samples${qs ? `?${qs}` : ''}`)
}

/**
 * Connections for the signed-in patient (patient role only).
 * @returns {Promise<{ items: import('./healthTypes').HealthConnection[] }>}
 */
export function getMyHealthConnections() {
  return apiRequest('/me/wearables/connections')
}

/**
 * Patient records consent for Health Connect. Normally called by the Android app
 * after the Health Connect permission screen; exposed here for a web "manage connections" view.
 * @param {{ device_name?: string, granted_metrics: import('./healthTypes').HealthMetric[] }} body
 */
export function createHealthConnection(body) {
  return apiRequest('/wearables/connections', {
    method: 'POST',
    body: { provider: 'health_connect', ...body },
  })
}

/**
 * Stop syncing one connection. Optionally delete that source's stored samples.
 * @param {string} connectionId
 * @param {{ delete_samples?: boolean }} [opts]
 */
export function revokeHealthConnection(connectionId, opts = {}) {
  return apiRequest(`/wearables/connections/${encodeURIComponent(connectionId)}/revoke`, {
    method: 'POST',
    body: { delete_samples: Boolean(opts.delete_samples) },
  })
}

/**
 * Reference implementation of the batch upload contract used by the Android app.
 * The web app should not call this: browsers cannot read Health Connect, so a
 * browser has no genuine device readings to send. It exists so the request shape
 * can be reviewed and tested against the backend later.
 * @param {import('./healthTypes').HealthBatchUpload} batch
 * @returns {Promise<import('./healthTypes').HealthBatchResult>}
 */
export function uploadHealthBatch(batch) {
  if (!batch || batch.provider !== 'health_connect') {
    throw new ApiError(422, 'INVALID_PROVIDER', 'Only health_connect batches are supported')
  }
  if (!batch.connection_id) throw new ApiError(422, 'INVALID_CONNECTION', 'connection_id is required')
  const samples = Array.isArray(batch.samples) ? batch.samples : []
  if (samples.length > MAX_BATCH_SIZE) {
    throw new ApiError(422, 'BATCH_TOO_LARGE', `A batch can hold at most ${MAX_BATCH_SIZE} samples`)
  }
  const errors = []
  samples.forEach((s, index) => {
    const problems = validateSample(s)
    if (problems.length) errors.push({ index, reason: problems.join('; ') })
  })
  if (errors.length) throw new ApiError(422, 'INVALID_SAMPLES', 'Some samples are invalid', errors)
  // patient_id is never sent; the backend derives it from the signed-in patient.
  return apiRequest('/wearables/samples/batch', {
    method: 'POST',
    body: {
      provider: 'health_connect',
      connection_id: batch.connection_id,
      samples,
      deleted_source_record_ids: batch.deleted_source_record_ids || [],
      client_synced_at: batch.client_synced_at || new Date().toISOString(),
    },
  })
}

/** Split a long list of samples into batches of at most MAX_BATCH_SIZE. */
export function chunkSamples(samples, size = MAX_BATCH_SIZE) {
  const out = []
  for (let i = 0; i < samples.length; i += size) out.push(samples.slice(i, i + size))
  return out
}

/** True when the backend answered that the wearables endpoints are not deployed. */
export function isNotImplementedError(err) {
  return err instanceof ApiError && (err.status === 404 || err.status === 405)
}
