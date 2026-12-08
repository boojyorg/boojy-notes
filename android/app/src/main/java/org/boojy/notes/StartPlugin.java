package org.boojy.notes;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The page says its first screen is drawn (src/phone/startShown.ts), and
 * MainActivity lets go of the launch screen it kept up meanwhile.
 */
@CapacitorPlugin(name = "Start")
public class StartPlugin extends Plugin {
    @PluginMethod
    public void shown(PluginCall call) {
        getActivity()
            .runOnUiThread(() -> {
                ((MainActivity) getActivity()).shown();
                call.resolve();
            });
    }
}
