package com.titsmart.projectmanager;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String downloadUrl = call.getString("url");
        if (downloadUrl == null || downloadUrl.trim().isEmpty()) {
            call.reject("Thiếu đường dẫn tải bản cập nhật (url).");
            return;
        }

        String rawFileName = call.getString("fileName", "TITSMART-update.apk");
        String safeFileName = new File(rawFileName != null ? rawFileName : "TITSMART-update.apk").getName();
        if (!safeFileName.endsWith(".apk")) {
            safeFileName = safeFileName + ".apk";
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (!getContext().getPackageManager().canRequestPackageInstalls()) {
                Intent settingsIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                settingsIntent.setData(Uri.parse("package:" + getContext().getPackageName()));
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(settingsIntent);

                JSObject res = new JSObject();
                res.put("status", "PERMISSION_REQUIRED");
                call.resolve(res);
                return;
            }
        }

        final String finalUrl = downloadUrl.trim();
        final String finalFileName = safeFileName;

        executor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                URL currentUrl = new URL(finalUrl);
                int redirects = 0;
                while (redirects < 10) {
                    connection = (HttpURLConnection) currentUrl.openConnection();
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(20000);
                    connection.setReadTimeout(60000);
                    connection.setRequestProperty("User-Agent", "TITSMART-Android-Updater");
                    int code = connection.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                            || code == HttpURLConnection.HTTP_MOVED_TEMP
                            || code == HttpURLConnection.HTTP_SEE_OTHER
                            || code == 307
                            || code == 308) {
                        String location = connection.getHeaderField("Location");
                        connection.disconnect();
                        if (location == null || location.isEmpty()) {
                            throw new Exception("Redirect location trống (HTTP " + code + ")");
                        }
                        currentUrl = new URL(currentUrl, location);
                        redirects++;
                        continue;
                    }
                    break;
                }

                if (connection == null) {
                    throw new Exception("Không thể kết nối máy chủ tải bản cập nhật.");
                }

                int responseCode = connection.getResponseCode();
                if (responseCode < 200 || responseCode >= 300) {
                    throw new Exception("Tải APK thất bại (HTTP " + responseCode + ")");
                }

                long contentLength = connection.getContentLengthLong();
                File cacheDir = getContext().getCacheDir();
                File tempFile = new File(cacheDir, finalFileName + ".tmp");
                File apkFile = new File(cacheDir, finalFileName);
                if (tempFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    tempFile.delete();
                }

                try (InputStream input = new BufferedInputStream(connection.getInputStream());
                     FileOutputStream output = new FileOutputStream(tempFile)) {
                    byte[] buffer = new byte[16384];
                    long totalRead = 0;
                    int bytesRead;
                    int lastPercent = -1;

                    while ((bytesRead = input.read(buffer)) != -1) {
                        output.write(buffer, 0, bytesRead);
                        totalRead += bytesRead;
                        if (contentLength > 0) {
                            int percent = (int) Math.min(100, (totalRead * 100L) / contentLength);
                            if (percent != lastPercent) {
                                lastPercent = percent;
                                JSObject progress = new JSObject();
                                progress.put("percent", percent);
                                notifyListeners("downloadProgress", progress);
                            }
                        }
                    }
                    output.flush();
                }

                if (apkFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    apkFile.delete();
                }
                if (!tempFile.renameTo(apkFile)) {
                    throw new Exception("Không thể lưu file APK vào bộ nhớ đệm.");
                }

                JSObject doneProgress = new JSObject();
                doneProgress.put("percent", 100);
                notifyListeners("downloadProgress", doneProgress);

                Uri apkUri = FileProvider.getUriForFile(
                        getContext(),
                        getContext().getPackageName() + ".fileprovider",
                        apkFile
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getContext().startActivity(installIntent);

                JSObject res = new JSObject();
                res.put("status", "INSTALLING");
                call.resolve(res);
            } catch (Exception e) {
                call.reject("Lỗi tải hoặc cài đặt bản cập nhật: " + e.getMessage(), e);
            } finally {
                if (connection != null) {
                    connection.disconnect();
                }
            }
        });
    }
}
