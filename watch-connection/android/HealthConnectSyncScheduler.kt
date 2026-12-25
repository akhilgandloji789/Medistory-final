// watch-connection/android/HealthConnectSyncScheduler.kt
//
// Polls Health Connect every 5 to 10 minutes (default 7) with WorkManager.
//
// Why chained one-time work instead of PeriodicWorkRequest:
// PeriodicWorkRequest has a minimum repeat interval of 15 minutes
// (PeriodicWorkRequest.MIN_PERIODIC_INTERVAL_MILLIS), so it cannot express a
// 5 to 10 minute poll. Instead each run enqueues the next OneTimeWorkRequest with
// an initial delay inside 5 to 10 minutes.
//
// Limits to be honest about:
// - WorkManager is best-effort. Doze, App Standby buckets and OEM battery savers can
//   delay a run well past 10 minutes, especially overnight.
// - Exact alarms (AlarmManager.setExactAndAllowWhileIdle) are restricted on newer
//   Android versions and are not appropriate for routine health sync.
// - Readings only appear in Health Connect after the watch or vendor app writes them
//   there, so the end-to-end delay is usually longer than the poll interval.
// - A 15 minute PeriodicWorkRequest is kept as a watchdog so the chain restarts if
//   the process was killed before it could enqueue the next run.

package com.medistory.watchconnection

import android.content.Context
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit
import kotlin.random.Random

object HealthConnectSyncScheduler {
    const val MIN_POLL_MINUTES = 5L
    const val MAX_POLL_MINUTES = 10L
    const val DEFAULT_POLL_MINUTES = 7L

    private const val CHAIN_WORK = "medistory_hc_sync_next"
    private const val NOW_WORK = "medistory_hc_sync_now"
    private const val WATCHDOG_WORK = "medistory_hc_sync_watchdog"

    private val networkRequired = Constraints.Builder()
        .setRequiredNetworkType(NetworkType.CONNECTED)
        .build()

    /** Call after the patient grants Health Connect permission and the connection is recorded. */
    fun start(context: Context) {
        syncNow(context)
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            WATCHDOG_WORK,
            ExistingPeriodicWorkPolicy.KEEP,
            PeriodicWorkRequestBuilder<HealthConnectSyncWorker>(15, TimeUnit.MINUTES)
                .setConstraints(networkRequired)
                .build(),
        )
    }

    /** Immediate sync, e.g. when the app opens or the patient taps "Sync now". */
    fun syncNow(context: Context) {
        WorkManager.getInstance(context).enqueueUniqueWork(
            NOW_WORK,
            ExistingWorkPolicy.KEEP,
            OneTimeWorkRequestBuilder<HealthConnectSyncWorker>()
                .setConstraints(networkRequired)
                .build(),
        )
    }

    /** Enqueue the next poll after a delay chosen uniformly between 5 and 10 minutes. */
    fun scheduleNext(context: Context, preferredMinutes: Long = DEFAULT_POLL_MINUTES) {
        val delayMinutes = if (preferredMinutes in MIN_POLL_MINUTES..MAX_POLL_MINUTES) {
            preferredMinutes
        } else {
            Random.nextLong(MIN_POLL_MINUTES, MAX_POLL_MINUTES + 1)
        }
        WorkManager.getInstance(context).enqueueUniqueWork(
            CHAIN_WORK,
            ExistingWorkPolicy.REPLACE,
            OneTimeWorkRequestBuilder<HealthConnectSyncWorker>()
                .setInitialDelay(delayMinutes, TimeUnit.MINUTES)
                .setConstraints(networkRequired)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 1, TimeUnit.MINUTES)
                .build(),
        )
    }

    /** Call when the patient revokes consent or signs out. */
    fun stop(context: Context) {
        val wm = WorkManager.getInstance(context)
        wm.cancelUniqueWork(CHAIN_WORK)
        wm.cancelUniqueWork(NOW_WORK)
        wm.cancelUniqueWork(WATCHDOG_WORK)
        SyncStateStore(context).clear()
    }
}
