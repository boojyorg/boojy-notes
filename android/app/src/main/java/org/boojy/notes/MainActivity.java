package org.boojy.notes;

import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    /**
     * The longest the launch screen stays up for a page that has not said it
     * is drawn: a page that failed to start must still be seen. Long enough
     * that a slow phone's start, which does say so, never meets it.
     */
    private static final long LAUNCH_SCREEN_MS = 5000;

    private boolean shown = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The launch screen stays until the page has drawn its first screen
        // (StartPlugin): else it goes at the web view's first frame, a blank
        // page, and the app's own screen comes after.
        SplashScreen launch = SplashScreen.installSplashScreen(this);
        long began = SystemClock.uptimeMillis();
        // The app's own plugins are registered before the bridge starts.
        registerPlugin(HoldFeelPlugin.class);
        registerPlugin(SelectWordPlugin.class);
        registerPlugin(FolderAccessPlugin.class);
        registerPlugin(StartPlugin.class);
        super.onCreate(savedInstanceState);
        // Asked for after the bridge has set the app's theme: the condition
        // reaches for the content view, which the launch theme cannot make.
        launch.setKeepOnScreenCondition(() -> !shown && SystemClock.uptimeMillis() - began < LAUNCH_SCREEN_MS);
        // The condition is asked only before a draw, and nothing draws while it holds.
        content().postDelayed(() -> content().invalidate(), LAUNCH_SCREEN_MS);
    }

    /** The page's first screen is drawn: the launch screen goes at the next frame. */
    void shown() {
        shown = true;
        content().invalidate();
    }

    private View content() {
        return findViewById(android.R.id.content);
    }
}
