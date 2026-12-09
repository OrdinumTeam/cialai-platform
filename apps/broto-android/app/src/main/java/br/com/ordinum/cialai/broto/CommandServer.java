// SPDX-License-Identifier: Apache-2.0
package br.com.ordinum.cialai.broto;

import android.content.Context;
import android.media.MediaScannerConnection;
import android.net.LocalServerSocket;
import android.net.LocalSocket;
import android.net.LocalSocketAddress;
import android.os.Environment;
import android.os.Process;
import android.util.Log;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Pedidos que só o app atende, vindos do terminal do Broto pelo comando
 * broto-camera. O socket fica na pasta privada do app e só aceita processos
 * da mesma conta. Uma linha de pedido por conexão e uma linha de resposta:
 * "ok CAMINHO" ou "error CODIGO MENSAGEM".
 */
final class CommandServer {
  private static final String TAG = "CialaiBrotoCmd";
  private static final int MAX_LINE = 4096;
  private static final int READ_TIMEOUT_MS = 5_000;

  private final Context context;
  // Uma câmera por vez.
  private final ExecutorService work = Executors.newSingleThreadExecutor();
  private LocalSocket bound;
  private LocalServerSocket server;
  private volatile boolean closed;

  CommandServer(Context context) {
    this.context = context.getApplicationContext();
  }

  static File socketFile(Context context) {
    return new File(BrotoService.stateDir(context), "android.sock");
  }

  void start() {
    File file = socketFile(context);
    File dir = file.getParentFile();
    if (dir != null && !dir.isDirectory() && !dir.mkdirs()) {
      Log.e(TAG, "cannot create " + dir);
      return;
    }
    if (file.exists() && !file.delete()) Log.w(TAG, "stale socket not removed");
    try {
      bound = new LocalSocket(LocalSocket.SOCKET_STREAM);
      bound.bind(new LocalSocketAddress(file.getPath(), LocalSocketAddress.Namespace.FILESYSTEM));
      server = new LocalServerSocket(bound.getFileDescriptor());
    } catch (IOException e) {
      Log.e(TAG, "command socket not opened", e);
      closeQuietly();
      return;
    }
    Thread acceptor = new Thread(this::accept, "broto-commands");
    acceptor.setDaemon(true);
    acceptor.start();
  }

  void stop() {
    closed = true;
    // O accept do LocalServerSocket não acorda com close; uma conexão o solta.
    try (LocalSocket wake = new LocalSocket()) {
      wake.connect(new LocalSocketAddress(socketFile(context).getPath(), LocalSocketAddress.Namespace.FILESYSTEM));
    } catch (IOException ignored) {
      // Já fechado.
    }
    closeQuietly();
    work.shutdownNow();
    if (!socketFile(context).delete()) Log.w(TAG, "socket not removed");
  }

  private void accept() {
    while (!closed) {
      LocalSocket client;
      try {
        client = server.accept();
      } catch (IOException e) {
        if (!closed) Log.w(TAG, "accept failed", e);
        return;
      }
      if (closed) {
        close(client);
        return;
      }
      try {
        work.execute(() -> serve(client));
      } catch (RuntimeException e) {
        close(client);
      }
    }
  }

  private void serve(LocalSocket client) {
    try {
      client.setSoTimeout(READ_TIMEOUT_MS);
      if (client.getPeerCredentials().getUid() != Process.myUid()) return;
      String reply = answer(readLine(client.getInputStream()));
      OutputStream out = client.getOutputStream();
      out.write((reply + "\n").getBytes(StandardCharsets.UTF_8));
      out.flush();
    } catch (IOException e) {
      Log.w(TAG, "request failed", e);
    } finally {
      close(client);
    }
  }

  private String answer(String line) {
    String[] words = line == null ? new String[0] : line.trim().split("\\s+");
    if (words.length == 0 || words[0].isEmpty()) return "error bad_request pedido vazio";
    if (!"camera".equals(words[0])) return "error unknown_command comando desconhecido: " + words[0];
    String lens = words.length > 1 ? words[1] : "front";
    if (!"front".equals(lens) && !"back".equals(lens)) return "error bad_request use front ou back";
    try {
      File photo = target();
      CameraCapture.take(context, lens, photo);
      if (photo.getPath().startsWith(Environment.getExternalStorageDirectory().getPath())) {
        // Para a foto aparecer na galeria.
        MediaScannerConnection.scanFile(context, new String[] {photo.getPath()}, new String[] {"image/jpeg"}, null);
      }
      return "ok " + photo.getPath();
    } catch (CameraCapture.Failure f) {
      return "error " + f.code + " " + f.getMessage();
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      return "error camera_interrupted o Broto foi encerrado durante a foto";
    } catch (IOException e) {
      return "error camera_write_failed " + e.getMessage();
    }
  }

  /** DCIM/Broto quando o app tem os arquivos do aparelho; senão a pasta do Broto. */
  @SuppressWarnings("deprecation")
  private File target() throws IOException {
    File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DCIM), "Broto");
    if (!(dir.isDirectory() || dir.mkdirs()) || !dir.canWrite()) {
      dir = new File(new File(context.getFilesDir(), "home"), "Camera");
      if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("cannot create " + dir);
    }
    String stamp = new SimpleDateFormat("yyyyMMdd_HHmmss", Locale.ROOT).format(new Date());
    File file = new File(dir, "Broto_" + stamp + ".jpg");
    for (int n = 2; file.exists(); n++) file = new File(dir, "Broto_" + stamp + "_" + n + ".jpg");
    return file;
  }

  private static String readLine(InputStream in) throws IOException {
    ByteArrayOutputStream line = new ByteArrayOutputStream();
    while (line.size() < MAX_LINE) {
      int b = in.read();
      if (b < 0 || b == '\n') break;
      line.write(b);
    }
    return line.toString("UTF-8");
  }

  private static void close(LocalSocket socket) {
    try {
      socket.close();
    } catch (IOException ignored) {
      // Nada a fazer.
    }
  }

  private void closeQuietly() {
    try {
      if (server != null) server.close();
    } catch (IOException ignored) {
      // Nada a fazer.
    }
    if (bound != null) close(bound);
    server = null;
    bound = null;
  }
}
