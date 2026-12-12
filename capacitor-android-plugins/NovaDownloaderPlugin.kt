package com.nova.downloader.plugins

import androidx.work.Constraints
import androidx.work.Data
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.net.ProtocolException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLHandshakeException

@CapacitorPlugin(name = "NovaDownloader")
class NovaDownloaderPlugin : Plugin() {

    companion object {
        private const val MAX_REDIRECTS = 5
        private const val MAX_HTML_SNIPPET_BYTES = 256 * 1024
        private const val USER_AGENT = "NOVA-Media-Inspector/1.0 (Android)"
    }

    private val httpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .followRedirects(false)
            .followSslRedirects(false)
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            .callTimeout(30, TimeUnit.SECONDS)
            .build()
    }

    @PluginMethod
    fun inspectUrl(call: PluginCall) {
        val rawUrl = call.getString("url")?.trim()
        if (rawUrl.isNullOrEmpty()) {
            call.reject("INVALID_URL", "URL is required.")
            return
        }

        if (!rawUrl.startsWith("http://", ignoreCase = true) &&
            !rawUrl.startsWith("https://", ignoreCase = true)
        ) {
            call.reject("UNSUPPORTED_SCHEME", "Only http:// and https:// URLs are supported.")
            return
        }

        bridge.execute {
            try {
                val result = performInspection(rawUrl)
                call.resolve(result)
            } catch (e: SocketTimeoutException) {
                call.resolve(
                    buildErrorResult(
                        rawUrl,
                        "TIMEOUT",
                        "The server took too long to respond. Try again when the network is stable."
                    )
                )
            } catch (e: UnknownHostException) {
                call.resolve(
                    buildErrorResult(
                        rawUrl,
                        "NETWORK_UNAVAILABLE",
                        "Unable to reach the domain. Check your internet connection or verify the URL."
                    )
                )
            } catch (e: SSLHandshakeException) {
                call.resolve(
                    buildErrorResult(
                        rawUrl,
                        "SSL_ERROR",
                        "Secure SSL/TLS connection could not be verified for this host."
                    )
                )
            } catch (e: ProtocolException) {
                call.resolve(
                    buildErrorResult(
                        rawUrl,
                        "TOO_MANY_REDIRECTS",
                        e.message ?: "Too many redirects while inspecting this URL."
                    )
                )
            } catch (e: IOException) {
                call.resolve(
                    buildErrorResult(
                        rawUrl,
                        "NETWORK_ERROR",
                        "Network error while inspecting URL: ${e.message ?: "connection failed"}."
                    )
                )
            } catch (e: Exception) {
                call.resolve(
                    buildErrorResult(
                        rawUrl,
                        "INSPECTION_FAILED",
                        "Unable to inspect this URL safely."
                    )
                )
            }
        }
    }

    private fun performInspection(initialUrl: String): JSObject {
        val headResponse = executeWithSafeRedirects(initialUrl, method = "HEAD")
        headResponse.use { head ->
            val shouldFallbackToRangeGet = head.code == 405 || head.code == 501 ||
                (head.isSuccessful && head.header("Content-Type").isNullOrBlank())

            if (shouldFallbackToRangeGet) {
                val rangeResponse = executeWithSafeRedirects(
                    head.request.url.toString(),
                    method = "GET",
                    rangeHeader = "bytes=0-0"
                )
                rangeResponse.use { ranged ->
                    return buildStructuredResult(initialUrl, ranged, allowHtmlRead = true)
                }
            }

            return buildStructuredResult(initialUrl, head, allowHtmlRead = true)
        }
    }

    private fun executeWithSafeRedirects(
        startUrl: String,
        method: String,
        rangeHeader: String? = null
    ): Response {
        var currentUrl = startUrl
        var redirects = 0

        while (true) {
            val builder = Request.Builder()
                .url(currentUrl)
                .header("User-Agent", USER_AGENT)

            if (method == "HEAD") {
                builder.head()
            } else {
                builder.get()
            }
            if (rangeHeader != null) {
                builder.header("Range", rangeHeader)
            }

            val response = httpClient.newCall(builder.build()).execute()
            if (response.isRedirect) {
                val location = response.header("Location")
                val nextUrl = if (!location.isNullOrBlank()) {
                    response.request.url.resolve(location)
                } else {
                    null
                }
                response.close()

                if (nextUrl == null) {
                    throw ProtocolException("Redirect response missing valid Location header.")
                }
                val scheme = nextUrl.scheme.lowercase()
                if (scheme != "http" && scheme != "https") {
                    throw ProtocolException("Blocked redirect to unsupported URI scheme.")
                }
                redirects += 1
                if (redirects > MAX_REDIRECTS) {
                    throw ProtocolException("Exceeded maximum permitted redirects ($MAX_REDIRECTS).")
                }
                currentUrl = nextUrl.toString()
                continue
            }

            return response
        }
    }

    private fun buildStructuredResult(
        initialUrl: String,
        response: Response,
        allowHtmlRead: Boolean
    ): JSObject {
        val finalUrl = response.request.url.toString()
        val redirected = finalUrl != initialUrl
        val statusCode = response.code
        val rawContentType = response.header("Content-Type")
        val mimeType = rawContentType?.substringBefore(';')?.trim()?.lowercase()
        val contentLength = parseContentLength(response)
        val acceptRangesHeader = response.header("Accept-Ranges")
        val acceptRanges = statusCode == 206 ||
            acceptRangesHeader?.equals("bytes", ignoreCase = true) == true
        val contentDisposition = response.header("Content-Disposition")

        val isHtml = mimeType?.contains("text/html") == true ||
            mimeType?.contains("application/xhtml") == true
        val isManifest = mimeType?.contains("mpegurl") == true ||
            mimeType?.contains("dash+xml") == true ||
            finalUrl.lowercase().substringBefore('?').endsWith(".m3u8") ||
            finalUrl.lowercase().substringBefore('?').endsWith(".mpd")

        val isDirectMedia = (response.isSuccessful || statusCode == 206) &&
            !isHtml &&
            !isManifest &&
            isDirectMediaMimeOrBinary(mimeType)

        val redirectedToLogin = finalUrl.contains("/accounts/login", ignoreCase = true) ||
            finalUrl.contains("/login", ignoreCase = true)
        val requiresAuth = statusCode == 401 || statusCode == 403 || redirectedToLogin

        val out = JSObject().apply {
            put("ok", true)
            put("statusCode", statusCode)
            put("finalUrl", finalUrl)
            put("redirected", redirected)
            put("mimeType", mimeType)
            put("contentLength", contentLength)
            put("acceptRanges", acceptRanges)
            put("acceptRangesHeader", acceptRangesHeader)
            put("contentDisposition", contentDisposition)
            put("isDirectMedia", isDirectMedia)
            put("isHtml", isHtml)
            put("isManifest", isManifest)
            put("requiresAuth", requiresAuth)
        }

        if (allowHtmlRead && isHtml && (response.isSuccessful || statusCode == 206)) {
            val htmlText = readBoundedBody(finalUrl)
            if (!htmlText.isNullOrBlank()) {
                out.put("htmlSnippet", htmlText)
                out.put("pageMetadata", extractMinimalPublicMeta(htmlText))
            }
        } else if (allowHtmlRead && isManifest && (response.isSuccessful || statusCode == 206)) {
            val manifestText = readBoundedBody(finalUrl)
            if (!manifestText.isNullOrBlank()) {
                out.put("manifestSnippet", manifestText)
            }
        }

        return out
    }

    private fun parseContentLength(response: Response): Long? {
        val contentRange = response.header("Content-Range")
        if (!contentRange.isNullOrBlank()) {
            val match = Regex("""bytes\s+\d+-\d+/(\d+)""", RegexOption.IGNORE_CASE)
                .find(contentRange)
            val total = match?.groupValues?.getOrNull(1)?.toLongOrNull()
            if (total != null && total > 0) return total
        }
        val length = response.header("Content-Length")?.toLongOrNull()
        return if (length != null && length >= 0 && response.code != 206) length else null
    }

    private fun isDirectMediaMimeOrBinary(mimeType: String?): Boolean {
        if (mimeType.isNullOrBlank()) return false
        return mimeType.startsWith("video/") ||
            mimeType.startsWith("audio/") ||
            mimeType.startsWith("image/") ||
            mimeType == "application/pdf" ||
            mimeType == "application/zip" ||
            mimeType == "application/x-zip-compressed" ||
            mimeType == "application/octet-stream"
    }

    private fun readBoundedBody(url: String): String? {
        return try {
            executeWithSafeRedirects(url, method = "GET").use { res ->
                if (!res.isSuccessful) return null
                val body = res.body ?: return null
                val source = body.source()
                source.request(MAX_HTML_SNIPPET_BYTES.toLong())
                val bytes = source.buffer.clone().readByteArray(
                    minOf(source.buffer.size, MAX_HTML_SNIPPET_BYTES.toLong())
                )
                String(bytes, Charsets.UTF_8)
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun extractMinimalPublicMeta(html: String): JSObject {
        fun findMeta(property: String): String? {
            val pattern = Regex(
                """<meta[^>]+(?:property|name)=["']$property["'][^>]+content=["']([^"']+)["']""",
                RegexOption.IGNORE_CASE
            )
            return pattern.find(html)?.groupValues?.getOrNull(1)?.trim()
        }

        val title = findMeta("og:title")
            ?: Regex("""<title[^>]*>([^<]+)</title>""", RegexOption.IGNORE_CASE)
                .find(html)?.groupValues?.getOrNull(1)?.trim()

        return JSObject().apply {
            put("title", title)
            put("description", findMeta("og:description") ?: findMeta("description"))
            put("ogType", findMeta("og:type"))
            put("ogImage", findMeta("og:image"))
            put("ogVideo", findMeta("og:video:secure_url") ?: findMeta("og:video:url") ?: findMeta("og:video"))
            put("ogVideoType", findMeta("og:video:type"))
            put("ogAudio", findMeta("og:audio:secure_url") ?: findMeta("og:audio"))
        }
    }

    private fun buildErrorResult(url: String, code: String, message: String): JSObject {
        return JSObject().apply {
            put("ok", false)
            put("finalUrl", url)
            put("redirected", false)
            put("errorCode", code)
            put("errorMessage", message)
            put("isDirectMedia", false)
        }
    }

    @PluginMethod
    fun enqueueDownload(call: PluginCall) {
        val taskId = call.getString("id") ?: return call.reject("Missing task id")
        val url = call.getString("url") ?: return call.reject("Missing url")
        val fileName = call.getString("fileName") ?: "nova_download"
        val mimeType = call.getString("mimeType") ?: "application/octet-stream"
        val treeUri = call.getString("treeUri")
        val wifiOnly = call.getBoolean("wifiOnly", false) ?: false
        val notificationsEnabled = call.getBoolean("notificationsEnabled", true) ?: true

        val constraints = Constraints.Builder()
            .setRequiredNetworkType(if (wifiOnly) NetworkType.UNMETERED else NetworkType.CONNECTED)
            .build()

        val inputData = Data.Builder()
            .putString("taskId", taskId)
            .putString("url", url)
            .putString("fileName", fileName)
            .putString("mimeType", mimeType)
            .putString("treeUri", treeUri)
            .putBoolean("notificationsEnabled", notificationsEnabled)
            .build()

        val workRequest = OneTimeWorkRequestBuilder<NovaDownloadWorker>()
            .setConstraints(constraints)
            .setInputData(inputData)
            .addTag("nova_download_$taskId")
            .build()

        WorkManager.getInstance(context).enqueueUniqueWork(
            "nova_dl_$taskId",
            ExistingWorkPolicy.KEEP,
            workRequest
        )

        call.resolve(JSObject().put("taskId", taskId))
    }

    @PluginMethod
    fun cancelDownload(call: PluginCall) {
        val taskId = call.getString("id") ?: return call.reject("Missing task id")
        WorkManager.getInstance(context).cancelUniqueWork("nova_dl_$taskId")
        call.resolve()
    }
}
