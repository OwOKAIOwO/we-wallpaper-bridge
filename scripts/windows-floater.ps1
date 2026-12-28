param(
  [string]$PanelUrl = "http://127.0.0.1:43196/?client=codex",
  [string]$ApiBase = "http://127.0.0.1:43196",
  [string]$StateFile = "",
  [string]$ConfigFile = "",
  [switch]$WatchCodex,
  [switch]$LaunchCodex
)

$ErrorActionPreference = "Stop"

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, "Local\WEWallpaperBridgeFloater", [ref]$createdNew)
if (-not $createdNew) {
  exit 0
}

function New-UnicodeString([int[]]$codes) {
  return -join ($codes | ForEach-Object { [char]$_ })
}

$isZh = [System.Globalization.CultureInfo]::CurrentUICulture.Name -match "^zh"
if ($isZh) {
  $L_PILL      = "WE " + (New-UnicodeString @(0x58C1, 0x7EB8))
  $L_OPEN      = New-UnicodeString @(0x6253, 0x5F00, 0x63A7, 0x5236, 0x9762, 0x677F)
  $L_SYNC      = New-UnicodeString @(0x4E00, 0x952E, 0x540C, 0x6B65, 0x5E76, 0x590D, 0x5236, 0x20, 0x43, 0x6F, 0x64, 0x65, 0x78, 0x20, 0x4E3B, 0x9898)
  $L_OVERLAY   = New-UnicodeString @(0x5F00, 0x5173, 0x20, 0x43, 0x6F, 0x64, 0x65, 0x78, 0x20, 0x80CC, 0x666F, 0x52A8, 0x6548, 0x53E0, 0x52A0)
  $L_OVL_ON    = New-UnicodeString @(0x5DF2, 0x5F00, 0x542F, 0x20, 0x43, 0x6F, 0x64, 0x65, 0x78, 0x20, 0x80CC, 0x666F, 0x52A8, 0x6548, 0x53E0, 0x52A0)
  $L_OVL_OFF   = New-UnicodeString @(0x5DF2, 0x5173, 0x95ED, 0x20, 0x43, 0x6F, 0x64, 0x65, 0x78, 0x20, 0x80CC, 0x666F, 0x52A8, 0x6548, 0x53E0, 0x52A0)
  $L_WATCH     = New-UnicodeString @(0x968F, 0x20, 0x43, 0x6F, 0x64, 0x65, 0x78, 0x20, 0x81EA, 0x52A8, 0x663E, 0x9690)
  $L_LAUNCH    = New-UnicodeString @(0x542F, 0x52A8, 0x20, 0x43, 0x6F, 0x64, 0x65, 0x78)
  $L_QUIT      = New-UnicodeString @(0x9000, 0x51FA)
  $L_SYNC_OK   = New-UnicodeString @(0x5DF2, 0x590D, 0x5236, 0x20, 0x63, 0x6F, 0x64, 0x65, 0x78, 0x2D, 0x74, 0x68, 0x65, 0x6D, 0x65, 0x2D, 0x76, 0x31, 0xFF0C, 0x5728, 0x20, 0x43, 0x6F, 0x64, 0x65, 0x78, 0x20, 0x5916, 0x89C2, 0x5BFC, 0x5165, 0x6846, 0x53F3, 0x952E, 0x7C98, 0x8D34, 0x5373, 0x53EF, 0x3002)
  $L_SYNC_ERR  = New-UnicodeString @(0x540C, 0x6B65, 0x5931, 0x8D25, 0xFF1A)
} else {
  $L_PILL      = "WE Panel"
  $L_OPEN      = "Open Control Panel"
  $L_SYNC      = "Quick Sync & Copy Codex Theme"
  $L_OVERLAY   = "Toggle Codex Live Background"
  $L_OVL_ON    = "Codex live background overlay enabled"
  $L_OVL_OFF   = "Codex live background overlay hidden"
  $L_WATCH     = "Auto-show with Codex"
  $L_LAUNCH    = "Launch Codex"
  $L_QUIT      = "Quit"
  $L_SYNC_OK   = "Copied codex-theme-v1. Right-click > Paste in Codex Settings > Appearance > Import."
  $L_SYNC_ERR  = "Sync failed: "
}

$win32Src = @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;

public static class WeFloaterWin32 {
  delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  const int SW_SHOW = 5;
  const int SW_RESTORE = 9;
  static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
  static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);
  const uint SWP_NOMOVE = 0x0002;
  const uint SWP_NOSIZE = 0x0001;

  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int x, y; }
  [StructLayout(LayoutKind.Sequential)] public struct SIZE { public int cx, cy; }
  [StructLayout(LayoutKind.Sequential, Pack = 1)]
  public struct BLENDFUNCTION {
    public byte BlendOp;
    public byte BlendFlags;
    public byte SourceConstantAlpha;
    public byte AlphaFormat;
  }

  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr hWnd);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
  [DllImport("user32.dll")] public static extern bool UpdateLayeredWindow(IntPtr hwnd, IntPtr hdcDst, ref POINT pptDst, ref SIZE psize, IntPtr hdcSrc, ref POINT pprSrc, int crKey, ref BLENDFUNCTION pblend, int dwFlags);
  [DllImport("user32.dll")] public static extern IntPtr GetDC(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);
  [DllImport("gdi32.dll")] public static extern IntPtr CreateCompatibleDC(IntPtr hDC);
  [DllImport("gdi32.dll")] public static extern bool DeleteDC(IntPtr hDC);
  [DllImport("gdi32.dll")] public static extern IntPtr SelectObject(IntPtr hDC, IntPtr hObj);
  [DllImport("gdi32.dll")] public static extern bool DeleteObject(IntPtr hObj);

  public static void EnableDpi() {
    try { SetProcessDPIAware(); } catch { }
  }

  public static bool FocusWindowByTitleContains(string needle, IntPtr excludeHwnd) {
    if (string.IsNullOrEmpty(needle)) return false;
    IntPtr found = IntPtr.Zero;
    EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
      if (hWnd == excludeHwnd || !IsWindowVisible(hWnd)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      StringBuilder sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      if (sb.ToString().IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0) {
        found = hWnd;
        return false;
      }
      return true;
    }, IntPtr.Zero);

    if (found == IntPtr.Zero) return false;
    ShowWindow(found, IsIconic(found) ? SW_RESTORE : SW_SHOW);
    SetWindowPos(found, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
    SetWindowPos(found, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
    BringWindowToTop(found);
    SetForegroundWindow(found);
    return true;
  }
}

public class WeLiquidPillForm : Form {
  const int WS_POPUP = unchecked((int)0x80000000);
  const int WS_EX_LAYERED = 0x00080000;
  const int WS_EX_TOOLWINDOW = 0x00000080;
  const int WS_EX_TOPMOST = 0x00000008;
  const int ULW_ALPHA = 2;
  const byte AC_SRC_OVER = 0;
  const byte AC_SRC_ALPHA = 1;

  readonly float dpiScale;
  string pillText = "WE Panel";
  bool hovered = false;

  public WeLiquidPillForm(string label) {
    pillText = string.IsNullOrEmpty(label) ? "WE Panel" : label;
    using (Graphics g = Graphics.FromHwnd(IntPtr.Zero)) {
      dpiScale = Math.Max(1.0f, Math.Min(3.0f, g.DpiX / 96.0f));
    }
    FormBorderStyle = FormBorderStyle.None;
    ShowInTaskbar = false;
    TopMost = true;
    StartPosition = FormStartPosition.Manual;
    Cursor = Cursors.Hand;
    Size = new Size((int)Math.Round(128 * dpiScale), (int)Math.Round(46 * dpiScale));
    MouseEnter += delegate { hovered = true; Redraw(); };
    MouseLeave += delegate { hovered = false; Redraw(); };
    LocationChanged += delegate { if (IsHandleCreated && Visible) Redraw(); };
    Shown += delegate { Redraw(); };
  }

  protected override bool ShowWithoutActivation { get { return true; } }

  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams;
      cp.Style = WS_POPUP;
      cp.ExStyle = WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TOPMOST;
      return cp;
    }
  }

  static GraphicsPath RoundedRect(float x, float y, float w, float h, float r) {
    float d = Math.Min(Math.Min(w, h), r * 2f);
    GraphicsPath p = new GraphicsPath();
    p.AddArc(x, y, d, d, 180, 90);
    p.AddArc(x + w - d, y, d, d, 270, 90);
    p.AddArc(x + w - d, y + h - d, d, d, 0, 90);
    p.AddArc(x, y + h - d, d, d, 90, 90);
    p.CloseFigure();
    return p;
  }

  public void SetLabel(string label) {
    pillText = string.IsNullOrEmpty(label) ? "WE Panel" : label;
    if (IsHandleCreated) Redraw();
  }

  public void Redraw() {
    if (!IsHandleCreated) return;
    int w = Width;
    int h = Height;
    if (w < 8 || h < 8) return;
    float s = dpiScale;
    float pad = 5f * s;
    float px = pad;
    float py = 3.5f * s;
    float pw = w - pad * 2f;
    float ph = h - pad * 2f;
    float pr = ph * 0.5f;

    using (Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppPArgb)) {
      using (Graphics g = Graphics.FromImage(bmp)) {
        g.Clear(Color.Transparent);
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.PixelOffsetMode = PixelOffsetMode.HighQuality;
        g.CompositingQuality = CompositingQuality.HighQuality;
        g.TextRenderingHint = TextRenderingHint.AntiAliasGridFit;

        for (int i = 3; i >= 1; i--) {
          float spread = i * 1.4f * s;
          int sa = hovered ? 16 : 12;
          using (GraphicsPath sp = RoundedRect(px - spread * 0.5f, py + 1.8f * s - spread * 0.25f, pw + spread, ph + spread * 0.7f, pr + spread * 0.5f))
          using (SolidBrush sb = new SolidBrush(Color.FromArgb(sa, 3, 7, 20))) {
            g.FillPath(sb, sp);
          }
        }

        using (GraphicsPath body = RoundedRect(px, py, pw, ph, pr)) {
          using (LinearGradientBrush grad = new LinearGradientBrush(
            new RectangleF(px, py, pw, ph),
            Color.FromArgb(hovered ? 156 : 116, 22, 34, 66),
            Color.FromArgb(hovered ? 134 : 94, 36, 54, 102),
            24f
          )) {
            g.FillPath(grad, body);
          }

          Region saved = g.Clip;
          g.SetClip(body);
          using (LinearGradientBrush sheen = new LinearGradientBrush(
            new RectangleF(px, py, pw, ph * 0.58f),
            Color.FromArgb(hovered ? 142 : 118, 255, 255, 255),
            Color.FromArgb(6, 255, 255, 255),
            90f
          )) {
            g.FillRectangle(sheen, px, py, pw, ph * 0.54f);
          }
          using (Pen caustic = new Pen(Color.FromArgb(96, 175, 218, 255), 1.1f * s)) {
            g.DrawArc(caustic, px + 8f * s, py + ph - 11f * s, pw - 16f * s, 9f * s, 0, 180);
          }
          g.Clip = saved;

          using (Pen rim = new Pen(Color.FromArgb(hovered ? 248 : 226, 206, 232, 255), 1.15f * s)) {
            g.DrawPath(rim, body);
          }
        }

        float orbSize = 14f * s;
        float orbX = px + 11f * s;
        float orbY = py + (ph - orbSize) * 0.5f;
        using (GraphicsPath haloPath = new GraphicsPath()) {
          haloPath.AddEllipse(orbX - 3.5f * s, orbY - 3.5f * s, orbSize + 7f * s, orbSize + 7f * s);
          using (PathGradientBrush pgb = new PathGradientBrush(haloPath)) {
            pgb.CenterColor = Color.FromArgb(120, 139, 92, 246);
            pgb.SurroundColors = new Color[] { Color.FromArgb(0, 139, 92, 246) };
            g.FillPath(pgb, haloPath);
          }
        }
        using (LinearGradientBrush orb = new LinearGradientBrush(
          new RectangleF(orbX, orbY, orbSize, orbSize),
          Color.FromArgb(255, 96, 186, 255),
          Color.FromArgb(255, 167, 139, 250),
          45f
        )) {
          g.FillEllipse(orb, orbX, orbY, orbSize, orbSize);
        }
        using (SolidBrush spec = new SolidBrush(Color.FromArgb(215, 255, 255, 255))) {
          g.FillEllipse(spec, orbX + 3f * s, orbY + 2.3f * s, 4.2f * s, 3f * s);
        }

        using (Font font = new Font("Segoe UI", 9.2f, FontStyle.Bold, GraphicsUnit.Point))
        using (SolidBrush ts = new SolidBrush(Color.FromArgb(140, 6, 10, 24)))
        using (SolidBrush tb = new SolidBrush(Color.FromArgb(255, 246, 250, 255)))
        using (StringFormat sf = new StringFormat()) {
          sf.LineAlignment = StringAlignment.Center;
          sf.Alignment = StringAlignment.Near;
          sf.Trimming = StringTrimming.EllipsisCharacter;
          sf.FormatFlags = StringFormatFlags.NoWrap;
          RectangleF tr = new RectangleF(orbX + orbSize + 7f * s, py - 0.5f * s, pw - (orbSize + 24f * s), ph);
          RectangleF tsr = new RectangleF(tr.X, tr.Y + 1f * s, tr.Width, tr.Height);
          g.DrawString(pillText, font, ts, tsr, sf);
          g.DrawString(pillText, font, tb, tr, sf);
        }
      }

      IntPtr screenDc = WeFloaterWin32.GetDC(IntPtr.Zero);
      IntPtr memDc = WeFloaterWin32.CreateCompatibleDC(screenDc);
      IntPtr hBmp = IntPtr.Zero;
      IntPtr oldBmp = IntPtr.Zero;
      try {
        hBmp = bmp.GetHbitmap(Color.FromArgb(0));
        oldBmp = WeFloaterWin32.SelectObject(memDc, hBmp);
        WeFloaterWin32.SIZE size = new WeFloaterWin32.SIZE { cx = w, cy = h };
        WeFloaterWin32.POINT ptSrc = new WeFloaterWin32.POINT { x = 0, y = 0 };
        WeFloaterWin32.POINT ptDst = new WeFloaterWin32.POINT { x = Left, y = Top };
        WeFloaterWin32.BLENDFUNCTION blend = new WeFloaterWin32.BLENDFUNCTION {
          BlendOp = AC_SRC_OVER,
          BlendFlags = 0,
          SourceConstantAlpha = 255,
          AlphaFormat = AC_SRC_ALPHA
        };
        WeFloaterWin32.UpdateLayeredWindow(Handle, screenDc, ref ptDst, ref size, memDc, ref ptSrc, 0, ref blend, ULW_ALPHA);
      } finally {
        if (oldBmp != IntPtr.Zero) WeFloaterWin32.SelectObject(memDc, oldBmp);
        if (hBmp != IntPtr.Zero) WeFloaterWin32.DeleteObject(hBmp);
        WeFloaterWin32.DeleteDC(memDc);
        WeFloaterWin32.ReleaseDC(IntPtr.Zero, screenDc);
      }
    }
  }
}
'@
Add-Type -TypeDefinition $win32Src -ReferencedAssemblies @("System.Windows.Forms", "System.Drawing")
[WeFloaterWin32]::EnableDpi()
$script:lastLaunchUtc = [DateTime]::MinValue

function Open-PanelWindow([string]$url) {
  $exclude = if ($null -ne $form -and $form.IsHandleCreated) { $form.Handle } else { [IntPtr]::Zero }
  if ([WeFloaterWin32]::FocusWindowByTitleContains("WE Wallpaper Bridge", $exclude)) {
    return
  }
  $now = [DateTime]::UtcNow
  if (($now - $script:lastLaunchUtc).TotalMilliseconds -lt 1500) {
    return
  }
  $script:lastLaunchUtc = $now
  $browsers = @(
    "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    "C:\Program Files\Google\Chrome\Application\chrome.exe"
  )
  foreach ($exe in $browsers) {
    if (Test-Path $exe) {
      Start-Process -FilePath $exe -ArgumentList @("--app=$url", "--window-size=1140,860") | Out-Null
      return
    }
  }
  Start-Process -FilePath "rundll32.exe" -ArgumentList @("url.dll,FileProtocolHandler", $url) | Out-Null
}

function Launch-CodexDesktop {
  try {
    $pfn = Get-AppxPackage OpenAI.Codex | Sort-Object Version -Descending | Select-Object -First 1 -ExpandProperty PackageFamilyName
    if ($pfn) {
      Start-Process -FilePath "explorer.exe" -ArgumentList @("shell:AppsFolder\$pfn!App") | Out-Null
    }
  } catch {
    # ignore launch failure
  }
}

function Get-TargetProcessNames {
  $defaults = @("Codex", "ChatGPT", "Gemini")
  if (-not $ConfigFile -or -not (Test-Path $ConfigFile)) {
    return $defaults
  }
  try {
    $cfg = Get-Content -Path $ConfigFile -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($null -ne $cfg.targetApps -and @($cfg.targetApps).Count -gt 0) {
      $names = @($cfg.targetApps | ForEach-Object {
        $n = [string]$_.processName
        if ($n) { $n.Trim() -replace "\.exe$", "" }
      } | Where-Object { $_ })
      if ($names.Count -gt 0) { return $names }
    }
  } catch {
    # fall back to defaults
  }
  return $defaults
}

function Test-CodexGuiRunning {
  try {
    $targets = Get-TargetProcessNames
    $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
      $pn = $_.ProcessName
      ($targets | Where-Object { $_ -ieq $pn }) -and $_.MainWindowHandle -ne [IntPtr]::Zero
    }
    return ($null -ne $procs -and @($procs).Count -gt 0)
  } catch {
    return $false
  }
}

function New-RoundedRectPath([int]$x, [int]$y, [int]$w, [int]$h, [int]$r) {
  $d = $r * 2
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function Save-PillPosition([int]$x, [int]$y) {
  if (-not $StateFile) { return }
  try {
    $dir = Split-Path -Parent $StateFile
    if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
    (@{ x = $x; y = $y } | ConvertTo-Json -Compress) | Set-Content -Path $StateFile -Encoding UTF8
  } catch {
    # ignore save errors
  }
}

function Get-InitialPosition([int]$w, [int]$h) {
  $wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $defaultPt = New-Object System.Drawing.Point(($wa.Right - $w - 28), ($wa.Top + 76))
  if ($StateFile -and (Test-Path $StateFile)) {
    try {
      $saved = Get-Content -Path $StateFile -Raw | ConvertFrom-Json
      $sx = [int]$saved.x
      $sy = [int]$saved.y
      $vs = [System.Windows.Forms.SystemInformation]::VirtualScreen
      if ($sx -ge $vs.Left -and $sy -ge $vs.Top -and ($sx + $w) -le $vs.Right -and ($sy + $h) -le $vs.Bottom) {
        return New-Object System.Drawing.Point($sx, $sy)
      }
    } catch {
      # fall back to default
    }
  }
  return $defaultPt
}

function New-TrayIcon {
  $bmp = New-Object System.Drawing.Bitmap(16, 16)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.Clear([System.Drawing.Color]::Transparent)
  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    (New-Object System.Drawing.Rectangle(0, 0, 16, 16)),
    [System.Drawing.Color]::FromArgb(255, 59, 130, 246),
    [System.Drawing.Color]::FromArgb(255, 139, 92, 246),
    45
  )
  $bgPath = New-RoundedRectPath 1 1 14 14 4
  $g.FillPath($bgBrush, $bgPath)
  $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 234, 240, 255))
  $g.FillEllipse($dotBrush, 5, 5, 6, 6)
  $dotBrush.Dispose(); $bgPath.Dispose(); $bgBrush.Dispose(); $g.Dispose()
  return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}

if ($LaunchCodex) {
  Launch-CodexDesktop
}

[System.Windows.Forms.Application]::EnableVisualStyles()

$form = New-Object WeLiquidPillForm($L_PILL)
$form.Location = Get-InitialPosition $form.Width $form.Height

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = New-TrayIcon
$tray.Text = "WE Wallpaper Bridge"
$tray.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miOpen = $menu.Items.Add($L_OPEN)
$miSync = $menu.Items.Add($L_SYNC)
$miOverlay = $menu.Items.Add($L_OVERLAY)
$null = $menu.Items.Add("-")
$miWatch = New-Object System.Windows.Forms.ToolStripMenuItem($L_WATCH)
$miWatch.CheckOnClick = $true
$miWatch.Checked = $WatchCodex.IsPresent
$null = $menu.Items.Add($miWatch)
$miLaunch = $menu.Items.Add($L_LAUNCH)
$null = $menu.Items.Add("-")
$miQuit = $menu.Items.Add($L_QUIT)

$form.ContextMenuStrip = $menu
$tray.ContextMenuStrip = $menu

$miOpen.Add_Click({ Open-PanelWindow $PanelUrl })
$miLaunch.Add_Click({ Launch-CodexDesktop })
$miSync.Add_Click({
  try {
    $null = Invoke-RestMethod -Method Post -Uri "$ApiBase/api/codex/apply" -ContentType "application/json" -Body '{"copyToClipboard":true,"applyCliConfig":true}' -TimeoutSec 15
    $tray.ShowBalloonTip(3500, "WE Wallpaper Bridge", $L_SYNC_OK, [System.Windows.Forms.ToolTipIcon]::Info)
  } catch {
    $tray.ShowBalloonTip(3500, "WE Wallpaper Bridge", ($L_SYNC_ERR + $_.Exception.Message), [System.Windows.Forms.ToolTipIcon]::Error)
  }
})
$miOverlay.Add_Click({
  try {
    $res = Invoke-RestMethod -Method Post -Uri "$ApiBase/api/codex/overlay" -ContentType "application/json" -Body '{"toggle":true}' -TimeoutSec 10
    $msg = if ($res.overlay.enabled) { $L_OVL_ON } else { $L_OVL_OFF }
    $tray.ShowBalloonTip(2500, "WE Wallpaper Bridge", $msg, [System.Windows.Forms.ToolTipIcon]::Info)
  } catch {
    $tray.ShowBalloonTip(3000, "WE Wallpaper Bridge", ($L_SYNC_ERR + $_.Exception.Message), [System.Windows.Forms.ToolTipIcon]::Error)
  }
})
$tray.Add_DoubleClick({ Open-PanelWindow $PanelUrl })

$script:dragging = $false
$script:moved = $false
$script:dragStart = New-Object System.Drawing.Point(0, 0)
$script:formStart = New-Object System.Drawing.Point(0, 0)

$form.Add_MouseDown({
  param($sender, $e)
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) {
    $script:dragging = $true
    $script:moved = $false
    $script:dragStart = [System.Windows.Forms.Cursor]::Position
    $script:formStart = $sender.Location
  }
})

$form.Add_MouseMove({
  param($sender, $e)
  if ($script:dragging) {
    $cur = [System.Windows.Forms.Cursor]::Position
    $dx = $cur.X - $script:dragStart.X
    $dy = $cur.Y - $script:dragStart.Y
    if ([Math]::Abs($dx) -ge 5 -or [Math]::Abs($dy) -ge 5) {
      $script:moved = $true
      $sender.Location = New-Object System.Drawing.Point(($script:formStart.X + $dx), ($script:formStart.Y + $dy))
    }
  }
})

$form.Add_MouseUp({
  param($sender, $e)
  if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left -and $script:dragging) {
    $script:dragging = $false
    if ($script:moved) {
      Save-PillPosition $sender.Location.X $sender.Location.Y
    } else {
      Open-PanelWindow $PanelUrl
    }
  }
})

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 1500
$timer.Add_Tick({
  if ($miWatch.Checked) {
    if (Test-CodexGuiRunning) {
      if (-not $form.Visible) { $form.Show() }
    } else {
      if ($form.Visible) { $form.Hide() }
    }
  } else {
    if (-not $form.Visible) { $form.Show() }
  }
})

$miWatch.Add_CheckedChanged({
  if (-not $miWatch.Checked) {
    if (-not $form.Visible) { $form.Show() }
  } elseif (-not (Test-CodexGuiRunning)) {
    if ($form.Visible) { $form.Hide() }
  }
})

$script:exiting = $false
$miQuit.Add_Click({
  $script:exiting = $true
  $timer.Stop()
  $tray.Visible = $false
  $tray.Dispose()
  $form.Close()
  [System.Windows.Forms.Application]::Exit()
})

$form.Add_FormClosed({
  $timer.Stop()
  $tray.Visible = $false
  $tray.Dispose()
  $mutex.ReleaseMutex()
  $mutex.Dispose()
})

$form.Add_Shown({
  if ($miWatch.Checked -and -not (Test-CodexGuiRunning)) {
    $form.Hide()
  }
  $timer.Start()
})

[System.Windows.Forms.Application]::Run($form)
