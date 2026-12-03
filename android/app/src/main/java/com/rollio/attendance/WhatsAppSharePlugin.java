package com.rollio.attendance;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.List;

@CapacitorPlugin(name = "WhatsAppShare")
public class WhatsAppSharePlugin extends Plugin {

    private static final String WHATSAPP_PACKAGE = "com.whatsapp";
    private static final String WHATSAPP_BUSINESS_PACKAGE = "com.whatsapp.w4b";

    private boolean isPackageInstalled(PackageManager pm, String packageName) {
        try {
            pm.getPackageInfo(packageName, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    @PluginMethod
    public void shareToWhatsApp(PluginCall call) {
        String text = call.getString("text");
        if (text == null || text.isEmpty()) {
            call.reject("Attendance text is required");
            return;
        }

        PackageManager pm = getContext().getPackageManager();
        boolean hasWhatsApp = isPackageInstalled(pm, WHATSAPP_PACKAGE);
        boolean hasWhatsAppBusiness = isPackageInstalled(pm, WHATSAPP_BUSINESS_PACKAGE);

        if (!hasWhatsApp && !hasWhatsAppBusiness) {
            JSObject result = new JSObject();
            result.put("launched", false);
            result.put("reason", "not_installed");
            call.resolve(result);
            return;
        }

        try {
            if (hasWhatsApp && hasWhatsAppBusiness) {
                Intent primary = new Intent(Intent.ACTION_SEND);
                primary.setType("text/plain");
                primary.putExtra(Intent.EXTRA_TEXT, text);
                primary.setPackage(WHATSAPP_PACKAGE);

                Intent business = new Intent(Intent.ACTION_SEND);
                business.setType("text/plain");
                business.putExtra(Intent.EXTRA_TEXT, text);
                business.setPackage(WHATSAPP_BUSINESS_PACKAGE);

                List<Intent> extras = new ArrayList<>();
                extras.add(business);

                Intent chooser = Intent.createChooser(primary, "Share to WhatsApp");
                chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, extras.toArray(new Intent[0]));
                getActivity().startActivity(chooser);

                JSObject result = new JSObject();
                result.put("launched", true);
                result.put("targetApp", "chooser");
                call.resolve(result);
                return;
            }

            String targetPkg = hasWhatsApp ? WHATSAPP_PACKAGE : WHATSAPP_BUSINESS_PACKAGE;
            Intent intent = new Intent(Intent.ACTION_SEND);
            intent.setType("text/plain");
            intent.putExtra(Intent.EXTRA_TEXT, text);
            intent.setPackage(targetPkg);
            getActivity().startActivity(intent);

            JSObject result = new JSObject();
            result.put("launched", true);
            result.put("targetApp", hasWhatsApp ? "whatsapp" : "whatsapp_business");
            call.resolve(result);
        } catch (ActivityNotFoundException ex) {
            JSObject result = new JSObject();
            result.put("launched", false);
            result.put("reason", "unavailable");
            call.resolve(result);
        }
    }
}
