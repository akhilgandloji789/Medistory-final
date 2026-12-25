// watch-connection/android/HealthConnectReader.kt
//
// Reads heart rate, steps, sleep, SpO2 and blood pressure from Health Connect
// on the Android phone and maps them to the Medistory upload shape.
// Scaffold only: not part of a buildable Android project yet.
//
// Dependencies (companion app build.gradle.kts):
//   implementation("androidx.health.connect:connect-client:<latest stable>")
//   implementation("androidx.work:work-runtime-ktx:<latest stable>")

package com.medistory.watchconnection

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.changes.DeletionChange
import androidx.health.connect.client.changes.UpsertionChange
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.BloodPressureRecord
import androidx.health.connect.client.records.HeartRateRecord
import androidx.health.connect.client.records.OxygenSaturationRecord
import androidx.health.connect.client.records.Record
import androidx.health.connect.client.records.SleepSessionRecord
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.request.ChangesTokenRequest
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import java.time.Duration
import java.time.Instant
import kotlin.reflect.KClass

/** Mirrors HealthMetric in ../healthTypes.js. */
enum class HealthMetric(val wire: String, val unit: String) {
    HEART_RATE("heart_rate", "bpm"),
    STEPS("steps", "count"),
    SLEEP("sleep", "min"),
    SPO2("spo2", "%"),
    BLOOD_PRESSURE("blood_pressure", "mmHg"),
}

/** One reading in the POST /wearables/samples/batch body. patient_id is never sent. */
data class HealthSampleUpload(
    val metric: String,
    val value: Double,
    val secondaryValue: Double? = null,
    val unit: String,
    val startedAt: String,
    val endedAt: String? = null,
    val sourceRecordId: String,
    val sourceApp: String? = null,
    val deviceName: String? = null,
)

data class ReadResult(
    val samples: List<HealthSampleUpload>,
    val deletedSourceRecordIds: List<String>,
    /** New Changes token per metric wire name; persist only after a successful upload. */
    val nextTokens: Map<String, String>,
    /** Metrics whose token expired and were re-read by time range. */
    val resyncedMetrics: List<String>,
)

object HealthConnectReader {

    val recordTypes: Map<HealthMetric, KClass<out Record>> = mapOf(
        HealthMetric.HEART_RATE to HeartRateRecord::class,
        HealthMetric.STEPS to StepsRecord::class,
        HealthMetric.SLEEP to SleepSessionRecord::class,
        HealthMetric.SPO2 to OxygenSaturationRecord::class,
        HealthMetric.BLOOD_PRESSURE to BloodPressureRecord::class,
    )

    val readPermissions: Set<String> =
        recordTypes.values.map { HealthPermission.getReadPermission(it) }.toSet()

    val backgroundReadPermission: String =
        HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

    fun isAvailable(context: Context): Boolean =
        HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE

    suspend fun grantedPermissions(client: HealthConnectClient): Set<String> =
        client.permissionController.getGrantedPermissions()

    /** One Changes token per metric, as the Health Connect sync guide recommends. */
    suspend fun initialTokens(client: HealthConnectClient, granted: Set<String>): Map<String, String> {
        val out = mutableMapOf<String, String>()
        for ((metric, type) in recordTypes) {
            if (HealthPermission.getReadPermission(type) in granted) {
                out[metric.wire] = client.getChangesToken(ChangesTokenRequest(recordTypes = setOf(type)))
            }
        }
        return out
    }

    /**
     * Incremental read using stored Changes tokens. Falls back to a time-range read of the
     * last [fallbackDays] days when a token is missing or expired (unused tokens expire within 30 days).
     * Re-sent rows are harmless because the backend upserts on
     * (patient_id, source, source_record_id, metric).
     */
    suspend fun readChanges(
        client: HealthConnectClient,
        tokens: Map<String, String>,
        fallbackDays: Long = 7,
    ): ReadResult {
        val granted = grantedPermissions(client)
        val samples = mutableListOf<HealthSampleUpload>()
        val deleted = mutableListOf<String>()
        val next = tokens.toMutableMap()
        val resynced = mutableListOf<String>()

        for ((metric, type) in recordTypes) {
            if (HealthPermission.getReadPermission(type) !in granted) continue
            val token = tokens[metric.wire]
            var expired = token == null
            if (token != null) {
                var cursor = token
                do {
                    val response = client.getChanges(cursor)
                    if (response.changesTokenExpired) {
                        expired = true
                        break
                    }
                    for (change in response.changes) {
                        when (change) {
                            is UpsertionChange -> samples += mapRecord(metric, change.record)
                            is DeletionChange -> deleted += change.recordId
                        }
                    }
                    cursor = response.nextChangesToken
                    next[metric.wire] = cursor
                } while (response.hasMore)
            }
            if (expired) {
                resynced += metric.wire
                samples += readRange(client, metric, type, Instant.now().minus(Duration.ofDays(fallbackDays)), Instant.now())
                next[metric.wire] = client.getChangesToken(ChangesTokenRequest(recordTypes = setOf(type)))
            }
        }
        return ReadResult(samples, deleted, next, resynced)
    }

    private suspend fun readRange(
        client: HealthConnectClient,
        metric: HealthMetric,
        type: KClass<out Record>,
        start: Instant,
        end: Instant,
    ): List<HealthSampleUpload> {
        val out = mutableListOf<HealthSampleUpload>()
        var pageToken: String? = null
        do {
            val response = client.readRecords(
                ReadRecordsRequest(
                    recordType = type,
                    timeRangeFilter = TimeRangeFilter.between(start, end),
                    pageToken = pageToken,
                )
            )
            for (record in response.records) out += mapRecord(metric, record)
            pageToken = response.pageToken
        } while (!pageToken.isNullOrEmpty())
        return out
    }

    /** Maps Health Connect records to upload samples. Unknown record types are skipped, never guessed. */
    fun mapRecord(metric: HealthMetric, record: Record): List<HealthSampleUpload> {
        val id = record.metadata.id
        val app = record.metadata.dataOrigin.packageName
        val device = record.metadata.device?.let { listOfNotNull(it.manufacturer, it.model).joinToString(" ") }
            ?.ifBlank { null }
        return when (record) {
            is HeartRateRecord -> record.samples.mapIndexed { i, s ->
                HealthSampleUpload(
                    metric = metric.wire, value = s.beatsPerMinute.toDouble(), unit = metric.unit,
                    startedAt = s.time.toString(), sourceRecordId = "$id#$i", sourceApp = app, deviceName = device,
                )
            }
            is StepsRecord -> listOf(
                HealthSampleUpload(
                    metric = metric.wire, value = record.count.toDouble(), unit = metric.unit,
                    startedAt = record.startTime.toString(), endedAt = record.endTime.toString(),
                    sourceRecordId = id, sourceApp = app, deviceName = device,
                )
            )
            is SleepSessionRecord -> listOf(
                HealthSampleUpload(
                    metric = metric.wire,
                    value = Duration.between(record.startTime, record.endTime).toMinutes().toDouble(),
                    unit = metric.unit,
                    startedAt = record.startTime.toString(), endedAt = record.endTime.toString(),
                    sourceRecordId = id, sourceApp = app, deviceName = device,
                )
            )
            is OxygenSaturationRecord -> listOf(
                HealthSampleUpload(
                    metric = metric.wire, value = record.percentage.value, unit = metric.unit,
                    startedAt = record.time.toString(), sourceRecordId = id, sourceApp = app, deviceName = device,
                )
            )
            is BloodPressureRecord -> listOf(
                HealthSampleUpload(
                    metric = metric.wire,
                    value = record.systolic.inMillimetersOfMercury,
                    secondaryValue = record.diastolic.inMillimetersOfMercury,
                    unit = metric.unit,
                    startedAt = record.time.toString(), sourceRecordId = id, sourceApp = app, deviceName = device,
                )
            )
            else -> emptyList()
        }
    }
}
