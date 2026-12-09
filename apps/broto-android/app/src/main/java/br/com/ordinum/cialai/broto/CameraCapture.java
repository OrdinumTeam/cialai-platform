// SPDX-License-Identifier: Apache-2.0
package br.com.ordinum.cialai.broto;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.graphics.ImageFormat;
import android.hardware.camera2.CameraAccessException;
import android.hardware.camera2.CameraCaptureSession;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraDevice;
import android.hardware.camera2.CameraManager;
import android.hardware.camera2.CaptureRequest;
import android.hardware.camera2.CaptureResult;
import android.hardware.camera2.TotalCaptureResult;
import android.hardware.camera2.params.StreamConfigurationMap;
import android.hardware.display.DisplayManager;
import android.media.Image;
import android.media.ImageReader;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.SystemClock;
import android.util.Size;
import android.view.Display;
import android.view.Surface;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * Uma foto sem tela: o serviço abre a câmera, deixa a exposição assentar num
 * fluxo pequeno que ninguém vê e grava um JPEG. O Android mostra o aviso de
 * câmera em uso enquanto isso.
 */
final class CameraCapture {
  static final class Failure extends Exception {
    final String code;

    Failure(String code, String message) {
      super(message);
      this.code = code;
    }
  }

  private static final long MIN_SETTLE_MS = 400;
  private static final long MAX_SETTLE_MS = 2_000;
  private static final long TIMEOUT_MS = 15_000;
  private static final int MIN_WARM_WIDTH = 320;

  private CameraCapture() {}

  /** Grava em target uma foto da lente "front" ou "back". */
  static void take(Context context, String lens, File target) throws Failure, InterruptedException {
    if (context.checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
      throw new Failure("camera_permission", "abra o Broto no aparelho e permita a câmera");
    }
    CameraManager manager = context.getSystemService(CameraManager.class);
    if (manager == null) throw new Failure("camera_unavailable", "o aparelho não tem serviço de câmera");
    String id;
    CameraCharacteristics traits;
    try {
      id = pick(manager, lens);
      traits = manager.getCameraCharacteristics(id);
    } catch (CameraAccessException e) {
      throw new Failure("camera_unavailable", String.valueOf(e.getMessage()));
    }
    StreamConfigurationMap map = traits.get(CameraCharacteristics.SCALER_STREAM_CONFIGURATION_MAP);
    Size still = map == null ? null : largest(map.getOutputSizes(ImageFormat.JPEG));
    Size warm = map == null ? null : smallest(map.getOutputSizes(ImageFormat.YUV_420_888));
    if (still == null || warm == null) throw new Failure("camera_unavailable", "a câmera não informa tamanhos de foto");

    HandlerThread thread = new HandlerThread("broto-camera");
    thread.start();
    Handler handler = new Handler(thread.getLooper());
    Shot shot = new Shot(handler, still, warm, jpegOrientation(context, traits), focusMode(traits), target);
    try {
      open(manager, id, shot, handler);
      if (!shot.done.await(TIMEOUT_MS, TimeUnit.MILLISECONDS)) {
        shot.failure = new Failure("camera_timeout", "a câmera não respondeu em 15 s");
      }
    } finally {
      CountDownLatch closed = new CountDownLatch(1);
      handler.post(() -> {
        shot.close();
        closed.countDown();
      });
      closed.await(3, TimeUnit.SECONDS);
      thread.quitSafely();
    }
    if (shot.failure != null) throw shot.failure;
  }

  @SuppressLint("MissingPermission") // Conferida no início de take.
  private static void open(CameraManager manager, String id, Shot shot, Handler handler) throws Failure {
    try {
      manager.openCamera(id, shot, handler);
    } catch (CameraAccessException e) {
      throw new Failure(e.getReason() == CameraAccessException.CAMERA_DISABLED ? "camera_disabled" : "camera_busy", String.valueOf(e.getMessage()));
    } catch (SecurityException e) {
      throw new Failure("camera_permission", String.valueOf(e.getMessage()));
    }
  }

  private static String pick(CameraManager manager, String lens) throws CameraAccessException, Failure {
    boolean front = !"back".equals(lens);
    int wanted = front ? CameraCharacteristics.LENS_FACING_FRONT : CameraCharacteristics.LENS_FACING_BACK;
    for (String id : manager.getCameraIdList()) {
      Integer facing = manager.getCameraCharacteristics(id).get(CameraCharacteristics.LENS_FACING);
      if (facing != null && facing == wanted) return id;
    }
    throw new Failure("camera_unavailable", front ? "o aparelho não tem câmera frontal" : "o aparelho não tem câmera traseira");
  }

  private static Size largest(Size[] sizes) {
    if (sizes == null) return null;
    Size best = null;
    for (Size size : sizes) {
      if (best == null || area(size) > area(best)) best = size;
    }
    return best;
  }

  /** O menor fluxo com pelo menos 320 de largura, só para a exposição assentar. */
  private static Size smallest(Size[] sizes) {
    if (sizes == null) return null;
    Size best = null;
    Size tiny = null;
    for (Size size : sizes) {
      if (size.getWidth() >= MIN_WARM_WIDTH) {
        if (best == null || area(size) < area(best)) best = size;
      } else if (tiny == null || area(size) > area(tiny)) {
        tiny = size;
      }
    }
    return best != null ? best : tiny;
  }

  private static long area(Size size) {
    return (long) size.getWidth() * size.getHeight();
  }

  private static int focusMode(CameraCharacteristics traits) {
    int[] modes = traits.get(CameraCharacteristics.CONTROL_AF_AVAILABLE_MODES);
    if (modes == null) return -1;
    for (int mode : modes) {
      if (mode == CaptureRequest.CONTROL_AF_MODE_CONTINUOUS_PICTURE) return mode;
    }
    return -1;
  }

  // Sem tela, a rotação do monitor é o que se sabe de como o aparelho está.
  private static int jpegOrientation(Context context, CameraCharacteristics traits) {
    Integer sensor = traits.get(CameraCharacteristics.SENSOR_ORIENTATION);
    int sensorDegrees = sensor == null ? 0 : sensor;
    int rotation = 0;
    DisplayManager displays = context.getSystemService(DisplayManager.class);
    Display display = displays == null ? null : displays.getDisplay(Display.DEFAULT_DISPLAY);
    if (display != null) {
      switch (display.getRotation()) {
        case Surface.ROTATION_90:
          rotation = 90;
          break;
        case Surface.ROTATION_180:
          rotation = 180;
          break;
        case Surface.ROTATION_270:
          rotation = 270;
          break;
        default:
          rotation = 0;
      }
    }
    Integer facing = traits.get(CameraCharacteristics.LENS_FACING);
    boolean front = facing != null && facing == CameraCharacteristics.LENS_FACING_FRONT;
    return front ? (sensorDegrees + rotation) % 360 : (sensorDegrees - rotation + 360) % 360;
  }

  /** Uma captura; todos os retornos da câmera chegam na thread do handler. */
  private static final class Shot extends CameraDevice.StateCallback {
    final CountDownLatch done = new CountDownLatch(1);
    volatile Failure failure;

    private final Handler handler;
    private final ImageReader warm;
    private final ImageReader still;
    private final int orientation;
    private final int focus;
    private final File target;
    private CameraDevice camera;
    private boolean finished;
    private boolean fired;
    private long openedAt;

    Shot(Handler handler, Size stillSize, Size warmSize, int orientation, int focus, File target) {
      this.handler = handler;
      this.orientation = orientation;
      this.focus = focus;
      this.target = target;
      warm = ImageReader.newInstance(warmSize.getWidth(), warmSize.getHeight(), ImageFormat.YUV_420_888, 3);
      still = ImageReader.newInstance(stillSize.getWidth(), stillSize.getHeight(), ImageFormat.JPEG, 1);
      warm.setOnImageAvailableListener(reader -> {
        Image image = reader.acquireLatestImage();
        if (image != null) image.close();
      }, handler);
      still.setOnImageAvailableListener(this::save, handler);
    }

    @Override
    public void onOpened(CameraDevice opened) {
      if (finished) {
        opened.close();
        return;
      }
      camera = opened;
      try {
        opened.createCaptureSession(Arrays.asList(warm.getSurface(), still.getSurface()), new CameraCaptureSession.StateCallback() {
          @Override
          public void onConfigured(CameraCaptureSession session) {
            warmUp(session);
          }

          @Override
          public void onConfigureFailed(CameraCaptureSession session) {
            fail("camera_failed", "a câmera recusou a sessão de captura");
          }
        }, handler);
      } catch (CameraAccessException | IllegalStateException e) {
        fail("camera_failed", String.valueOf(e.getMessage()));
      }
    }

    @Override
    public void onDisconnected(CameraDevice disconnected) {
      disconnected.close();
      camera = null;
      fail("camera_busy", "outro app tomou a câmera");
    }

    @Override
    public void onError(CameraDevice failed, int error) {
      failed.close();
      camera = null;
      switch (error) {
        case ERROR_CAMERA_IN_USE:
        case ERROR_MAX_CAMERAS_IN_USE:
          fail("camera_busy", "a câmera está em uso por outro app");
          break;
        case ERROR_CAMERA_DISABLED:
          fail("camera_disabled", "a câmera está desligada pelo sistema");
          break;
        default:
          fail("camera_failed", "a câmera falhou com o erro " + error);
      }
    }

    private void warmUp(CameraCaptureSession session) {
      if (finished) return;
      openedAt = SystemClock.elapsedRealtime();
      try {
        CaptureRequest.Builder preview = camera.createCaptureRequest(CameraDevice.TEMPLATE_PREVIEW);
        preview.addTarget(warm.getSurface());
        automatic(preview);
        session.setRepeatingRequest(preview.build(), new CameraCaptureSession.CaptureCallback() {
          @Override
          public void onCaptureCompleted(CameraCaptureSession s, CaptureRequest request, TotalCaptureResult result) {
            if (!fired && !finished && settled(result)) shoot(s);
          }
        }, handler);
      } catch (CameraAccessException | IllegalStateException e) {
        fail("camera_failed", String.valueOf(e.getMessage()));
      }
    }

    private boolean settled(TotalCaptureResult result) {
      long elapsed = SystemClock.elapsedRealtime() - openedAt;
      if (elapsed >= MAX_SETTLE_MS) return true;
      if (elapsed < MIN_SETTLE_MS) return false;
      Integer state = result.get(CaptureResult.CONTROL_AE_STATE);
      return state == null
          || state == CaptureResult.CONTROL_AE_STATE_CONVERGED
          || state == CaptureResult.CONTROL_AE_STATE_FLASH_REQUIRED
          || state == CaptureResult.CONTROL_AE_STATE_LOCKED;
    }

    private void shoot(CameraCaptureSession session) {
      fired = true;
      try {
        CaptureRequest.Builder request = camera.createCaptureRequest(CameraDevice.TEMPLATE_STILL_CAPTURE);
        request.addTarget(still.getSurface());
        automatic(request);
        request.set(CaptureRequest.JPEG_ORIENTATION, orientation);
        request.set(CaptureRequest.JPEG_QUALITY, (byte) 92);
        session.capture(request.build(), null, handler);
      } catch (CameraAccessException | IllegalStateException e) {
        fail("camera_failed", String.valueOf(e.getMessage()));
      }
    }

    private void automatic(CaptureRequest.Builder builder) {
      builder.set(CaptureRequest.CONTROL_MODE, CaptureRequest.CONTROL_MODE_AUTO);
      builder.set(CaptureRequest.CONTROL_AE_MODE, CaptureRequest.CONTROL_AE_MODE_ON);
      if (focus >= 0) builder.set(CaptureRequest.CONTROL_AF_MODE, focus);
    }

    private void save(ImageReader reader) {
      Image image = reader.acquireLatestImage();
      if (image == null) return;
      try {
        ByteBuffer buffer = image.getPlanes()[0].getBuffer();
        byte[] bytes = new byte[buffer.remaining()];
        buffer.get(bytes);
        write(bytes);
        finish();
      } catch (IOException e) {
        fail("camera_write_failed", String.valueOf(e.getMessage()));
      } finally {
        image.close();
      }
    }

    private void write(byte[] bytes) throws IOException {
      File temporary = new File(target.getParentFile(), "." + target.getName() + ".part");
      try (FileOutputStream out = new FileOutputStream(temporary)) {
        out.write(bytes);
        out.getFD().sync();
      }
      if (!temporary.renameTo(target)) {
        if (!temporary.delete()) temporary.deleteOnExit();
        throw new IOException("não consegui gravar " + target);
      }
    }

    private void finish() {
      if (finished) return;
      finished = true;
      done.countDown();
    }

    private void fail(String code, String message) {
      if (finished) return;
      failure = new Failure(code, message);
      finish();
    }

    void close() {
      finished = true;
      if (camera != null) camera.close();
      camera = null;
      warm.close();
      still.close();
    }
  }
}
