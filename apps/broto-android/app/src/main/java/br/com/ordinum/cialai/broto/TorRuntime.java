// SPDX-License-Identifier: Apache-2.0
package br.com.ordinum.cialai.broto;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.IBinder;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.lang.reflect.InvocationTargetException;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;

/**
 * Tor do tor-android dentro do processo do app, só como reserva: o serviço Go
 * tenta a rede local e o caminho direto antes e sai do Tor assim que o direto
 * volta. A porta SOCKS é escolhida aqui antes de o Tor subir, e o controle
 * fica no socket Unix de caminho fixo do TorService, então o serviço Go sobe
 * na hora com esses endereços e nunca espera o Tor. O TorService lê a porta
 * SOCKS como número e derruba o app se ela for um socket Unix.
 *
 * O TorService vem compilado para o Java 24, que o javac do JDK 17 não lê; por
 * isso ele é chamado pelo nome, e o ART carrega a classe sem olhar a versão.
 */
final class TorRuntime {
  private static final String TAG = "CialaiBrotoTor";
  private static final String TOR_SERVICE = "org.torproject.jni.TorService";

  private final Context context;
  private ServiceConnection connection;
  private int socksPort;

  TorRuntime(Context context) {
    this.context = context.getApplicationContext();
  }

  /** Mesmo diretório em que o TorService abre o ControlSocket. */
  static File dataDir(Context context) {
    return new File(torrc(context).getParentFile(), "data");
  }

  private static File torrc(Context context) {
    try {
      return (File) Class.forName(TOR_SERVICE).getMethod("getTorrc", Context.class).invoke(null, context.getApplicationContext());
    } catch (ClassNotFoundException | NoSuchMethodException | IllegalAccessException | InvocationTargetException e) {
      throw new IllegalStateException("tor-android unavailable", e);
    }
  }

  /** O SOCKS do Tor em execução, ou nulo quando ele não subiu. */
  String socks() {
    return connection == null ? null : "127.0.0.1:" + socksPort;
  }

  static String control(Context context) {
    return "unix:" + new File(dataDir(context), "ControlSocket").getPath();
  }

  void start() {
    if (connection != null) return;
    try {
      socksPort = freeLoopbackPort();
      writeTorrc();
    } catch (IOException | IllegalStateException e) {
      Log.e(TAG, "torrc not written; Broto runs without the Tor reserve", e);
      return;
    }
    ServiceConnection next = new ServiceConnection() {
      @Override
      public void onServiceConnected(ComponentName name, IBinder service) {}

      @Override
      public void onServiceDisconnected(ComponentName name) {}
    };
    try {
      if (context.bindService(new Intent().setClassName(context, TOR_SERVICE), next, Context.BIND_AUTO_CREATE)) {
        connection = next;
        return;
      }
    } catch (SecurityException e) {
      Log.e(TAG, "tor service not bound", e);
    }
    try {
      context.unbindService(next);
    } catch (IllegalArgumentException ignored) {
      // Nunca chegou a ligar.
    }
  }

  void stop() {
    if (connection == null) return;
    try {
      context.unbindService(connection);
    } catch (IllegalArgumentException ignored) {
      // O sistema já desfez a ligação.
    }
    connection = null;
  }

  private static int freeLoopbackPort() throws IOException {
    try (ServerSocket probe = new ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))) {
      return probe.getLocalPort();
    }
  }

  // O torrc do app sobrepõe o torrc-defaults do TorService, que abre SOCKS na
  // porta 9050 e um túnel HTTP. Aqui o SOCKS fica só no loopback, na porta
  // escolhida, sem túnel HTTP, e o tor fica só como cliente.
  private void writeTorrc() throws IOException {
    File torrc = torrc(context);
    String text = "SOCKSPort 127.0.0.1:" + socksPort + "\n"
        + "HTTPTunnelPort 0\n"
        + "ClientOnly 1\n"
        + "AvoidDiskWrites 1\n"
        + "DormantCanceledByStartup 1\n";
    File temporary = new File(torrc.getParentFile(), "torrc.tmp");
    try (FileOutputStream out = new FileOutputStream(temporary)) {
      out.write(text.getBytes(StandardCharsets.UTF_8));
    }
    if (!temporary.renameTo(torrc)) throw new IOException("cannot replace torrc");
  }
}
