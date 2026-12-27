param(
  [string]$ConfigFile = ""
)

$ErrorActionPreference = "Stop"

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\WEWallpaperBridgeCodexOverlay", [ref]$createdNew)
if (-not $createdNew) {
  exit 0
}

$source = @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;

namespace WeWallpaperBridge {
  public class AppProfile {
    public bool? enabled = null;
    public string wallpaperId = null;
    public string imagePath = null;
    public double? wallpaperOpacity = null;
    public double? centerMask = null;
    public bool? motionEnabled = null;
    public double? motionIntensity = null;
    public string effectStyle = null;
    public string[] palette = null;
    public string[] accents = null;
    public string title = null;
  }

  public class TargetApp {
    public string processName = "";
    public string titleContains = "";
    public string label = "";
    public AppProfile profile = null;
  }

  public class OverlayConfig {
    public bool enabled = true;
    public string imagePath = "";
    public double wallpaperOpacity = 0.18;
    public double centerMask = 0.50;
    public bool motionEnabled = true;
    public double motionIntensity = 0.78;
    public string effectStyle = "aurora_motes";
    public string[] palette = new string[] { "#12213d", "#24437a", "#0c1428" };
    public string[] accents = new string[] { "#6ea2ff", "#9b87f5", "#38bdf8" };
    public string title = "";
    public TargetApp[] targetApps = null;
  }

  internal class Particle {
    public float x;
    public float y;
    public float r;
    public float vx;
    public float vy;
    public float phase;
    public int colorIdx;
  }

  internal static class OverlayNative {
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x, y; }
    [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int cx, cy; }
    [StructLayout(LayoutKind.Sequential, Pack = 1)]
    public struct BLENDFUNCTION {
      public byte BlendOp;
      public byte BlendFlags;
      public byte SourceConstantAlpha;
      public byte AlphaFormat;
    }

    public const int WS_POPUP = unchecked((int)0x80000000);
    public const int WS_EX_TOPMOST = 0x00000008;
    public const int WS_EX_TRANSPARENT = 0x00000020;
    public const int WS_EX_TOOLWINDOW = 0x00000080;
    public const int WS_EX_LAYERED = 0x00080000;
    public const int WS_EX_NOACTIVATE = 0x08000000;
    public const int GWL_EXSTYLE = -20;
    public const uint GW_HWNDPREV = 3;
    public const uint SWP_NOSIZE = 0x0001;
    public const uint SWP_NOMOVE = 0x0002;
    public const uint SWP_NOZORDER = 0x0004;
    public const uint SWP_NOACTIVATE = 0x0010;
    public const uint SWP_SHOWWINDOW = 0x0040;
    public const uint SWP_HIDEWINDOW = 0x0080;
    public const byte AC_SRC_OVER = 0;
    public const byte AC_SRC_ALPHA = 1;
    public const int ULW_ALPHA = 2;

    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);
    [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    [DllImport("user32.dll")] public static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref POINT pptDst, ref SIZE psize, IntPtr hdcSrc, ref POINT pprSrc, int crKey, ref BLENDFUNCTION pblend, int dwFlags);
    [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);
    [DllImport("gdi32.dll")] public static extern IntPtr CreateCompatibleDC(IntPtr hDC);
    [DllImport("gdi32.dll")] public static extern bool DeleteDC(IntPtr hDC);
    [DllImport("gdi32.dll")] public static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObj);
    [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr hObj);
  }

  internal class OverlaySurfaceForm : Form {
    public readonly IntPtr TargetHwnd;
    string cachedImagePath = "";
    double cachedOpacity = -1;
    double cachedMask = -1;
    int cachedW = 0;
    int cachedH = 0;
    Bitmap cachedBackdrop = null;
    Bitmap frameBmp = null;
    bool staticFrameRendered = false;
    bool isShown = false;
    int lastLeft = int.MinValue;
    int lastTop = int.MinValue;

    public OverlaySurfaceForm(IntPtr targetHwnd) {
      TargetHwnd = targetHwnd;
      FormBorderStyle = FormBorderStyle.None;
      ShowInTaskbar = false;
      StartPosition = FormStartPosition.Manual;
      Bounds = new Rectangle(0, 0, 10, 10);
      var _ = Handle;
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams {
      get {
        CreateParams cp = base.CreateParams;
        cp.Style = OverlayNative.WS_POPUP;
        cp.ExStyle = OverlayNative.WS_EX_LAYERED | OverlayNative.WS_EX_TRANSPARENT | OverlayNative.WS_EX_NOACTIVATE | OverlayNative.WS_EX_TOOLWINDOW;
        return cp;
      }
    }

    public void InvalidateStatic() {
      staticFrameRendered = false;
    }

    public void HideSurface() {
      if (isShown && IsHandleCreated) {
        OverlayNative.SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, OverlayNative.SWP_NOMOVE | OverlayNative.SWP_NOSIZE | OverlayNative.SWP_NOACTIVATE | OverlayNative.SWP_HIDEWINDOW);
        isShown = false;
      }
    }

    static void ApplyCenterMaskPremultiplied(Bitmap bmp, float maskStrength) {
      int w = bmp.Width;
      int h = bmp.Height;
      BitmapData bd = bmp.LockBits(new Rectangle(0, 0, w, h), ImageLockMode.ReadWrite, PixelFormat.Format32bppPArgb);
      try {
        int stride = bd.Stride;
        int bytes = Math.Abs(stride) * h;
        byte[] data = new byte[bytes];
        Marshal.Copy(bd.Scan0, data, 0, bytes);
        float invRx = 1.0f / (w * 0.55f);
        float invRy = 1.0f / (h * 0.58f);
        float cx = w * 0.5f;
        float cy = h * 0.5f;
        for (int y = 0; y < h; y++) {
          float ny = (y - cy) * invRy;
          float ny2 = ny * ny;
          int row = y * stride;
          for (int x = 0; x < w; x++) {
            float nx = (x - cx) * invRx;
            float d2 = nx * nx + ny2;
            float edge = d2 >= 1.0f ? 1.0f : (float)Math.Sqrt(d2);
            float mul = (1.0f - maskStrength) + maskStrength * (edge * edge);
            int idx = row + x * 4;
            data[idx] = (byte)(data[idx] * mul);
            data[idx + 1] = (byte)(data[idx + 1] * mul);
            data[idx + 2] = (byte)(data[idx + 2] * mul);
            data[idx + 3] = (byte)(data[idx + 3] * mul);
          }
        }
        Marshal.Copy(data, 0, bd.Scan0, bytes);
      } finally {
        bmp.UnlockBits(bd);
      }
    }

    void EnsureBackdrop(int w, int h, Image sharedSrc, string imgPath, double op, double mask) {
      if (cachedBackdrop != null && cachedW == w && cachedH == h && cachedImagePath == imgPath && Math.Abs(cachedOpacity - op) < 0.001 && Math.Abs(cachedMask - mask) < 0.001) {
        return;
      }
      if (cachedBackdrop != null) { cachedBackdrop.Dispose(); cachedBackdrop = null; }
      if (frameBmp != null && (frameBmp.Width != w || frameBmp.Height != h)) { frameBmp.Dispose(); frameBmp = null; }
      cachedImagePath = imgPath;
      cachedOpacity = op;
      cachedMask = mask;
      cachedW = w;
      cachedH = h;
      staticFrameRendered = false;

      if (op <= 0.005 || sharedSrc == null) return;
      try {
        Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
        using (Graphics g = Graphics.FromImage(bmp)) {
          g.Clear(Color.Transparent);
          g.InterpolationMode = InterpolationMode.HighQualityBicubic;
          g.SmoothingMode = SmoothingMode.AntiAlias;
          float scale = Math.Max((float)w / sharedSrc.Width, (float)h / sharedSrc.Height);
          float dw = sharedSrc.Width * scale;
          float dh = sharedSrc.Height * scale;
          float dx = (w - dw) * 0.5f;
          float dy = (h - dh) * 0.5f;
          ColorMatrix cm = new ColorMatrix();
          cm.Matrix33 = (float)op;
          using (ImageAttributes attr = new ImageAttributes()) {
            attr.SetColorMatrix(cm, ColorMatrixFlag.Default, ColorAdjustType.Bitmap);
            g.DrawImage(sharedSrc, new Rectangle((int)dx, (int)dy, (int)Math.Ceiling(dw), (int)Math.Ceiling(dh)), 0, 0, sharedSrc.Width, sharedSrc.Height, GraphicsUnit.Pixel, attr);
          }
        }
        if (mask > 0.01) {
          ApplyCenterMaskPremultiplied(bmp, (float)mask);
        }
        cachedBackdrop = bmp;
      } catch {
        cachedBackdrop = null;
      }
    }

    static void DrawGlowOrb(Graphics g, float cx, float cy, float radius, Color color, int alpha) {
      if (alpha <= 1 || radius < 2f) return;
      using (GraphicsPath path = new GraphicsPath()) {
        path.AddEllipse(cx - radius, cy - radius, radius * 2f, radius * 2f);
        using (PathGradientBrush pgb = new PathGradientBrush(path)) {
          pgb.CenterColor = Color.FromArgb(Math.Min(255, alpha), color.R, color.G, color.B);
          pgb.SurroundColors = new Color[] { Color.FromArgb(0, color.R, color.G, color.B) };
          g.FillPath(pgb, path);
        }
      }
    }

    void PushBitmap(Bitmap bmp, int x, int y) {
      IntPtr screenDc = OverlayNative.GetDC(IntPtr.Zero);
      IntPtr memDc = OverlayNative.CreateCompatibleDC(screenDc);
      IntPtr hBmp = IntPtr.Zero;
      IntPtr oldBmp = IntPtr.Zero;
      try {
        hBmp = bmp.GetHbitmap(Color.FromArgb(0));
        oldBmp = OverlayNative.SelectObject(memDc, hBmp);
        OverlayNative.SIZE size = new OverlayNative.SIZE { cx = bmp.Width, cy = bmp.Height };
        OverlayNative.POINT ptSrc = new OverlayNative.POINT { x = 0, y = 0 };
        OverlayNative.POINT ptDst = new OverlayNative.POINT { x = x, y = y };
        OverlayNative.BLENDFUNCTION blend = new OverlayNative.BLENDFUNCTION {
          BlendOp = OverlayNative.AC_SRC_OVER,
          BlendFlags = 0,
          SourceConstantAlpha = 255,
          AlphaFormat = OverlayNative.AC_SRC_ALPHA
        };
        OverlayNative.UpdateLayeredWindow(Handle, screenDc, ref ptDst, ref size, memDc, ref ptSrc, 0, ref blend, OverlayNative.ULW_ALPHA);
      } finally {
        if (oldBmp != IntPtr.Zero) OverlayNative.SelectObject(memDc, oldBmp);
        if (hBmp != IntPtr.Zero) OverlayNative.DeleteObject(hBmp);
        OverlayNative.DeleteDC(memDc);
        OverlayNative.ReleaseDC(IntPtr.Zero, screenDc);
      }
    }

    static IntPtr GetPrevVisibleWindow(IntPtr hWnd) {
      IntPtr cur = hWnd;
      for (int i = 0; i < 64; i++) {
        cur = OverlayNative.GetWindow(cur, OverlayNative.GW_HWNDPREV);
        if (cur == IntPtr.Zero) return IntPtr.Zero;
        if (OverlayNative.IsWindowVisible(cur)) return cur;
      }
      return IntPtr.Zero;
    }

    void SyncZOrder(OverlayNative.RECT rect) {
      bool isTargetFg = (OverlayNative.GetForegroundWindow() == TargetHwnd);
      bool targetTopmost = (OverlayNative.GetWindowLong(TargetHwnd, OverlayNative.GWL_EXSTYLE) & OverlayNative.WS_EX_TOPMOST) != 0;
      bool shouldBeTopmost = isTargetFg || targetTopmost;
      bool curTopmost = (OverlayNative.GetWindowLong(Handle, OverlayNative.GWL_EXSTYLE) & OverlayNative.WS_EX_TOPMOST) != 0;

      if (shouldBeTopmost) {
        if (!curTopmost) {
          IntPtr prevTop = GetPrevVisibleWindow(TargetHwnd);
          uint showFlags = OverlayNative.SWP_NOMOVE | OverlayNative.SWP_NOSIZE | OverlayNative.SWP_NOACTIVATE | (isShown ? 0u : OverlayNative.SWP_SHOWWINDOW);
          OverlayNative.SetWindowPos(Handle, new IntPtr(-1), 0, 0, 0, 0, showFlags);
          if (prevTop != IntPtr.Zero && prevTop != Handle && (OverlayNative.GetWindowLong(prevTop, OverlayNative.GWL_EXSTYLE) & OverlayNative.WS_EX_TOPMOST) != 0) {
            OverlayNative.SetWindowPos(Handle, prevTop, 0, 0, 0, 0, OverlayNative.SWP_NOMOVE | OverlayNative.SWP_NOSIZE | OverlayNative.SWP_NOACTIVATE);
          }
          isShown = true;
          return;
        }
        if (!isShown) {
          OverlayNative.SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, OverlayNative.SWP_NOMOVE | OverlayNative.SWP_NOSIZE | OverlayNative.SWP_NOZORDER | OverlayNative.SWP_NOACTIVATE | OverlayNative.SWP_SHOWWINDOW);
          isShown = true;
        }
        return;
      }

      if (curTopmost) {
        OverlayNative.SetWindowPos(Handle, new IntPtr(-2), 0, 0, 0, 0, OverlayNative.SWP_NOMOVE | OverlayNative.SWP_NOSIZE | OverlayNative.SWP_NOACTIVATE);
      }

      IntPtr prev = GetPrevVisibleWindow(TargetHwnd);
      if (prev == Handle) {
        if (!isShown) {
          OverlayNative.SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, OverlayNative.SWP_NOMOVE | OverlayNative.SWP_NOSIZE | OverlayNative.SWP_NOZORDER | OverlayNative.SWP_NOACTIVATE | OverlayNative.SWP_SHOWWINDOW);
          isShown = true;
        }
        return;
      }
      IntPtr insertAfter = IntPtr.Zero;
      if (prev != IntPtr.Zero && (OverlayNative.GetWindowLong(prev, OverlayNative.GWL_EXSTYLE) & OverlayNative.WS_EX_TOPMOST) == 0) {
        insertAfter = prev;
      }
      uint flags = OverlayNative.SWP_NOMOVE | OverlayNative.SWP_NOSIZE | OverlayNative.SWP_NOACTIVATE | (isShown ? 0u : OverlayNative.SWP_SHOWWINDOW);
      OverlayNative.SetWindowPos(Handle, insertAfter, 0, 0, 0, 0, flags);
      isShown = true;
    }

    public void UpdateSurface(OverlayNative.RECT rect, OverlayConfig cfg, Image sharedSrc, string imgPath, Color[] accentColors, List<Particle> particles, double t) {
      int w = rect.Right - rect.Left;
      int h = rect.Bottom - rect.Top;
      double op = Math.Max(0.0, Math.Min(0.45, cfg.wallpaperOpacity));
      double mask = Math.Max(0.0, Math.Min(0.90, cfg.centerMask));
      EnsureBackdrop(w, h, sharedSrc, imgPath, op, mask);
      if (!cfg.motionEnabled && staticFrameRendered && isShown && lastLeft == rect.Left && lastTop == rect.Top) {
        SyncZOrder(rect);
        return;
      }
      if (frameBmp == null || frameBmp.Width != w || frameBmp.Height != h) {
        if (frameBmp != null) frameBmp.Dispose();
        frameBmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb);
      }

      double intensity = cfg.motionEnabled ? Math.Max(0.0, Math.Min(1.0, cfg.motionIntensity)) : 0.0;
      string style = string.IsNullOrEmpty(cfg.effectStyle) ? "aurora_motes" : cfg.effectStyle;

      using (Graphics g = Graphics.FromImage(frameBmp)) {
        g.Clear(Color.Transparent);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        if (cachedBackdrop != null) {
          g.DrawImageUnscaled(cachedBackdrop, 0, 0);
        }

        if (intensity > 0.01) {
          Color c0 = accentColors[0 % accentColors.Length];
          Color c1 = accentColors[1 % accentColors.Length];
          Color c2 = accentColors[2 % accentColors.Length];

          if (style == "aurora_motes" || style == "minimal") {
            int glowAlpha = (int)((style == "minimal" ? 34 : 54) * intensity);
            float ox0 = (float)(w * (0.20 + 0.14 * Math.Sin(t * 0.27)));
            float oy0 = (float)(h * (0.18 + 0.10 * Math.Cos(t * 0.21)));
            float ox1 = (float)(w * (0.82 + 0.12 * Math.Cos(t * 0.23)));
            float oy1 = (float)(h * (0.76 + 0.12 * Math.Sin(t * 0.19)));
            DrawGlowOrb(g, ox0, oy0, Math.Min(w, h) * 0.56f, c0, glowAlpha);
            DrawGlowOrb(g, ox1, oy1, Math.Min(w, h) * 0.52f, c1, glowAlpha);
            if (style == "aurora_motes") {
              float ox2 = (float)(w * (0.50 + 0.22 * Math.Sin(t * 0.17 + 1.4)));
              float oy2 = (float)(h * (0.10 + 0.08 * Math.Sin(t * 0.29)));
              DrawGlowOrb(g, ox2, oy2, Math.Min(w, h) * 0.44f, c2, (int)(44 * intensity));
              for (int b = 0; b < 3; b++) {
                Color bc = accentColors[b % accentColors.Length];
                float baseY = h * (0.24f + b * 0.28f);
                float amp = h * 0.06f;
                PointF[] pts = new PointF[6];
                for (int i = 0; i < 6; i++) {
                  float px = (w * i) / 5.0f;
                  float py = baseY + (float)(Math.Sin(t * (0.45 + b * 0.12) + i * 0.9 + b * 2.1) * amp);
                  pts[i] = new PointF(px, py);
                }
                using (Pen pen = new Pen(Color.FromArgb((int)(28 * intensity), bc.R, bc.G, bc.B), Math.Max(22f, h * 0.075f))) {
                  pen.StartCap = LineCap.Round;
                  pen.EndCap = LineCap.Round;
                  g.DrawCurve(pen, pts);
                }
              }
            }
          } else if (style == "streams") {
            for (int i = 0; i < 6; i++) {
              Color sc = accentColors[i % accentColors.Length];
              double progress = ((t * (0.09 + (i % 3) * 0.025)) + i * 0.19) % 1.45 - 0.22;
              float x1 = (float)(progress * (w + h * 0.6)) - h * 0.3f;
              float y1 = -40f;
              float x2 = x1 - h * 0.55f;
              float y2 = h + 40f;
              using (Pen pen = new Pen(Color.FromArgb((int)(34 * intensity), sc.R, sc.G, sc.B), 26f + (i % 3) * 18f)) {
                g.DrawLine(pen, x1, y1, x2, y2);
              }
              using (Pen core = new Pen(Color.FromArgb((int)(52 * intensity), 255, 255, 255), 2.0f)) {
                g.DrawLine(core, x1, y1, x2, y2);
              }
            }
          }

          int count = style == "minimal" ? 8 : (style == "particles" ? 36 : (style == "streams" ? 14 : 22));
          for (int i = 0; i < count; i++) {
            Particle p = particles[i];
            float px = ((p.x + (float)t * p.vx) % 1.0f + 1.0f) % 1.0f * w;
            float py = ((p.y + (float)t * p.vy) % 1.0f + 1.0f) % 1.0f * h;
            float pulse = 0.55f + 0.45f * (float)Math.Sin(t * 1.45 + p.phase);
            Color pc = accentColors[p.colorIdx % accentColors.Length];
            float rad = style == "particles" ? p.r * (0.65f + pulse * 0.45f) : p.r * 0.85f;
            int alpha = (int)((style == "particles" ? 72 : 46) * intensity * pulse);
            DrawGlowOrb(g, px, py, rad, pc, alpha);
            if (style == "particles" || style == "streams") {
              int coreA = (int)(120 * intensity * pulse);
              using (SolidBrush sb = new SolidBrush(Color.FromArgb(Math.Min(255, coreA), 245, 250, 255))) {
                float cr = Math.Max(2f, rad * 0.14f);
                g.FillEllipse(sb, px - cr, py - cr, cr * 2f, cr * 2f);
              }
            }
          }
        }
      }

      lastLeft = rect.Left;
      lastTop = rect.Top;
      PushBitmap(frameBmp, rect.Left, rect.Top);
      staticFrameRendered = true;
      SyncZOrder(rect);
    }

    protected override void Dispose(bool disposing) {
      if (disposing) {
        if (cachedBackdrop != null) { cachedBackdrop.Dispose(); cachedBackdrop = null; }
        if (frameBmp != null) { frameBmp.Dispose(); frameBmp = null; }
      }
      base.Dispose(disposing);
    }
  }

  public class CodexOverlayForm : Form {
    const int MAX_OVERLAY_WINDOWS = 4;

    readonly string configPath;
    readonly Timer timer;
    readonly JavaScriptSerializer serializer = new JavaScriptSerializer();
    readonly List<Particle> particles = new List<Particle>();
    readonly Random rng = new Random(4219);
    readonly Stopwatch clock = Stopwatch.StartNew();
    readonly Dictionary<IntPtr, OverlaySurfaceForm> surfaces = new Dictionary<IntPtr, OverlaySurfaceForm>();

    OverlayConfig cfg = new OverlayConfig();
    DateTime lastConfigWrite = DateTime.MinValue;
    DateTime lastProcessScan = DateTime.MinValue;
    List<IntPtr> cachedTargets = new List<IntPtr>();
    readonly Dictionary<string, Image> imageCache = new Dictionary<string, Image>(StringComparer.OrdinalIgnoreCase);
    readonly List<MemoryStream> imageStreams = new List<MemoryStream>();
    Color[] accentColors = new Color[] { Color.FromArgb(110, 162, 255), Color.FromArgb(155, 135, 245), Color.FromArgb(56, 189, 248) };

    public CodexOverlayForm(string configFile) {
      configPath = configFile;
      FormBorderStyle = FormBorderStyle.None;
      ShowInTaskbar = false;
      Bounds = new Rectangle(-32000, -32000, 1, 1);
      InitParticles();
      ReloadConfig(true);
      timer = new Timer();
      timer.Interval = 50;
      timer.Tick += OnTick;
      timer.Start();
    }

    protected override void SetVisibleCore(bool value) {
      base.SetVisibleCore(false);
    }

    void InitParticles() {
      particles.Clear();
      for (int i = 0; i < 36; i++) {
        particles.Add(new Particle {
          x = (float)rng.NextDouble(),
          y = (float)rng.NextDouble(),
          r = 10f + (float)rng.NextDouble() * 34f,
          vx = (float)(rng.NextDouble() - 0.5) * 0.018f,
          vy = -0.012f - (float)rng.NextDouble() * 0.028f,
          phase = (float)(rng.NextDouble() * Math.PI * 2.0),
          colorIdx = i
        });
      }
    }

    static Color ParseHex(string hex, Color fallback) {
      if (string.IsNullOrEmpty(hex)) return fallback;
      string s = hex.Trim().TrimStart('#');
      if (s.Length >= 6) {
        try {
          int r = Convert.ToInt32(s.Substring(0, 2), 16);
          int g = Convert.ToInt32(s.Substring(2, 2), 16);
          int b = Convert.ToInt32(s.Substring(4, 2), 16);
          return Color.FromArgb(255, r, g, b);
        } catch { }
      }
      return fallback;
    }

    Image GetCachedImage(string imgPath) {
      string p = imgPath ?? "";
      if (string.IsNullOrEmpty(p) || !File.Exists(p)) return null;
      Image existing;
      if (imageCache.TryGetValue(p, out existing)) return existing;
      if (imageCache.Count >= 12) {
        DisposeImageCache();
      }
      try {
        byte[] raw = File.ReadAllBytes(p);
        MemoryStream ms = new MemoryStream(raw);
        Image img = Image.FromStream(ms);
        imageCache[p] = img;
        imageStreams.Add(ms);
        return img;
      } catch {
        return null;
      }
    }

    void DisposeImageCache() {
      foreach (Image img in imageCache.Values) {
        try { img.Dispose(); } catch { }
      }
      imageCache.Clear();
      foreach (MemoryStream ms in imageStreams) {
        try { ms.Dispose(); } catch { }
      }
      imageStreams.Clear();
    }

    Color[] ParseAccents(string[] hexList, Color[] fallback) {
      if (hexList == null || hexList.Length == 0) return fallback;
      Color[] next = new Color[hexList.Length];
      for (int i = 0; i < hexList.Length; i++) next[i] = ParseHex(hexList[i], Color.FromArgb(110, 162, 255));
      return next;
    }

    void ReloadConfig(bool force) {
      if (string.IsNullOrEmpty(configPath) || !File.Exists(configPath)) return;
      try {
        DateTime wt = File.GetLastWriteTimeUtc(configPath);
        if (!force && wt == lastConfigWrite) return;
        lastConfigWrite = wt;
        string json = File.ReadAllText(configPath);
        OverlayConfig parsed = serializer.Deserialize<OverlayConfig>(json);
        if (parsed == null) return;
        cfg = parsed;
        accentColors = ParseAccents(cfg.accents, accentColors);
        foreach (OverlaySurfaceForm sf in surfaces.Values) sf.InvalidateStatic();
        lastProcessScan = DateTime.MinValue;
      } catch { }
    }

    TargetApp[] GetEffectiveTargets() {
      if (cfg.targetApps != null && cfg.targetApps.Length > 0) return cfg.targetApps;
      return new TargetApp[] {
        new TargetApp { processName = "Codex", titleContains = "", label = "Codex" },
        new TargetApp { processName = "ChatGPT", titleContains = "", label = "Codex / ChatGPT" },
        new TargetApp { processName = "Gemini", titleContains = "", label = "Gemini Desktop" }
      };
    }

    static string NormalizeProcName(string name) {
      if (string.IsNullOrEmpty(name)) return "";
      string s = name.Trim();
      if (s.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) s = s.Substring(0, s.Length - 4);
      return s;
    }

    static string ReadWindowTitle(IntPtr hWnd) {
      int len = OverlayNative.GetWindowTextLength(hWnd);
      if (len <= 0) return "";
      StringBuilder sb = new StringBuilder(len + 1);
      OverlayNative.GetWindowText(hWnd, sb, sb.Capacity);
      return sb.ToString();
    }

    bool IsSurfaceHandle(IntPtr hWnd) {
      foreach (OverlaySurfaceForm sf in surfaces.Values) {
        if (sf.Handle == hWnd) return true;
      }
      return false;
    }

    bool WindowMatchesTargets(IntPtr hWnd, TargetApp[] targets, out OverlayNative.RECT rect, out TargetApp matched) {
      rect = new OverlayNative.RECT();
      matched = null;
      if (hWnd == IntPtr.Zero || hWnd == Handle || IsSurfaceHandle(hWnd) || !OverlayNative.IsWindowVisible(hWnd) || OverlayNative.IsIconic(hWnd)) return false;
      if (!OverlayNative.GetWindowRect(hWnd, out rect) || (rect.Right - rect.Left) < 240 || (rect.Bottom - rect.Top) < 180) return false;
      string title = ReadWindowTitle(hWnd);
      if (title.IndexOf("WE Wallpaper Bridge", StringComparison.OrdinalIgnoreCase) >= 0) return false;
      uint pid;
      OverlayNative.GetWindowThreadProcessId(hWnd, out pid);
      if (pid == 0) return false;
      string procName = "";
      try {
        using (Process p = Process.GetProcessById((int)pid)) {
          procName = p.ProcessName ?? "";
        }
      } catch {
        return false;
      }
      foreach (TargetApp t in targets) {
        if (t == null) continue;
        string wantProc = NormalizeProcName(t.processName);
        if (string.IsNullOrEmpty(wantProc)) continue;
        if (!string.Equals(procName, wantProc, StringComparison.OrdinalIgnoreCase)) continue;
        if (!string.IsNullOrEmpty(t.titleContains) &&
            title.IndexOf(t.titleContains, StringComparison.OrdinalIgnoreCase) < 0) {
          continue;
        }
        matched = t;
        return true;
      }
      return false;
    }

    List<IntPtr> FindAllTargetWindows() {
      TargetApp[] targets = GetEffectiveTargets();
      if ((DateTime.UtcNow - lastProcessScan).TotalMilliseconds >= 650) {
        lastProcessScan = DateTime.UtcNow;
        List<IntPtr> found = new List<IntPtr>();
        HashSet<IntPtr> seen = new HashSet<IntPtr>();

        IntPtr fg = OverlayNative.GetForegroundWindow();
        OverlayNative.RECT dummy;
        TargetApp dummyTarget;
        if (fg != IntPtr.Zero && WindowMatchesTargets(fg, targets, out dummy, out dummyTarget)) {
          seen.Add(fg);
          found.Add(fg);
        }
        try {
          foreach (TargetApp t in targets) {
            if (found.Count >= MAX_OVERLAY_WINDOWS) break;
            if (t == null) continue;
            string wantProc = NormalizeProcName(t.processName);
            if (string.IsNullOrEmpty(wantProc)) continue;
            Process[] procs = Process.GetProcessesByName(wantProc);
            foreach (Process p in procs) {
              try {
                if (found.Count >= MAX_OVERLAY_WINDOWS) break;
                IntPtr h = p.MainWindowHandle;
                if (h != IntPtr.Zero && !seen.Contains(h) && WindowMatchesTargets(h, targets, out dummy, out dummyTarget)) {
                  seen.Add(h);
                  found.Add(h);
                }
              } catch { }
              finally { p.Dispose(); }
            }
          }
        } catch { }
        cachedTargets = found;
      }
      return cachedTargets;
    }

    void ClearSurfaces() {
      foreach (OverlaySurfaceForm sf in surfaces.Values) {
        sf.HideSurface();
        sf.Dispose();
      }
      surfaces.Clear();
    }

    void OnTick(object sender, EventArgs e) {
      ReloadConfig(false);
      if (!cfg.enabled || (cfg.wallpaperOpacity <= 0.005 && (!cfg.motionEnabled || cfg.motionIntensity <= 0.01))) {
        foreach (OverlaySurfaceForm sf in surfaces.Values) sf.HideSurface();
        return;
      }

      List<IntPtr> active = FindAllTargetWindows();
      HashSet<IntPtr> activeSet = new HashSet<IntPtr>(active);
      List<IntPtr> toRemove = new List<IntPtr>();
      foreach (IntPtr key in surfaces.Keys) {
        if (!activeSet.Contains(key)) toRemove.Add(key);
      }
      foreach (IntPtr key in toRemove) {
        surfaces[key].HideSurface();
        surfaces[key].Dispose();
        surfaces.Remove(key);
      }

      TargetApp[] targets = GetEffectiveTargets();
      double t = clock.Elapsed.TotalSeconds;
      foreach (IntPtr hwnd in active) {
        OverlayNative.RECT rect;
        TargetApp matched;
        if (!WindowMatchesTargets(hwnd, targets, out rect, out matched)) {
          if (surfaces.ContainsKey(hwnd)) surfaces[hwnd].HideSurface();
          continue;
        }
        OverlayConfig eff = cfg;
        string effImgPath = cfg.imagePath ?? "";
        Color[] effAccents = accentColors;
        if (matched != null && matched.profile != null) {
          AppProfile pr = matched.profile;
          if (pr.enabled.HasValue && !pr.enabled.Value) {
            if (surfaces.ContainsKey(hwnd)) surfaces[hwnd].HideSurface();
            continue;
          }
          eff = new OverlayConfig {
            enabled = true,
            imagePath = !string.IsNullOrEmpty(pr.imagePath) ? pr.imagePath : cfg.imagePath,
            wallpaperOpacity = pr.wallpaperOpacity.HasValue ? pr.wallpaperOpacity.Value : cfg.wallpaperOpacity,
            centerMask = pr.centerMask.HasValue ? pr.centerMask.Value : cfg.centerMask,
            motionEnabled = pr.motionEnabled.HasValue ? pr.motionEnabled.Value : cfg.motionEnabled,
            motionIntensity = pr.motionIntensity.HasValue ? pr.motionIntensity.Value : cfg.motionIntensity,
            effectStyle = !string.IsNullOrEmpty(pr.effectStyle) ? pr.effectStyle : cfg.effectStyle,
            palette = (pr.palette != null && pr.palette.Length > 0) ? pr.palette : cfg.palette,
            accents = (pr.accents != null && pr.accents.Length > 0) ? pr.accents : cfg.accents,
            title = !string.IsNullOrEmpty(pr.title) ? pr.title : cfg.title
          };
          effImgPath = eff.imagePath ?? "";
          effAccents = ParseAccents(eff.accents, accentColors);
        }
        if (eff.wallpaperOpacity <= 0.005 && (!eff.motionEnabled || eff.motionIntensity <= 0.01)) {
          if (surfaces.ContainsKey(hwnd)) surfaces[hwnd].HideSurface();
          continue;
        }
        OverlaySurfaceForm sf;
        if (!surfaces.TryGetValue(hwnd, out sf)) {
          sf = new OverlaySurfaceForm(hwnd);
          surfaces[hwnd] = sf;
        }
        sf.UpdateSurface(rect, eff, GetCachedImage(effImgPath), effImgPath, effAccents, particles, t);
      }
    }

    protected override void OnFormClosed(FormClosedEventArgs e) {
      timer.Stop();
      ClearSurfaces();
      DisposeImageCache();
      base.OnFormClosed(e);
    }

    public static void EnableDpi() {
      try { OverlayNative.SetProcessDPIAware(); } catch { }
    }
  }
}
'@

Add-Type -TypeDefinition $source -ReferencedAssemblies @("System.Windows.Forms", "System.Drawing", "System.Web.Extensions")
[WeWallpaperBridge.CodexOverlayForm]::EnableDpi()
[System.Windows.Forms.Application]::EnableVisualStyles()
$form = New-Object WeWallpaperBridge.CodexOverlayForm($ConfigFile)
try {
  [System.Windows.Forms.Application]::Run()
} finally {
  $form.Dispose()
  try { $mutex.ReleaseMutex() } catch { }
  $mutex.Dispose()
}
