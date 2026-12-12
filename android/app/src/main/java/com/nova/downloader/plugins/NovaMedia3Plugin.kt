package com.nova.downloader.plugins

import android.content.Intent
import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.DownloadService
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "NovaMedia3")
class NovaMedia3Plugin : Plugin() {

    @PluginMethod
    fun playMedia(call: PluginCall) {
        val uriString = call.getString("uri") ?: return call.reject("Missing media uri")
        val mimeType = call.getString("mimeType") ?: "video/*"

        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(Uri.parse(uriString), mimeType)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        activity.startActivity(Intent.createChooser(intent, "Play with"))
        call.resolve()
    }

    @PluginMethod
    fun downloadAdaptiveStream(call: PluginCall) {
        val id = call.getString("id") ?: return call.reject("Missing stream id")
        val uriString = call.getString("uri") ?: return call.reject("Missing manifest uri")
        val mimeType = call.getString("mimeType")

        val request = DownloadRequest.Builder(id, Uri.parse(uriString))
            .apply {
                if (!mimeType.isNullOrBlank()) {
                    setMimeType(mimeType)
                }
            }
            .build()

        DownloadService.sendAddDownload(
            context,
            NovaMedia3DownloadService::class.java,
            request,
            false
        )

        call.resolve(JSObject().put("id", id))
    }
}
