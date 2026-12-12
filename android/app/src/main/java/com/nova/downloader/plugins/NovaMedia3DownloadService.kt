package com.nova.downloader.plugins

import android.app.Notification
import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadNotificationHelper
import androidx.media3.exoplayer.offline.DownloadService
import androidx.media3.exoplayer.scheduler.Scheduler
import com.nova.downloader.R
import java.io.File
import java.util.concurrent.Executors

@OptIn(UnstableApi::class)
class NovaMedia3DownloadService : DownloadService(
    FOREGROUND_NOTIFICATION_ID,
    DEFAULT_FOREGROUND_NOTIFICATION_UPDATE_INTERVAL,
    DOWNLOAD_NOTIFICATION_CHANNEL_ID,
    R.string.app_name,
    0
) {
    companion object {
        private const val FOREGROUND_NOTIFICATION_ID = 4101
        private const val DOWNLOAD_NOTIFICATION_CHANNEL_ID = "nova_media3_downloads"

        @Volatile
        private var downloadManagerInstance: DownloadManager? = null

        @Volatile
        private var downloadCacheInstance: SimpleCache? = null

        @Synchronized
        fun getSharedDownloadManager(context: Context): DownloadManager {
            downloadManagerInstance?.let { return it }
            val appContext = context.applicationContext
            val databaseProvider = StandaloneDatabaseProvider(appContext)
            val cacheDir = File(appContext.filesDir, "nova_media3_downloads")
            val cache = downloadCacheInstance ?: SimpleCache(
                cacheDir,
                NoOpCacheEvictor(),
                databaseProvider
            ).also { downloadCacheInstance = it }

            val dataSourceFactory = DefaultHttpDataSource.Factory()
                .setUserAgent("NOVA-Media-Downloader/1.0 (Android)")

            return DownloadManager(
                appContext,
                databaseProvider,
                cache,
                dataSourceFactory,
                Executors.newFixedThreadPool(4)
            ).also { downloadManagerInstance = it }
        }
    }

    private val notificationHelper by lazy {
        DownloadNotificationHelper(this, DOWNLOAD_NOTIFICATION_CHANNEL_ID)
    }

    override fun getDownloadManager(): DownloadManager = getSharedDownloadManager(this)

    override fun getScheduler(): Scheduler? = null

    override fun getForegroundNotification(
        downloads: MutableList<Download>,
        notMetRequirements: Int
    ): Notification {
        return notificationHelper.buildProgressNotification(
            this,
            android.R.drawable.stat_sys_download,
            null,
            null,
            downloads,
            notMetRequirements
        )
    }
}
