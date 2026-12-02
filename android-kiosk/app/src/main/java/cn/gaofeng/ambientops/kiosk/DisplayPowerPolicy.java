package cn.gaofeng.ambientops.kiosk;

import android.view.WindowManager;

final class DisplayPowerPolicy {
    static final float MIN_SCREEN_BRIGHTNESS = 0.06f;
    static final float MAX_SCREEN_BRIGHTNESS = 1.0f;

    private DisplayPowerPolicy() {}

    static int windowFlags() {
        return WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS
            | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED;
    }

    static float clampScreenBrightness(float requested, float fallback) {
        if (!Float.isFinite(requested) || requested < 0.0f) {
            return Math.max(MIN_SCREEN_BRIGHTNESS, Math.min(MAX_SCREEN_BRIGHTNESS, fallback));
        }
        return Math.max(MIN_SCREEN_BRIGHTNESS, Math.min(MAX_SCREEN_BRIGHTNESS, requested));
    }
}
