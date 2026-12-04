package com.rollio.attendance;

import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    private static final String UPDATES_DIR = "updates";
    private static final String UPDATE_APK_NAME = "rollio-update.apk";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean cancelled = new AtomicBoolean(false);
    private final AtomicBoolean downloading = new AtomicBoolean(false);

    private boolean isApprovedUrl(String rawUrl) {
        try {
            Uri uri = Uri.parse(rawUrl);
            String scheme = uri.getScheme();
            String host = uri.getHost();
            if (scheme == null || host == null) return false;
            String lowerHost = host.toLowerCase(Locale.ROOT);
            if ("https".equalsIgnoreCase(scheme)) {
                return lowerHost.equals("github.com")
                    || lowerHost.equals("objects.githubusercontent.com")
                    || lowerHost.equals("release-assets.githubusercontent.com")
                    || lowerHost.equals("github-releases.githubusercontent.com")
                    || lowerHost.equals("raw.githubusercontent.com");
            }
            boolean isDebuggable =
                (getContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
            if (isDebuggable && "http".equalsIgnoreCase(scheme)) {
                return lowerHost.equals("127.0.0.1") || lowerHost.equals("10.0.2.2") || lowerHost.equals("localhost");
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private File getUpdateFile() {
        File dir = new File(getContext().getCacheDir(), UPDATES_DIR);
        if (!dir.exists()) {
            dir.mkdirs();
        }
        return new File(dir, UPDATE_APK_NAME);
    }

    private void cleanupOldUpdates() {
        File dir = new File(getContext().getCacheDir(), UPDATES_DIR);
        if (dir.exists() && dir.isDirectory()) {
            File[] files = dir.listFiles();
            if (files != null) {
                for (File f : files) {
                    f.delete();
                }
            }
        }
    }

    private Set<String> extractSigningCertDigests(PackageInfo info) throws Exception {
        Set<String> digests = new HashSet<>();
        if (info == null) return digests;

        Signature[] sigs = null;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            SigningInfo signingInfo = info.signingInfo;
            if (signingInfo != null) {
                sigs = signingInfo.hasMultipleSigners()
                    ? signingInfo.getApkContentsSigners()
                    : signingInfo.getSigningCertificateHistory();
            }
        } else {
            sigs = info.signatures;
        }

        if (sigs != null) {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            for (Signature sig : sigs) {
                byte[] hash = md.digest(sig.toByteArray());
                digests.add(toHex(hash));
                md.reset();
            }
        }
        return digests;
    }

    private String computeFileSha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) {
                digest.update(buf, 0, n);
            }
        }
        return toHex(digest.digest());
    }

    private String toHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.ROOT, "%02x", b));
        }
        return sb.toString();
    }

    private void verifyApkIntegrity(File apkFile, String expectedSha256, long expectedSizeBytes) throws Exception {
        if (!apkFile.exists() || apkFile.length() == 0) {
            throw new IllegalStateException("Downloaded APK file is missing or empty.");
        }
        if (expectedSizeBytes > 0 && apkFile.length() != expectedSizeBytes) {
            throw new IllegalStateException("Downloaded file size does not match release metadata.");
        }

        String actualSha256 = computeFileSha256(apkFile);
        if (!actualSha256.equalsIgnoreCase(expectedSha256)) {
            throw new IllegalStateException("APK SHA-256 checksum verification failed.");
        }

        PackageManager pm = getContext().getPackageManager();
        int archiveFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? PackageManager.GET_SIGNING_CERTIFICATES
            : PackageManager.GET_SIGNATURES;

        PackageInfo archiveInfo = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), archiveFlags);
        if (archiveInfo == null) {
            throw new IllegalStateException("Unable to inspect downloaded APK package.");
        }

        String currentPackage = getContext().getPackageName();
        if (!currentPackage.equals(archiveInfo.packageName)) {
            throw new IllegalStateException("Downloaded APK package ID mismatch.");
        }

        PackageInfo installedInfo = pm.getPackageInfo(currentPackage, archiveFlags);
        long installedCode = PackageInfoCompat.getLongVersionCode(installedInfo);
        long archiveCode = PackageInfoCompat.getLongVersionCode(archiveInfo);
        if (archiveCode <= installedCode) {
            throw new IllegalStateException("Update rejected: APK build versionCode is not newer than installed build.");
        }

        Set<String> installedCerts = extractSigningCertDigests(installedInfo);
        Set<String> archiveCerts = extractSigningCertDigests(archiveInfo);
        boolean certMatched = false;
        for (String c : archiveCerts) {
            if (installedCerts.contains(c)) {
                certMatched = true;
                break;
            }
        }
        if (!certMatched) {
            throw new IllegalStateException("APK signing certificate does not match the installed Rollio signing identity.");
        }
    }

    @PluginMethod
    public void downloadAndVerifyApk(PluginCall call) {
        String urlStr = call.getString("url");
        String expectedSha256 = call.getString("expectedSha256");
        long expectedSize = call.getLong("expectedSizeBytes", 0L);

        if (urlStr == null || !isApprovedUrl(urlStr)) {
            call.reject("APK download URL is not from an approved GitHub Releases source.");
            return;
        }
        if (expectedSha256 == null || !expectedSha256.matches("^[a-fA-F0-9]{64}$")) {
            call.reject("Missing or invalid expected SHA-256 checksum.");
            return;
        }
        if (!downloading.compareAndSet(false, true)) {
            call.reject("An update download is already in progress.");
            return;
        }

        cancelled.set(false);
        executor.execute(() -> {
            HttpURLConnection conn = null;
            File tempFile = getUpdateFile();
            try {
                cleanupOldUpdates();
                tempFile = getUpdateFile();

                URL currentUrl = new URL(urlStr);
                int redirects = 0;
                while (true) {
                    if (!isApprovedUrl(currentUrl.toString())) {
                        throw new SecurityException("Redirected APK URL is not an approved release host.");
                    }
                    conn = (HttpURLConnection) currentUrl.openConnection();
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(20000);
                    conn.setInstanceFollowRedirects(false);
                    int code = conn.getResponseCode();
                    if (code >= 300 && code < 400) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (location == null || ++redirects > 5) {
                            throw new IllegalStateException("Too many redirects while downloading APK.");
                        }
                        currentUrl = new URL(currentUrl, location);
                        continue;
                    }
                    if (code != HttpURLConnection.HTTP_OK) {
                        throw new IllegalStateException("Download failed with HTTP " + code);
                    }
                    break;
                }

                long totalBytes = conn.getContentLengthLong();
                if (totalBytes <= 0 && expectedSize > 0) {
                    totalBytes = expectedSize;
                }

                long downloadedBytes = 0;
                long lastEmitMs = 0;

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(tempFile)) {
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (cancelled.get()) {
                            throw new InterruptedException("Download cancelled");
                        }
                        out.write(buffer, 0, read);
                        downloadedBytes += read;

                        long now = System.currentTimeMillis();
                        if (now - lastEmitMs >= 120 || downloadedBytes == totalBytes) {
                            lastEmitMs = now;
                            JSObject progress = new JSObject();
                            progress.put("downloadedBytes", downloadedBytes);
                            progress.put("totalBytes", totalBytes > 0 ? totalBytes : expectedSize);
                            int pct = totalBytes > 0 ? (int) Math.min(100, (downloadedBytes * 100) / totalBytes) : 0;
                            progress.put("percent", pct);
                            notifyListeners("updateDownloadProgress", progress);
                        }
                    }
                    out.flush();
                }

                verifyApkIntegrity(tempFile, expectedSha256, expectedSize);

                JSObject res = new JSObject();
                res.put("verified", true);
                res.put("filePath", tempFile.getAbsolutePath());
                res.put("sizeBytes", tempFile.length());
                call.resolve(res);
            } catch (InterruptedException canceledEx) {
                if (tempFile.exists()) tempFile.delete();
                call.reject("Download canceled by user.");
            } catch (Exception ex) {
                if (tempFile.exists()) tempFile.delete();
                call.reject(ex.getMessage() != null ? ex.getMessage() : "APK download or verification failed.");
            } finally {
                if (conn != null) conn.disconnect();
                downloading.set(false);
            }
        });
    }

    @PluginMethod
    public void cancelDownload(PluginCall call) {
        cancelled.set(true);
        call.resolve();
    }

    @PluginMethod
    public void canRequestPackageInstalls(PluginCall call) {
        boolean allowed = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            allowed = getContext().getPackageManager().canRequestPackageInstalls();
        }
        JSObject res = new JSObject();
        res.put("allowed", allowed);
        call.resolve(res);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void installVerifiedApk(PluginCall call) {
        String expectedSha256 = call.getString("expectedSha256");
        long expectedSize = call.getLong("expectedSizeBytes", 0L);

        File apkFile = getUpdateFile();
        if (!apkFile.exists()) {
            call.reject("Verified APK file not found. Download the update again.");
            return;
        }
        if (expectedSha256 == null || !expectedSha256.matches("^[a-fA-F0-9]{64}$")) {
            call.reject("Expected SHA-256 checksum required before installation.");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !getContext().getPackageManager().canRequestPackageInstalls()) {
            call.reject("INSTALL_PERMISSION_REQUIRED");
            return;
        }

        try {
            verifyApkIntegrity(apkFile, expectedSha256, expectedSize);
            Uri contentUri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                apkFile
            );
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(contentUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(installIntent);

            JSObject res = new JSObject();
            res.put("installerOpened", true);
            call.resolve(res);
        } catch (Exception ex) {
            call.reject(ex.getMessage() != null ? ex.getMessage() : "Unable to launch Android installer.");
        }
    }

    @PluginMethod
    public void fetchJsonUrl(PluginCall call) {
        String rawUrl = call.getString("url");
        if (rawUrl == null || !isApprovedUrl(rawUrl)) {
            call.reject("Blocked unapproved update manifest URL.");
            return;
        }

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String currentUrl = rawUrl;
                int redirects = 0;
                while (true) {
                    if (!isApprovedUrl(currentUrl)) {
                        throw new SecurityException("Blocked redirect to unapproved host.");
                    }
                    URL parsed = new URL(currentUrl);
                    conn = (HttpURLConnection) parsed.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(10_000);
                    conn.setReadTimeout(10_000);
                    conn.setRequestProperty("Accept", "application/json");
                    conn.setRequestProperty("User-Agent", "Rollio-Android-Updater");

                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == 307
                        || code == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (location == null || redirects >= 5) {
                            throw new IllegalStateException("Too many redirects while checking update metadata.");
                        }
                        currentUrl = new URL(parsed, location).toString();
                        redirects++;
                        continue;
                    }

                    InputStream stream = code >= 200 && code < 400
                        ? conn.getInputStream()
                        : conn.getErrorStream();
                    StringBuilder sb = new StringBuilder();
                    if (stream != null) {
                        try (BufferedReader reader = new BufferedReader(
                            new InputStreamReader(stream, StandardCharsets.UTF_8)
                        )) {
                            char[] buf = new char[4096];
                            int n;
                            int total = 0;
                            while ((n = reader.read(buf)) > 0) {
                                total += n;
                                if (total > 512_000) {
                                    throw new IllegalStateException("Manifest response exceeded safety limit.");
                                }
                                sb.append(buf, 0, n);
                            }
                        }
                    }

                    JSObject res = new JSObject();
                    res.put("status", code);
                    res.put("body", sb.toString());
                    res.put("finalUrl", currentUrl);
                    call.resolve(res);
                    return;
                }
            } catch (Exception ex) {
                call.reject(ex.getMessage() != null ? ex.getMessage() : "Unable to fetch update manifest.");
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void cleanupDownloadedUpdate(PluginCall call) {
        cleanupOldUpdates();
        call.resolve();
    }
}
