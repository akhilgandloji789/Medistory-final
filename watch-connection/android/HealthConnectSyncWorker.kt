// watch-connection/android/HealthConnectSyncWorker.kt
//
// One sync pass: read Health Connect changes, upload them in batches, then save
// the new Changes tokens only after the upload succeeded.
// Scaffold only.

package com.medistory.watchconnection

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters

class HealthConnectSyncWorker(
    appContext: Context,
    params: WorkerParameters,
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val state = SyncStateStore(applicationContext)
        try {
            if (!HealthConnectReader.isAvailable(applicationContext)) return Result.success()
            val connectionId = state.connectionId ?: return Result.success() // Not connected or revoked.

            val client = HealthConnectClient.getOrCreate(applicationContext)
            val granted = HealthConnectReader.grantedPermissions(client)
            if (granted.none { it in HealthConnectReader.readPermissions }) return Result.success()

            // In the background, Health Connect also requires READ_HEALTH_DATA_IN_BACKGROUND.
            // If it is missing, the read throws and we simply try again on the next app open.

            val read = HealthConnectReader.readChanges(client, state.changesTokens())
            val upload = uploadClient(applicationContext).uploadBatch(
                connectionId = connectionId,
                samples = read.samples,
                deletedSourceRecordIds = read.deletedSourceRecordIds,
            )

            return when {
                upload.ok -> {
                    state.saveChangesTokens(read.nextTokens)
                    Result.success()
                }
                upload.retryable -> Result.retry() // WorkManager backs off exponentially.
                upload.httpStatus == 401 || upload.httpStatus == 403 -> Result.failure() // Signed out or consent revoked.
                else -> Result.failure()
            }
        } finally {
            // Chain the next poll 5 to 10 minutes out, unless the patient stopped syncing.
            if (state.connectionId != null && !isStopped) {
                HealthConnectSyncScheduler.scheduleNext(applicationContext, state.pollMinutes)
            }
        }
    }

    private fun uploadClient(context: Context): MedistoryHealthUploadClient =
        MedistoryHealthUploadClient(tokenProvider = { AuthTokenProvider.freshToken(context) })
}

/**
 * Supplies the signed-in patient's bearer token. Implement with the same auth the
 * web app uses (Supabase session or Firebase ID token) and refresh it when expired.
 */
object AuthTokenProvider {
    suspend fun freshToken(context: Context): String? = null // TODO: wire to the companion app's session.
}
