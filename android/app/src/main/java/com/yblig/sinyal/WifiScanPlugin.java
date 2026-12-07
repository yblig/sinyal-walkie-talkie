package com.yblig.sinyal;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.net.wifi.ScanResult;
import android.net.wifi.WifiManager;
import android.os.Handler;
import android.os.Looper;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.List;

/**
 * Wi-Fi scan for room-level indoor positioning (RSSI fingerprints).
 * JS: WifiScan.scan({ fresh: true }) -> { results: [{bssid, ssid, level, freq}], fresh, wifiOn }
 * Android throttles foreground scans to ~4 per 2 minutes; when throttled we return the
 * latest cached results with fresh=false.
 */
@CapacitorPlugin(name = "WifiScan")
public class WifiScanPlugin extends Plugin {

    @PluginMethod
    public void scan(final PluginCall call) {
        final Context ctx = getContext();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            call.reject("NO_PERMISSION");
            return;
        }
        final WifiManager wm = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm == null) {
            call.reject("NO_WIFI");
            return;
        }
        Boolean freshArg = call.getBoolean("fresh", true);
        if (freshArg == null || !freshArg) {
            call.resolve(results(wm, false));
            return;
        }
        final boolean[] done = { false };
        final BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                if (done[0]) return;
                done[0] = true;
                try { ctx.unregisterReceiver(this); } catch (Exception ignored) { }
                boolean ok = intent.getBooleanExtra(WifiManager.EXTRA_RESULTS_UPDATED, true);
                call.resolve(results(wm, ok));
            }
        };
        ContextCompat.registerReceiver(ctx, receiver, new IntentFilter(WifiManager.SCAN_RESULTS_AVAILABLE_ACTION), ContextCompat.RECEIVER_EXPORTED);
        boolean started = false;
        try { started = wm.startScan(); } catch (Exception ignored) { }
        if (!started) {
            done[0] = true;
            try { ctx.unregisterReceiver(receiver); } catch (Exception ignored) { }
            call.resolve(results(wm, false));
            return;
        }
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
            @Override
            public void run() {
                if (done[0]) return;
                done[0] = true;
                try { ctx.unregisterReceiver(receiver); } catch (Exception ignored) { }
                call.resolve(results(wm, false));
            }
        }, 6000);
    }

    @SuppressWarnings("deprecation")
    private JSObject results(WifiManager wm, boolean fresh) {
        JSArray arr = new JSArray();
        List<ScanResult> list = null;
        try { list = wm.getScanResults(); } catch (SecurityException ignored) { }
        if (list != null) {
            for (ScanResult s : list) {
                JSObject o = new JSObject();
                o.put("bssid", s.BSSID == null ? "" : s.BSSID);
                o.put("ssid", s.SSID == null ? "" : s.SSID);
                o.put("level", s.level);
                o.put("freq", s.frequency);
                arr.put(o);
            }
        }
        JSObject ret = new JSObject();
        ret.put("results", arr);
        ret.put("fresh", fresh);
        ret.put("wifiOn", wm.isWifiEnabled());
        return ret;
    }
}
