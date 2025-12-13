package com.nico07.controlfallasmobile.mobile_flutter

import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // Habilitar tasa de refresco alta en dispositivos Android 11+ (API 30+)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // Configurar para usar la tasa de refresco máxima disponible
            window?.attributes?.preferredDisplayModeId = 0 // 0 = modo por defecto del sistema (generalmente la tasa máxima)

            // Para dispositivos con múltiples modos de display, iterar y seleccionar el de mayor refresh rate
            val display = window?.windowManager?.defaultDisplay
            val supportedModes = display?.supportedModes

            if (supportedModes != null && supportedModes.isNotEmpty()) {
                // Encontrar el modo con la tasa de refresco más alta
                val maxRefreshRateMode = supportedModes.maxByOrNull { it.refreshRate }

                if (maxRefreshRateMode != null) {
                    val layoutParams = window?.attributes
                    layoutParams?.preferredDisplayModeId = maxRefreshRateMode.modeId
                    window?.attributes = layoutParams
                }
            }
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            // Para Android 6.0 (API 23) - Android 10 (API 29)
            // Usar el parámetro preferredRefreshRate
            val display = window?.windowManager?.defaultDisplay
            val supportedModes = display?.supportedModes

            if (supportedModes != null && supportedModes.isNotEmpty()) {
                val maxRefreshRate = supportedModes.maxByOrNull { it.refreshRate }?.refreshRate

                if (maxRefreshRate != null) {
                    val layoutParams = window?.attributes
                    layoutParams?.preferredRefreshRate = maxRefreshRate
                    window?.attributes = layoutParams
                }
            }
        }
    }
}
