package cn.xingjian.local;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.widget.RemoteViews;

import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;

import java.util.Collections;
import java.util.concurrent.atomic.AtomicInteger;

/** One explicit tap opens the product at the provider. The optional comparison
 * strip belongs to the browser UI, not the page, and has no access to its DOM. */
final class BookingBrowser {
    private BookingBrowser(){}
    private static final AtomicInteger SERIAL=new AtomicInteger();
    static boolean open(Activity owner,WebFares.Detail d){
        if(d==null||d.selection.isEmpty()||!WebFares.current(d.at,System.currentTimeMillis()))return false;
        String address=ProductPage.destination(d);
        if(address==null)return false;
        try{
            String browser=CustomTabsClient.getPackageName(owner, Collections.emptyList());
            if(browser==null)return false;
            // No mutable URL, callback, browser state, price handle or account
            // information can enter the package via the action on the strip.
            Intent note=new Intent(owner,SelectionActivity.class)
                    .putExtra("title",d.title).putExtra("issued",d.at).putExtra("when",d.selection);
            PendingIntent read=PendingIntent.getActivity(owner,SERIAL.incrementAndGet(),note,
                    PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_CANCEL_CURRENT);
            RemoteViews strip=new RemoteViews(owner.getPackageName(),R.layout.booking_strip);
            strip.setTextViewText(R.id.booking_conditions,d.selection);
            CustomTabsIntent tab=new CustomTabsIntent.Builder()
                    .setShowTitle(true).setShareState(CustomTabsIntent.SHARE_STATE_OFF)
                    .setColorScheme(CustomTabsIntent.COLOR_SCHEME_LIGHT)
                    .setDefaultColorSchemeParams(new CustomTabColorSchemeParams.Builder()
                            .setToolbarColor(Color.WHITE).setSecondaryToolbarColor(Color.WHITE).build())
                    .setSecondaryToolbarViews(strip,new int[]{R.id.booking_strip},read)
                    .build();
            tab.intent.setPackage(browser);
            tab.launchUrl(owner,Uri.parse(address));
            return true;
        }catch(RuntimeException unavailable){return false;}
    }
}
