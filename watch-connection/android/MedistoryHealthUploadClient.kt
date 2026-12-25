// watch-connection/android/MedistoryHealthUploadClient.kt
//
// Sends batched Health Connect readings to the Render medistory-api backend.
// Scaffold only. Uses HttpURLConnection so the scaffold adds no HTTP dependency.
//
// Endpoint (PROPOSED, not deployed): POST {baseUrl}/wearables/samples/batch
// baseUrl is https://medistory-api.onrender.com in production. Backend routes are
// mounted at the root; the web app's '/api' prefix is only its dev fallback.
//
// Auth: the patient's own Supabase/Firebase bearer token, the same kind the web
// app sends. Never ship the Supabase service role key in the Android app.

package com.medistory.watchconnection

import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.time.Instant

data class UploadOutcome(
    val ok: Boolean,
    val httpStatus: Int,
    val retryable: Boolean,
    val accepted: Int = 0,
    val duplicates: Int = 0,
)

class MedistoryHealthUploadClient(
    private val baseUrl: String = "https://medistory-api.onrender.com",
    /** Returns a fresh bearer token for the signed-in patient, or null if signed out. */
    private val tokenProvider: suspend () -> String?,
    private val maxBatchSize: Int = 500,
) {

    suspend fun uploadBatch(
        connectionId: String,
        samples: List<HealthSampleUpload>,
        deletedSourceRecordIds: List<String>,
    ): UploadOutcome {
        if (samples.isEmpty() && deletedSourceRecordIds.isEmpty()) {
            return UploadOutcome(ok = true, httpStatus = 0, retryable = false)
        }
        val chunks = samples.chunked(maxBatchSize).ifEmpty { listOf(emptyList()) }
        var accepted = 0
        var duplicates = 0
        chunks.forEachIndexed { index, chunk ->
            // Deletions ride with the first chunk only.
            val deletions = if (index == 0) deletedSourceRecordIds else emptyList()
            val outcome = postChunk(connectionId, chunk, deletions)
            if (!outcome.ok) return outcome
            accepted += outcome.accepted
            duplicates += outcome.duplicates
        }
        return UploadOutcome(ok = true, httpStatus = 200, retryable = false, accepted = accepted, duplicates = duplicates)
    }

    private suspend fun postChunk(
        connectionId: String,
        chunk: List<HealthSampleUpload>,
        deletions: List<String>,
    ): UploadOutcome {
        val token = tokenProvider() ?: return UploadOutcome(ok = false, httpStatus = 401, retryable = false)
        val body = JSONObject().apply {
            put("provider", "health_connect")
            put("connection_id", connectionId)
            put("client_synced_at", Instant.now().toString())
            put("deleted_source_record_ids", JSONArray(deletions))
            put("samples", JSONArray().apply {
                chunk.forEach { s ->
                    put(JSONObject().apply {
                        put("metric", s.metric)
                        put("value", s.value)
                        put("secondary_value", s.secondaryValue ?: JSONObject.NULL)
                        put("unit", s.unit)
                        put("started_at", s.startedAt)
                        put("ended_at", s.endedAt ?: JSONObject.NULL)
                        put("source_record_id", s.sourceRecordId)
                        put("source_app", s.sourceApp ?: JSONObject.NULL)
                        put("device_name", s.deviceName ?: JSONObject.NULL)
                    })
                }
            })
        }.toString()

        val conn = (URL("$baseUrl/wearables/samples/batch").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 20_000
            readTimeout = 60_000 // Render free instances can cold-start.
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Authorization", "Bearer $token")
        }
        return try {
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val status = conn.responseCode
            when {
                status in 200..299 -> {
                    val json = conn.inputStream.bufferedReader().use { it.readText() }
                    val obj = runCatching { JSONObject(json) }.getOrNull()
                    UploadOutcome(true, status, false, obj?.optInt("accepted") ?: 0, obj?.optInt("duplicates") ?: 0)
                }
                // Retry later on timeouts, rate limits, and server errors. Do not retry auth or validation failures.
                status == 408 || status == 429 || status >= 500 -> UploadOutcome(false, status, retryable = true)
                else -> UploadOutcome(false, status, retryable = false)
            }
        } catch (e: IOException) {
            UploadOutcome(false, 0, retryable = true)
        } finally {
            conn.disconnect()
        }
    }
}
