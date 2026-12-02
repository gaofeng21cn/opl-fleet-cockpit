package cn.gaofeng.ambientops.kiosk;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotEquals;

import android.view.WindowManager;
import org.junit.Test;

public final class DisplayPowerPolicyTest {
    @Test
    public void keepsVisibleKioskAwakeWithoutWakingSleepingDevice() {
        int flags = DisplayPowerPolicy.windowFlags();

        assertNotEquals(0, flags & WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        assertNotEquals(0, flags & WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED);
        assertEquals(0, flags & WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        assertEquals(0, flags & WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD);
    }

    @Test
    public void clampsRequestedScreenBrightnessWithinSafeVisibleBounds() {
        assertEquals(0.5f, DisplayPowerPolicy.clampScreenBrightness(Float.NaN, 0.5f), 0.001f);
        assertEquals(0.5f, DisplayPowerPolicy.clampScreenBrightness(-0.2f, 0.5f), 0.001f);
        assertEquals(0.06f, DisplayPowerPolicy.clampScreenBrightness(0.0f, 0.5f), 0.001f);
        assertEquals(0.12f, DisplayPowerPolicy.clampScreenBrightness(0.12f, 0.5f), 0.001f);
        assertEquals(0.68f, DisplayPowerPolicy.clampScreenBrightness(0.68f, 0.5f), 0.001f);
        assertEquals(1.0f, DisplayPowerPolicy.clampScreenBrightness(2.5f, 0.5f), 0.001f);
    }
}
