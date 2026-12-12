package com.nova.downloader.plugins

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.documentfile.provider.DocumentFile
import androidx.work.Worker
import androidx.work.WorkerParameters
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.io.OutputStream
import java.util.concurrent.TimeUnit

class NovaDownloadWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : Worker(appContext, workerParams) {

    private val client = OkHttpClient.Builder()
        .followRedirects(true)
        .followSslRedirects(true)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(60, TimeUnit.SECONDS)
        .build()

    override fun doWork(): Result {
        val url = inputData.getString("url") ?: return Result.failure()
        val fileName = inputData.getString("fileName") ?: "nova_download"
        val mimeType = inputData.getString("mimeType") ?: "application/octet-stream"
        val treeUriStr = inputData.getString("treeUri")

        val request = Request.Builder()
            .url(url)
            .header("User-Agent", "NOVA-Media-Downloader/1.0 (Android)")
            .build()

        return try {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) {
                    return if (response.code in 500..599) Result.retry() else Result.failure()
                }
                val body = response.body ?: return Result.failure()
                openDestinationStream(fileName, mimeType, treeUriStr)?.use { output ->
                    body.byteStream().use { input ->
                        input.copyTo(output, bufferSize = 32 * 1024)
                    }
                } ?: return Result.failure()
                Result.success()
            }
        } catch (_: Exception) {
            if (runAttemptCount < 3) Result.retry() else Result.failure()
        }
    }

    private fun openDestinationStream(
        fileName: String,
        mimeType: String,
        treeUriStr: String?
    ): OutputStream? {
        if (!treeUriStr.isNullOrBlank()) {
            val treeUri = Uri.parse(treeUriStr)
            val treeDoc = DocumentFile.fromTreeUri(applicationContext, treeUri)
            val targetDoc = treeDoc?.createFile(mimeType, fileName)
            if (targetDoc != null) {
                return applicationContext.contentResolver.openOutputStream(targetDoc.uri)
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
                put(MediaStore.MediaColumns.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/NOVA")
            }
            val collection = when {
                mimeType.startsWith("video/") -> MediaStore.Video.Media.EXTERNAL_CONTENT_URI
                mimeType.startsWith("audio/") -> MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
                mimeType.startsWith("image/") -> MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                else -> MediaStore.Downloads.EXTERNAL_CONTENT_URI
            }
            val uri = applicationContext.contentResolver.insert(collection, values) ?: return null
            return applicationContext.contentResolver.openOutputStream(uri)
        }

        val dir = applicationContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
            ?: applicationContext.filesDir
        val outFile = File(dir, fileName)
        return FileOutputStream(outFile)
    }
}
