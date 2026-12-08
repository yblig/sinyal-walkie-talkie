package com.yblig.sinyal;

import android.os.Bundle;
import android.view.KeyEvent;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final boolean IMMERSIVE = false;
    private static final boolean KEEP_AWAKE = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WifiScanPlugin.class);
        registerPlugin(KeepAlivePlugin.class);
        super.onCreate(savedInstanceState);
        if (KEEP_AWAKE) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (IMMERSIVE) hideSystemBars();
    }

    /** Volume-up key as a hardware push-to-talk button (when enabled in Sinyal settings). */
    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (KeepAlivePlugin.volumePtt && event.getKeyCode() == KeyEvent.KEYCODE_VOLUME_UP && getBridge() != null) {
            if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
                getBridge().triggerWindowJSEvent("volptt", "{ \"down\": true }");
            } else if (event.getAction() == KeyEvent.ACTION_UP) {
                getBridge().triggerWindowJSEvent("volptt", "{ \"down\": false }");
            }
            return true;
        }
        return super.dispatchKeyEvent(event);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && IMMERSIVE) hideSystemBars();
    }

    private void hideSystemBars() {
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
}
