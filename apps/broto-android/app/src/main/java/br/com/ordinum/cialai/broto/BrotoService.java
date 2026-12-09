// SPDX-License-Identifier: Apache-2.0
package br.com.ordinum.cialai.broto;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Mantém o serviço Go do Broto vivo. Ele roda como processo filho, na conta
 * do app, e volta sozinho se cair. Fechar a janela não desconecta.
 */
public final class BrotoService extends Service {
  private static final String TAG = "CialaiBroto";
  private static final String CHANNEL = "broto";
  private static final int NOTIFICATION_ID = 1;
  private static final long MAX_BACKOFF_MS = 30_000;
  private static final long MAX_LOG_BYTES = 2L * 1024 * 1024;

  private static volatile long startedAt;

  private volatile boolean running;
  private volatile Process process;
  private Thread supervisor;
  private ScheduledExecutorService watcher;
  private PowerManager.WakeLock wakeLock;
  private WifiManager.WifiLock wifiLock;
  private WifiManager.MulticastLock multicastLock;
  private TorRuntime tor;
  private CommandServer commands;
  private String shownText;

  static void start(Context context) {
    startedAt = SystemClock.elapsedRealtime();
    Intent intent = new Intent(context, BrotoService.class);
    if (Build.VERSION.SDK_INT >= 26) {
      context.startForegroundService(intent);
    } else {
      context.startService(intent);
    }
  }

  /** Até quando um pedido da janela espera o socket aparecer. */
  static long serviceGraceUntil() {
    return startedAt + 10_000;
  }

  static File stateDir(Context context) {
    return new File(context.getFilesDir(), "state");
  }

  static boolean paired(Context context) {
    return new File(stateDir(context), "host.json").isFile();
  }

  @Override
  public void onCreate() {
    super.onCreate();
    createChannel();
    shownText = getString(R.string.notification_starting);
    startForeground(NOTIFICATION_ID, notification(shownText));
    holdLocks();
    tor = new TorRuntime(this);
    tor.start();
    commands = new CommandServer(this);
    commands.start();
    running = true;
    supervisor = new Thread(this::supervise, "broto-supervisor");
    supervisor.start();
    watcher = Executors.newSingleThreadScheduledExecutor();
    watcher.scheduleWithFixedDelay(this::refreshNotification, 2, 5, TimeUnit.SECONDS);
  }

  @Override
  public int onStartCommand(Intent intent, int flags, int startId) {
    return START_STICKY;
  }

  @Override
  public void onDestroy() {
    running = false;
    if (watcher != null) watcher.shutdownNow();
    if (supervisor != null) supervisor.interrupt();
    Process current = process;
    if (current != null) current.destroy();
    if (tor != null) tor.stop();
    if (commands != null) commands.stop();
    releaseLocks();
    super.onDestroy();
  }

  @Override
  public IBinder onBind(Intent intent) {
    return null;
  }

  private void supervise() {
    long backoff = 1000;
    while (running) {
      long began = SystemClock.elapsedRealtime();
      try {
        process = launch();
        int code = process.waitFor();
        Log.w(TAG, "service exited with " + code);
      } catch (IOException e) {
        Log.e(TAG, "service failed to start", e);
      } catch (InterruptedException e) {
        break;
      } finally {
        process = null;
      }
      if (!running) break;
      backoff = SystemClock.elapsedRealtime() - began > 60_000 ? 1000 : Math.min(backoff * 2, MAX_BACKOFF_MS);
      try {
        Thread.sleep(backoff);
      } catch (InterruptedException e) {
        break;
      }
    }
  }

  private Process launch() throws IOException {
    File state = stateDir(this);
    File home = new File(getFilesDir(), "home");
    File bin = new File(home, "bin");
    File tmp = new File(getCacheDir(), "tmp");
    File logs = new File(getFilesDir(), "logs");
    for (File dir : new File[] {state, home, bin, tmp, logs}) {
      if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("cannot create " + dir);
    }
    installCommands(bin);
    File log = new File(logs, "broto.log");
    if (log.length() > MAX_LOG_BYTES && !log.renameTo(new File(logs, "broto.log.1"))) Log.w(TAG, "log not rotated");

    File executable = new File(getApplicationInfo().nativeLibraryDir, "libcialai_broto.so");
    List<String> command = new ArrayList<>(Arrays.asList(executable.getPath(), "serve", "--state-dir", state.getPath()));
    // O Tor é só a reserva; os caminhos existem antes de ele terminar de subir.
    String socks = tor == null ? null : tor.socks();
    if (socks != null) {
      command.addAll(Arrays.asList("--tor-socks", socks, "--tor-control", TorRuntime.control(this)));
    }
    ProcessBuilder builder = new ProcessBuilder(command);
    builder.directory(home);
    Map<String, String> env = builder.environment();
    env.put("HOME", home.getPath());
    env.put("TMPDIR", tmp.getPath());
    env.put("SHELL", "/system/bin/sh");
    // Programas que a IA baixar para home/bin rodam pelo nome.
    String path = env.get("PATH");
    env.put("PATH", bin.getPath() + (path == null || path.isEmpty() ? ":/system/bin" : ":" + path));
    env.put("CIALAI_BROTO_NAME", deviceName());
    builder.redirectErrorStream(true);
    builder.redirectOutput(ProcessBuilder.Redirect.appendTo(log));
    return builder.start();
  }

  /**
   * Comandos de terminal para o que só o app faz. Reescritos a cada partida,
   * então voltam se alguém os apagar e acompanham a versão do app.
   */
  private void installCommands(File bin) {
    String socket = CommandServer.socketFile(this).getPath();
    String script = "#!/system/bin/sh\n"
        + "# Foto pela câmera do aparelho, tirada pelo app do Broto.\n"
        + "# Uso: broto-camera [front|back]. Imprime o caminho do JPEG.\n"
        + "reply=$(printf 'camera %s\\n' \"${1:-front}\" | toybox nc -q 30 -U '" + socket + "')\n"
        + "case \"$reply\" in\n"
        + "  \"ok \"*) echo \"${reply#ok }\" ;;\n"
        + "  \"\") echo 'broto-camera: o app do Broto não respondeu' >&2; exit 1 ;;\n"
        + "  *) echo \"broto-camera: ${reply#error }\" >&2; exit 1 ;;\n"
        + "esac\n";
    File target = new File(bin, "broto-camera");
    File temporary = new File(bin, ".broto-camera.part");
    try (FileOutputStream out = new FileOutputStream(temporary)) {
      out.write(script.getBytes(StandardCharsets.UTF_8));
    } catch (IOException e) {
      Log.w(TAG, "broto-camera not written", e);
      return;
    }
    if (!temporary.setExecutable(true, true) || !temporary.renameTo(target)) Log.w(TAG, "broto-camera not installed");
  }

  /** O nome que a pessoa deu ao aparelho, no limite de 48 caracteres do pareamento. */
  private String deviceName() {
    String name = null;
    if (Build.VERSION.SDK_INT >= 25) {
      name = Settings.Global.getString(getContentResolver(), Settings.Global.DEVICE_NAME);
    }
    if (name == null || name.trim().isEmpty()) {
      String model = Build.MODEL == null ? "" : Build.MODEL;
      String maker = Build.MANUFACTURER == null ? "" : Build.MANUFACTURER;
      name = model.toLowerCase(Locale.ROOT).startsWith(maker.toLowerCase(Locale.ROOT)) ? model : maker + " " + model;
    }
    StringBuilder clean = new StringBuilder();
    name.trim().codePoints()
        .filter(c -> c >= 0x20 && c != 0x7f)
        .limit(48)
        .forEach(clean::appendCodePoint);
    String result = clean.toString().trim();
    return result.isEmpty() ? "Android" : result;
  }

  private void refreshNotification() {
    String text;
    try {
      JSONObject status = new JSONObject(new ControlClient(ControlClient.socketIn(stateDir(this))).call("broto.status", null));
      String host = status.optString("host", "");
      if (host.isEmpty()) host = "Cialai";
      switch (status.optString("state")) {
        case "connected":
          text = getString(R.string.notification_connected, host);
          break;
        case "paused":
          text = getString(R.string.notification_paused, host);
          break;
        case "waiting":
          text = getString(R.string.notification_waiting);
          break;
        default:
          text = getString(R.string.notification_idle);
      }
    } catch (ControlClient.Failure | JSONException e) {
      text = getString(R.string.notification_starting);
    }
    if (text.equals(shownText)) return;
    shownText = text;
    NotificationManager manager = getSystemService(NotificationManager.class);
    if (manager != null) manager.notify(NOTIFICATION_ID, notification(text));
  }

  private void createChannel() {
    if (Build.VERSION.SDK_INT < 26) return;
    NotificationChannel channel = new NotificationChannel(CHANNEL, getString(R.string.notification_channel), NotificationManager.IMPORTANCE_LOW);
    channel.setShowBadge(false);
    NotificationManager manager = getSystemService(NotificationManager.class);
    if (manager != null) manager.createNotificationChannel(channel);
  }

  private Notification notification(String text) {
    Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    PendingIntent content = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    Notification.Builder builder = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CHANNEL) : new Notification.Builder(this);
    return builder
        .setSmallIcon(R.drawable.ic_notification)
        .setContentTitle(getString(R.string.app_name))
        .setContentText(text)
        .setContentIntent(content)
        .setOngoing(true)
        .setShowWhen(false)
        .build();
  }

  // O Broto precisa responder com a tela apagada e ouvir o mDNS da rede local.
  private void holdLocks() {
    PowerManager power = getSystemService(PowerManager.class);
    if (power != null) {
      wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "CialaiBroto:service");
      wakeLock.setReferenceCounted(false);
      wakeLock.acquire();
    }
    WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
    if (wifi != null) {
      wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "CialaiBroto:wifi");
      wifiLock.setReferenceCounted(false);
      wifiLock.acquire();
      multicastLock = wifi.createMulticastLock("CialaiBroto:mdns");
      multicastLock.setReferenceCounted(false);
      multicastLock.acquire();
    }
  }

  private void releaseLocks() {
    if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
    if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
    if (multicastLock != null && multicastLock.isHeld()) multicastLock.release();
  }
}
