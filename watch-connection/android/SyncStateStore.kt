// watch-connection/android/SyncStateStore.kt
//
// Small persisted state for the Health Connect sync: connection id, Changes tokens,
// and the chosen poll interval. Scaffold only.
//
// Tokens are sync cursors, not credentials. Store the patient's auth token with
// EncryptedSharedPreferences or the Android Keystore, not here.

package com.medistory.watchconnection

import android.content.Context

class SyncStateStore(context: Context) {
    private val prefs = context.getSharedPreferences("medistory_health_connect_sync", Context.MODE_PRIVATE)

    var connectionId: String?
        get() = prefs.getString("connection_id", null)
        set(value) = prefs.edit().putString("connection_id", value).apply()

    /** Poll interval in minutes, clamped to the requested 5 to 10 minute window. */
    var pollMinutes: Long
        get() = prefs.getLong("poll_minutes", HealthConnectSyncScheduler.DEFAULT_POLL_MINUTES)
            .coerceIn(HealthConnectSyncScheduler.MIN_POLL_MINUTES, HealthConnectSyncScheduler.MAX_POLL_MINUTES)
        set(value) = prefs.edit().putLong(
            "poll_minutes",
            value.coerceIn(HealthConnectSyncScheduler.MIN_POLL_MINUTES, HealthConnectSyncScheduler.MAX_POLL_MINUTES),
        ).apply()

    fun changesTokens(): Map<String, String> =
        HealthConnectReader.recordTypes.keys
            .mapNotNull { m -> prefs.getString("token_${m.wire}", null)?.let { m.wire to it } }
            .toMap()

    fun saveChangesTokens(tokens: Map<String, String>) {
        prefs.edit().apply { tokens.forEach { (metric, token) -> putString("token_$metric", token) } }.apply()
    }

    fun clear() = prefs.edit().clear().apply()
}
