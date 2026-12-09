// SPDX-License-Identifier: Apache-2.0
package br.com.ordinum.cialai.broto;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.os.SystemClock;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONException;
import org.json.JSONObject;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Faz o papel dos comandos do Tauri para a mesma interface da janela do
 * desktop. A página chama invoke e recebe a resposta em __cialaiBrotoReply.
 */
final class BrotoBridge {
  private final Context context;
  private final WebView web;
  private final ControlClient control;
  private final ExecutorService pool = Executors.newFixedThreadPool(3);

  BrotoBridge(Context context, WebView web) {
    this.context = context.getApplicationContext();
    this.web = web;
    this.control = new ControlClient(ControlClient.socketIn(BrotoService.stateDir(context)));
  }

  @JavascriptInterface
  public void invoke(final int id, final String command, final String args) {
    pool.execute(() -> {
      try {
        reply(id, true, handle(command, args));
      } catch (ControlClient.Failure failure) {
        reply(id, false, failure.code);
      } catch (RuntimeException e) {
        reply(id, false, "bridge_failed");
      }
    });
  }

  void close() {
    pool.shutdownNow();
  }

  private String handle(String command, String args) throws ControlClient.Failure {
    switch (command) {
      case "broto_control": {
        JSONObject parsed;
        try {
          parsed = new JSONObject(args == null ? "{}" : args);
        } catch (JSONException e) {
          throw new ControlClient.Failure("invalid_request");
        }
        return control.callWaiting(parsed.optString("method"), parsed.optJSONObject("params"), BrotoService.serviceGraceUntil());
      }
      case "broto_clipboard_text":
        return JSONObject.quote(clipboardText());
      case "broto_service_install":
        // No Android o serviço é o próprio app: iniciar basta.
        BrotoService.start(context);
        control.callWaiting("broto.status", null, SystemClock.elapsedRealtime() + 15_000);
        return "null";
      default:
        throw new ControlClient.Failure("unsupported_command");
    }
  }

  private String clipboardText() throws ControlClient.Failure {
    ClipboardManager clipboard = (ClipboardManager) context.getSystemService(Context.CLIPBOARD_SERVICE);
    ClipData clip = clipboard == null ? null : clipboard.getPrimaryClip();
    if (clip == null || clip.getItemCount() == 0) throw new ControlClient.Failure("clipboard_unavailable");
    CharSequence text = clip.getItemAt(0).coerceToText(context);
    if (text == null) throw new ControlClient.Failure("clipboard_unavailable");
    return text.toString();
  }

  private void reply(int id, boolean ok, String payload) {
    final String script = "window.__cialaiBrotoReply&&window.__cialaiBrotoReply(" + id + "," + ok + "," + JSONObject.quote(payload) + ")";
    web.post(() -> web.evaluateJavascript(script, null));
  }
}
