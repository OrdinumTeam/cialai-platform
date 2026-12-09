// SPDX-License-Identifier: Apache-2.0
package br.com.ordinum.cialai.broto;

import android.net.LocalSocket;
import android.net.LocalSocketAddress;
import android.os.SystemClock;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;

/**
 * Fala com o serviço Go pelo socket de controle, uma linha JSON por pedido,
 * como a janela do desktop faz. Os códigos de erro são os mesmos do Tauri,
 * porque a interface decide a tela por eles.
 */
final class ControlClient {
  static final class Failure extends Exception {
    final String code;

    Failure(String code) {
      super(code);
      this.code = code;
    }
  }

  // Os mesmos métodos que a janela do desktop aceita, nada além.
  private static final Set<String> METHODS = new HashSet<>(Arrays.asList(
      "broto.connect", "broto.status", "broto.pause", "broto.resume", "broto.disconnect",
      "broto.qr.begin", "broto.qr.confirm", "broto.qr.cancel"));
  private static final int TIMEOUT_MS = 5000;
  private static final int MAX_LINE = 1024 * 1024;

  private final File socket;

  ControlClient(File socket) {
    this.socket = socket;
  }

  static File socketIn(File stateDir) {
    return new File(stateDir, "control.sock");
  }

  /** Devolve o resultado do serviço em JSON, ou "null" quando ele não mandou nenhum. */
  String call(String method, JSONObject params) throws Failure {
    if (!METHODS.contains(method)) throw new Failure("unsupported_method");
    String request;
    try {
      request = new JSONObject().put("id", "monitor").put("method", method)
          .put("params", params == null ? new JSONObject() : params).toString() + "\n";
    } catch (JSONException e) {
      throw new Failure("request_encoding_failed");
    }
    LocalSocket connection = new LocalSocket();
    try {
      try {
        connection.connect(new LocalSocketAddress(socket.getPath(), LocalSocketAddress.Namespace.FILESYSTEM));
        connection.setSoTimeout(TIMEOUT_MS);
      } catch (IOException e) {
        throw new Failure("service_unavailable");
      }
      try {
        OutputStream out = connection.getOutputStream();
        out.write(request.getBytes(StandardCharsets.UTF_8));
        out.flush();
      } catch (IOException e) {
        throw new Failure("service_write_failed");
      }
      String line;
      try {
        line = readLine(connection.getInputStream());
      } catch (IOException e) {
        throw new Failure("service_read_failed");
      }
      try {
        JSONObject response = new JSONObject(line);
        if (!"monitor".equals(response.optString("id"))) throw new Failure("invalid_service_response");
        if (!response.isNull("error")) throw new Failure("service_request_failed");
        Object result = response.opt("result");
        if (result == null) return "null";
        return result instanceof String ? JSONObject.quote((String) result) : result.toString();
      } catch (JSONException e) {
        throw new Failure("invalid_service_response");
      }
    } finally {
      try {
        connection.close();
      } catch (IOException ignored) {
        // O socket já caiu; não há o que fechar.
      }
    }
  }

  /**
   * Logo depois de o serviço subir, o socket ainda não existe por alguns
   * instantes. Nesse intervalo o pedido espera em vez de a janela mostrar a
   * tela de serviço ausente.
   */
  String callWaiting(String method, JSONObject params, long waitUntil) throws Failure {
    while (true) {
      try {
        return call(method, params);
      } catch (Failure failure) {
        if (!"service_unavailable".equals(failure.code) || SystemClock.elapsedRealtime() >= waitUntil) throw failure;
      }
      SystemClock.sleep(200);
    }
  }

  private static String readLine(InputStream in) throws IOException {
    ByteArrayOutputStream line = new ByteArrayOutputStream();
    byte[] chunk = new byte[8192];
    while (true) {
      int read = in.read(chunk);
      if (read < 0) break;
      int end = -1;
      for (int i = 0; i < read; i++) {
        if (chunk[i] == '\n') {
          end = i;
          break;
        }
      }
      line.write(chunk, 0, end < 0 ? read : end);
      if (end >= 0) break;
      if (line.size() > MAX_LINE) throw new IOException("response too long");
    }
    return line.toString("UTF-8");
  }
}
