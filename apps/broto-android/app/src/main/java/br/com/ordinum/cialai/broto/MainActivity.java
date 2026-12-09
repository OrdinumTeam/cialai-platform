// SPDX-License-Identifier: Apache-2.0
package br.com.ordinum.cialai.broto;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.View;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/** A janela do Broto: a mesma interface do desktop, servida de dentro do APK. */
public final class MainActivity extends Activity {
  // Origem HTTPS reservada pelo WebView para conteúdo local; módulos ES não
  // carregam a partir de file://.
  private static final String ORIGIN = "https://appassets.androidplatform.net";
  private static final String PAGE = ORIGIN + "/index.html";
  private static final int ASK_STORAGE = 1;

  private WebView web;
  private BrotoBridge bridge;

  @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    BrotoService.start(this);

    boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    int background = night ? 0xFF0E0E10 : 0xFFF8FAFF;
    paintBars(background, night);

    web = new WebView(this);
    web.setBackgroundColor(background);
    WebSettings settings = web.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    if (Build.VERSION.SDK_INT >= 29) {
      // A folha declara color-scheme light dark; o WebView só repassa o tema.
      settings.setForceDark(night ? WebSettings.FORCE_DARK_ON : WebSettings.FORCE_DARK_OFF);
    }
    bridge = new BrotoBridge(this, web);
    web.addJavascriptInterface(bridge, "CialaiBrotoAndroid");
    web.setWebViewClient(new WebViewClient() {
      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        return !request.getUrl().toString().startsWith(ORIGIN + "/");
      }

      @Override
      public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        return asset(request.getUrl());
      }
    });
    setContentView(web);
    if (savedInstanceState == null) {
      web.loadUrl(PAGE);
    } else {
      web.restoreState(savedInstanceState);
    }
    askOnce();
  }

  @Override
  protected void onSaveInstanceState(Bundle outState) {
    super.onSaveInstanceState(outState);
    web.saveState(outState);
  }

  @Override
  protected void onDestroy() {
    bridge.close();
    web.removeJavascriptInterface("CialaiBrotoAndroid");
    web.destroy();
    super.onDestroy();
  }

  private WebResourceResponse asset(Uri url) {
    String path = url.getPath();
    if (!ORIGIN.equals(url.getScheme() + "://" + url.getHost()) || path == null || path.contains("..")) return null;
    if (path.equals("/")) path = "/index.html";
    try {
      InputStream stream = getAssets().open("web" + path);
      return new WebResourceResponse(mime(path), null, 200, "OK", Collections.singletonMap("Cache-Control", "no-store"), stream);
    } catch (IOException e) {
      return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", Collections.emptyMap(), null);
    }
  }

  private static String mime(String path) {
    String lower = path.toLowerCase(java.util.Locale.ROOT);
    if (lower.endsWith(".html")) return "text/html";
    if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "text/javascript";
    if (lower.endsWith(".css")) return "text/css";
    if (lower.endsWith(".json")) return "application/json";
    if (lower.endsWith(".png")) return "image/png";
    if (lower.endsWith(".svg")) return "image/svg+xml";
    if (lower.endsWith(".woff2")) return "font/woff2";
    if (lower.endsWith(".woff")) return "font/woff";
    return "application/octet-stream";
  }

  @SuppressWarnings("deprecation")
  private void paintBars(int color, boolean night) {
    getWindow().setStatusBarColor(color);
    getWindow().setNavigationBarColor(color);
    if (!night) {
      int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
      getWindow().getDecorView().setSystemUiVisibility(flags);
    }
  }

  /**
   * Pede uma vez o que dá ao Broto os poderes da conta: os arquivos do
   * aparelho, a câmera para o broto-camera e ficar acordado com a tela
   * apagada. A câmera tem marca própria porque chegou depois, em aparelhos
   * que já tinham respondido o resto. Recusar não impede nada além disso.
   */
  @SuppressLint("BatteryLife")
  private void askOnce() {
    SharedPreferences prefs = getSharedPreferences("broto", MODE_PRIVATE);
    boolean first = !prefs.getBoolean("asked", false);
    List<String> wanted = new ArrayList<>();
    if (first && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
      wanted.add(Manifest.permission.READ_EXTERNAL_STORAGE);
      wanted.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
    }
    if (!prefs.getBoolean("askedCamera", false) && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      wanted.add(Manifest.permission.CAMERA);
    }
    prefs.edit().putBoolean("asked", true).putBoolean("askedCamera", true).apply();
    if (!wanted.isEmpty()) {
      requestPermissions(wanted.toArray(new String[0]), ASK_STORAGE);
    } else if (first) {
      askBattery();
    }
  }

  @Override
  public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    if (requestCode == ASK_STORAGE) askBattery();
  }

  @SuppressLint("BatteryLife")
  private void askBattery() {
    PowerManager power = getSystemService(PowerManager.class);
    if (power == null || power.isIgnoringBatteryOptimizations(getPackageName())) return;
    try {
      startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
    } catch (RuntimeException ignored) {
      // Alguns fabricantes não têm essa tela; o serviço segue mesmo assim.
    }
  }
}
