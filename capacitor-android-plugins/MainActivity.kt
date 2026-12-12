package com.nova.downloader

import android.content.Intent
import android.os.Bundle
import com.getcapacitor.BridgeActivity
import com.nova.downloader.plugins.NovaDownloaderPlugin
import com.nova.downloader.plugins.NovaMedia3Plugin
import com.nova.downloader.plugins.NovaStoragePlugin

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(NovaDownloaderPlugin::class.java)
        registerPlugin(NovaStoragePlugin::class.java)
        registerPlugin(NovaMedia3Plugin::class.java)
        super.onCreate(savedInstanceState)
        captureShareIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        captureShareIntent(intent)
    }

    private fun captureShareIntent(intent: Intent?) {
        if (intent?.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            val sharedText = intent.getStringExtra(Intent.EXTRA_TEXT) ?: return
            // Store or forward shared URL to NovaShare plugin if wired
            intent.putExtra("nova_shared_url", sharedText)
        }
    }
}
