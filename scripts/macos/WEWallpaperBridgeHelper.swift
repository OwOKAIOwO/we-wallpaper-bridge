import Cocoa
import Darwin
import Foundation
import QuartzCore

// MARK: - CLI Options

struct HelperOptions {
    var panelUrl: String = "http://127.0.0.1:43196/?client=codex"
    var apiBase: String = "http://127.0.0.1:43196"
    var stateFile: String = ""
    var configFile: String = ""
    var watchCodex: Bool = false
    var launchCodex: Bool = false

    static func parse(_ args: [String]) -> HelperOptions {
        var opts = HelperOptions()
        var i = 1
        while i < args.count {
            let arg = args[i]
            switch arg {
            case "--panel-url":
                if i + 1 < args.count { opts.panelUrl = args[i + 1]; i += 1 }
            case "--api-base":
                if i + 1 < args.count { opts.apiBase = args[i + 1]; i += 1 }
            case "--state-file":
                if i + 1 < args.count { opts.stateFile = args[i + 1]; i += 1 }
            case "--config-file":
                if i + 1 < args.count { opts.configFile = args[i + 1]; i += 1 }
            case "--watch-codex":
                opts.watchCodex = true
            case "--launch-codex":
                opts.launchCodex = true
            default:
                break
            }
            i += 1
        }
        return opts
    }
}

// MARK: - Overlay Config Schema (matches state/codex-overlay.json)

struct AppProfile: Codable {
    var enabled: Bool?
    var wallpaperId: String?
    var imagePath: String?
    var wallpaperOpacity: Double?
    var centerMask: Double?
    var motionEnabled: Bool?
    var motionIntensity: Double?
    var effectStyle: String?
    var palette: [String]?
    var accents: [String]?
    var title: String?
}

struct TargetApp: Codable {
    var processName: String
    var titleContains: String?
    var label: String?
    var profile: AppProfile?
}

struct OverlayConfig: Codable {
    var enabled: Bool?
    var imagePath: String?
    var wallpaperOpacity: Double?
    var centerMask: Double?
    var motionEnabled: Bool?
    var motionIntensity: Double?
    var effectStyle: String?
    var palette: [String]?
    var accents: [String]?
    var title: String?
    var targetApps: [TargetApp]?
}

struct ResolvedOverlayStyle {
    var enabled: Bool
    var imagePath: String
    var wallpaperOpacity: Double
    var centerMask: Double
    var motionEnabled: Bool
    var motionIntensity: Double
    var effectStyle: String
    var accents: [NSColor]
}

struct PillPosition: Codable {
    var x: Double
    var y: Double
}

// MARK: - Helpers

private func clamp(_ value: Double, min minVal: Double, max maxVal: Double) -> Double {
    return Swift.max(minVal, Swift.min(maxVal, value))
}

private func colorFromHex(_ hex: String, alpha: CGFloat = 1.0) -> NSColor {
    var clean = hex.trimmingCharacters(in: CharacterSet.whitespacesAndNewlines)
    if clean.hasPrefix("#") {
        clean.removeFirst()
    }
    if clean.count >= 6 {
        let idx = clean.index(clean.startIndex, offsetBy: 6)
        clean = String(clean[..<idx])
    }
    var rgb: UInt64 = 0
    guard clean.count == 6, Scanner(string: clean).scanHexInt64(&rgb) else {
        return NSColor(srgbRed: 0.43, green: 0.64, blue: 1.0, alpha: alpha)
    }
    let r = CGFloat((rgb >> 16) & 0xFF) / 255.0
    let g = CGFloat((rgb >> 8) & 0xFF) / 255.0
    let b = CGFloat(rgb & 0xFF) / 255.0
    return NSColor(srgbRed: r, green: g, blue: b, alpha: alpha)
}

private func sendMacNotification(title: String, body: String) {
    let script = "on run argv\n  display notification (item 2 of argv) with title (item 1 of argv)\nend run"
    let proc = Process()
    proc.executableURL = URL(fileURLWithPath: "/usr/bin/osascript")
    proc.arguments = ["-e", script, "--", title, body]
    proc.standardOutput = FileHandle.nullDevice
    proc.standardError = FileHandle.nullDevice
    try? proc.run()
}

private func targetNameAliases(for targetProcessName: String) -> Set<String> {
    let key = targetProcessName.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    var aliases: Set<String> = [key]
    switch key {
    case "code":
        aliases.insert("visual studio code")
        aliases.insert("vscode")
    case "windowsterminal":
        aliases.insert("terminal")
        aliases.insert("iterm2")
        aliases.insert("iterm")
    case "codex":
        aliases.insert("chatgpt")
    case "chatgpt":
        aliases.insert("codex")
    default:
        break
    }
    return aliases
}

private func defaultTargetApps() -> [TargetApp] {
    return [
        TargetApp(processName: "Codex", titleContains: "", label: "Codex", profile: nil),
        TargetApp(processName: "ChatGPT", titleContains: "", label: "Codex / ChatGPT", profile: nil),
        TargetApp(processName: "Gemini", titleContains: "", label: "Gemini Desktop", profile: nil),
    ]
}

// MARK: - Single-Instance Lock

private final class InstanceLock {
    private let fd: Int32

    init?(path: String) {
        let handle = open(path, O_CREAT | O_RDWR, 0o600)
        if handle < 0 {
            return nil
        }
        if flock(handle, LOCK_EX | LOCK_NB) != 0 {
            close(handle)
            return nil
        }
        self.fd = handle
    }

    deinit {
        flock(fd, LOCK_UN)
        close(fd)
    }
}

// MARK: - Floating Liquid Glass Pill

private final class FloatingPillPanel: NSPanel {
    override init(
        contentRect: NSRect,
        styleMask style: NSWindow.StyleMask,
        backing backingStoreType: NSWindow.BackingStoreType,
        defer flag: Bool
    ) {
        super.init(
            contentRect: contentRect,
            styleMask: [.nonactivatingPanel, .borderless],
            backing: backingStoreType,
            defer: flag
        )
        isFloatingPanel = true
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        isOpaque = false
        backgroundColor = .clear
        hasShadow = true
        hidesOnDeactivate = false
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

private final class LiquidPillView: NSView {
    var labelText: String = "WE Panel" { didSet { needsDisplay = true } }
    var onClick: (() -> Void)?
    var onDragEnd: ((NSPoint) -> Void)?
    var menuProvider: (() -> NSMenu)?

    private var dragOriginScreen: NSPoint?
    private var panelOriginStart: NSPoint?
    private var didMove = false
    private var hovered = false
    private var trackingArea: NSTrackingArea?

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        if let existing = trackingArea {
            removeTrackingArea(existing)
        }
        let area = NSTrackingArea(
            rect: bounds,
            options: [.mouseEnteredAndExited, .activeAlways],
            owner: self,
            userInfo: nil
        )
        addTrackingArea(area)
        trackingArea = area
    }

    override func mouseEntered(with event: NSEvent) {
        hovered = true
        needsDisplay = true
    }

    override func mouseExited(with event: NSEvent) {
        hovered = false
        needsDisplay = true
    }

    override func mouseDown(with event: NSEvent) {
        dragOriginScreen = NSEvent.mouseLocation
        panelOriginStart = window?.frame.origin
        didMove = false
    }

    override func mouseDragged(with event: NSEvent) {
        guard let start = dragOriginScreen, let winStart = panelOriginStart, let win = window else { return }
        let cur = NSEvent.mouseLocation
        let dx = cur.x - start.x
        let dy = cur.y - start.y
        if !didMove && (abs(dx) >= 5 || abs(dy) >= 5) {
            didMove = true
        }
        if didMove {
            win.setFrameOrigin(NSPoint(x: winStart.x + dx, y: winStart.y + dy))
        }
    }

    override func mouseUp(with event: NSEvent) {
        if didMove, let origin = window?.frame.origin {
            onDragEnd?(origin)
        } else {
            onClick?()
        }
        dragOriginScreen = nil
        panelOriginStart = nil
        didMove = false
    }

    override func rightMouseDown(with event: NSEvent) {
        if let menu = menuProvider?() {
            NSMenu.popUpContextMenu(menu, with: event, for: self)
        }
    }

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        guard let ctx = NSGraphicsContext.current?.cgContext else { return }

        let rect = bounds
        let radius = rect.height * 0.5
        let body = NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius)

        let startColor = colorFromHex("#162242", alpha: hovered ? 0.72 : 0.60)
        let endColor = colorFromHex("#243666", alpha: hovered ? 0.70 : 0.56)
        if let grad = NSGradient(starting: startColor, ending: endColor) {
            grad.draw(in: body, angle: -24)
        }

        ctx.saveGState()
        body.addClip()
        let sheenRect = NSRect(x: rect.minX, y: rect.midY, width: rect.width, height: rect.height * 0.52)
        if let sheen = NSGradient(
            starting: NSColor(white: 1.0, alpha: hovered ? 0.36 : 0.28),
            ending: NSColor(white: 1.0, alpha: 0.02)
        ) {
            sheen.draw(in: NSBezierPath(rect: sheenRect), angle: -90)
        }
        let causticRect = NSRect(x: rect.minX + 8, y: rect.minY + 1, width: rect.width - 16, height: 8)
        if let caustic = NSGradient(
            starting: colorFromHex("#afdaff", alpha: 0.26),
            ending: colorFromHex("#afdaff", alpha: 0.0)
        ) {
            caustic.draw(in: NSBezierPath(roundedRect: causticRect, xRadius: 4, yRadius: 4), angle: 90)
        }
        ctx.restoreGState()

        let rim = NSBezierPath(roundedRect: rect.insetBy(dx: 0.75, dy: 0.75), xRadius: radius - 0.75, yRadius: radius - 0.75)
        rim.lineWidth = 1.2
        colorFromHex("#c0e0ff", alpha: hovered ? 0.88 : 0.68).setStroke()
        rim.stroke()

        let orbSize: CGFloat = 14
        let orbX: CGFloat = 12
        let orbY: CGFloat = (rect.height - orbSize) * 0.5
        let haloPath = NSBezierPath(ovalIn: NSRect(x: orbX - 3, y: orbY - 3, width: orbSize + 6, height: orbSize + 6))
        colorFromHex("#8b5cf6", alpha: 0.34).setFill()
        haloPath.fill()

        let orbPath = NSBezierPath(ovalIn: NSRect(x: orbX, y: orbY, width: orbSize, height: orbSize))
        if let orbGrad = NSGradient(starting: colorFromHex("#60baff"), ending: colorFromHex("#a78bfa")) {
            orbGrad.draw(in: orbPath, angle: -45)
        }
        let specPath = NSBezierPath(ovalIn: NSRect(x: orbX + 3, y: orbY + orbSize - 5.5, width: 4.5, height: 3))
        NSColor(white: 1.0, alpha: 0.82).setFill()
        specPath.fill()

        let text = labelText as NSString
        let attrs: [NSAttributedString.Key: Any] = [
            .font: NSFont.systemFont(ofSize: 12.5, weight: .semibold),
            .foregroundColor: colorFromHex("#f2f6ff", alpha: 1.0),
        ]
        let textSize = text.size(withAttributes: attrs)
        let tx = orbX + orbSize + 8
        let ty = (rect.height - textSize.height) * 0.5
        text.draw(at: NSPoint(x: tx, y: ty), withAttributes: attrs)
    }
}

// MARK: - Click-Through Live Overlay Window & Renderer

private struct Particle {
    var x: CGFloat
    var y: CGFloat
    var r: CGFloat
    var vx: CGFloat
    var vy: CGFloat
    var phase: CGFloat
    var colorIdx: Int
}

private final class OverlayWindow: NSWindow {
    init() {
        super.init(
            contentRect: NSRect(x: 0, y: 0, width: 100, height: 100),
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        isOpaque = false
        backgroundColor = .clear
        ignoresMouseEvents = true
        hasShadow = false
        level = .floating
        collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        hidesOnDeactivate = false
    }

    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

private final class OverlayRenderView: NSView {
    override var isFlipped: Bool { true }

    var style: ResolvedOverlayStyle?
    var phaseTime: Double = 0
    private var sourceImage: NSImage?
    private var sourceImagePath: String = ""
    private var cachedBackdrop: CGImage?
    private var cachedKey: String = ""
    private var particles: [Particle] = []

    override init(frame frameRect: NSRect) {
        super.init(frame: frameRect)
        wantsLayer = true
        seedParticles()
    }

    required init?(coder: NSCoder) {
        super.init(coder: coder)
        wantsLayer = true
        seedParticles()
    }

    private func seedParticles() {
        var list: [Particle] = []
        var seed: UInt64 = 0x5EED_CAFE_1337_91A7
        func nextRand() -> CGFloat {
            seed = seed &* 6364136223846793005 &+ 1442695040888963407
            return CGFloat((seed >> 33) & 0xFFFFFF) / CGFloat(0xFFFFFF)
        }
        for i in 0..<40 {
            let speedScale = 0.008 + nextRand() * 0.022
            let angle = nextRand() * CGFloat.pi * 2
            list.append(
                Particle(
                    x: nextRand(),
                    y: nextRand(),
                    r: 2.0 + nextRand() * 5.2,
                    vx: cos(angle) * speedScale,
                    vy: sin(angle) * speedScale - 0.006,
                    phase: nextRand() * CGFloat.pi * 2,
                    colorIdx: i % 4
                )
            )
        }
        particles = list
    }

    private func ensureBackdrop(width: Int, height: Int, imagePath: String, opacity: Double, mask: Double) {
        if imagePath.isEmpty || width < 16 || height < 16 || opacity <= 0.005 {
            cachedBackdrop = nil
            cachedKey = ""
            return
        }
        let opKey = Int((opacity * 100).rounded())
        let maskKey = Int((mask * 100).rounded())
        let key = "\(imagePath)|\(width)x\(height)|\(opKey)|\(maskKey)"
        if key == cachedKey && cachedBackdrop != nil {
            return
        }
        if imagePath != sourceImagePath {
            sourceImagePath = imagePath
            sourceImage = FileManager.default.fileExists(atPath: imagePath) ? NSImage(contentsOfFile: imagePath) : nil
        }
        guard let img = sourceImage,
              let cgSrc = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
            cachedBackdrop = nil
            cachedKey = ""
            return
        }

        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: 0,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            cachedBackdrop = nil
            return
        }
        ctx.clear(CGRect(x: 0, y: 0, width: width, height: height))
        ctx.interpolationQuality = .high

        let srcW = CGFloat(cgSrc.width)
        let srcH = CGFloat(cgSrc.height)
        let scale = max(CGFloat(width) / max(1, srcW), CGFloat(height) / max(1, srcH))
        let dw = srcW * scale
        let dh = srcH * scale
        let dx = (CGFloat(width) - dw) * 0.5
        let dy = (CGFloat(height) - dh) * 0.5

        ctx.saveGState()
        ctx.setAlpha(CGFloat(opacity))
        ctx.draw(cgSrc, in: CGRect(x: dx, y: dy, width: dw, height: dh))
        ctx.restoreGState()

        if mask > 0.01 {
            let colors = [
                NSColor(white: 0.0, alpha: CGFloat(mask * 0.92)).cgColor,
                NSColor(white: 0.0, alpha: CGFloat(mask * 0.56)).cgColor,
                NSColor(white: 0.0, alpha: 0.0).cgColor,
            ] as CFArray
            let locations: [CGFloat] = [0.0, 0.52, 1.0]
            if let gradient = CGGradient(colorsSpace: colorSpace, colors: colors, locations: locations) {
                let cx = CGFloat(width) * 0.5
                let cy = CGFloat(height) * 0.5
                let maxR = max(CGFloat(width), CGFloat(height)) * 0.56
                ctx.saveGState()
                ctx.setBlendMode(.destinationOut)
                ctx.translateBy(x: cx, y: cy)
                ctx.scaleBy(x: 1.0, y: CGFloat(height) / max(1.0, CGFloat(width)))
                ctx.drawRadialGradient(
                    gradient,
                    startCenter: .zero,
                    startRadius: 0,
                    endCenter: .zero,
                    endRadius: maxR,
                    options: []
                )
                ctx.restoreGState()
            }
        }

        cachedBackdrop = ctx.makeImage()
        cachedKey = key
    }

    private func drawGlowOrb(ctx: CGContext, cx: CGFloat, cy: CGFloat, radius: CGFloat, color: NSColor, alpha: CGFloat) {
        if alpha <= 0.004 || radius < 2 { return }
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let colors = [
            color.withAlphaComponent(min(1.0, alpha)).cgColor,
            color.withAlphaComponent(0.0).cgColor,
        ] as CFArray
        let locations: [CGFloat] = [0.0, 1.0]
        if let gradient = CGGradient(colorsSpace: colorSpace, colors: colors, locations: locations) {
            ctx.drawRadialGradient(
                gradient,
                startCenter: CGPoint(x: cx, y: cy),
                startRadius: 0,
                endCenter: CGPoint(x: cx, y: cy),
                endRadius: radius,
                options: []
            )
        }
    }

    override func draw(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        guard let ctx = NSGraphicsContext.current?.cgContext, let st = style, st.enabled else { return }

        let w = bounds.width
        let h = bounds.height
        if w < 16 || h < 16 { return }

        let bw = Int(round(w))
        let bh = Int(round(h))
        ensureBackdrop(
            width: bw,
            height: bh,
            imagePath: st.imagePath,
            opacity: st.wallpaperOpacity,
            mask: st.centerMask
        )
        if let backdrop = cachedBackdrop {
            ctx.saveGState()
            ctx.translateBy(x: 0, y: h)
            ctx.scaleBy(x: 1.0, y: -1.0)
            ctx.draw(backdrop, in: CGRect(x: 0, y: 0, width: w, height: h))
            ctx.restoreGState()
        }

        let intensity = st.motionEnabled ? CGFloat(clamp(st.motionIntensity, min: 0.0, max: 1.0)) : 0.0
        guard intensity > 0.01 else { return }

        let accents = st.accents.isEmpty ? [colorFromHex("#6ea2ff"), colorFromHex("#9b87f5"), colorFromHex("#38bdf8")] : st.accents
        let t = phaseTime
        let effect = st.effectStyle
        let minDim = min(w, h)

        if effect == "aurora_motes" || effect == "minimal" {
            let glowAlpha: CGFloat = (effect == "minimal" ? 0.13 : 0.21) * intensity
            let ox0 = w * CGFloat(0.20 + 0.14 * sin(t * 0.27))
            let oy0 = h * CGFloat(0.18 + 0.10 * cos(t * 0.21))
            let ox1 = w * CGFloat(0.82 + 0.12 * cos(t * 0.23))
            let oy1 = h * CGFloat(0.76 + 0.12 * sin(t * 0.19))
            drawGlowOrb(ctx: ctx, cx: ox0, cy: oy0, radius: minDim * 0.56, color: accents[0 % accents.count], alpha: glowAlpha)
            drawGlowOrb(ctx: ctx, cx: ox1, cy: oy1, radius: minDim * 0.52, color: accents[1 % accents.count], alpha: glowAlpha)

            if effect == "aurora_motes" {
                let ox2 = w * CGFloat(0.50 + 0.22 * sin(t * 0.17 + 1.4))
                let oy2 = h * CGFloat(0.10 + 0.08 * sin(t * 0.29))
                drawGlowOrb(ctx: ctx, cx: ox2, cy: oy2, radius: minDim * 0.44, color: accents[2 % accents.count], alpha: 0.17 * intensity)
                for b in 0..<3 {
                    let bc = accents[b % accents.count]
                    let baseY = h * CGFloat(0.24 + Double(b) * 0.28)
                    let amp = h * 0.06
                    let path = CGMutablePath()
                    for i in 0...5 {
                        let px = w * CGFloat(i) / 5.0
                        let py = baseY + CGFloat(sin(t * (0.45 + Double(b) * 0.12) + Double(i) * 0.9 + Double(b) * 2.1)) * amp
                        if i == 0 {
                            path.move(to: CGPoint(x: px, y: py))
                        } else {
                            path.addLine(to: CGPoint(x: px, y: py))
                        }
                    }
                    ctx.saveGState()
                    ctx.setStrokeColor(bc.withAlphaComponent(0.11 * intensity).cgColor)
                    ctx.setLineWidth(max(20.0, h * 0.07))
                    ctx.setLineCap(.round)
                    ctx.setLineJoin(.round)
                    ctx.addPath(path)
                    ctx.strokePath()
                    ctx.restoreGState()
                }
            }
        } else if effect == "streams" {
            for i in 0..<6 {
                let sc = accents[i % accents.count]
                let progress = (t * (0.09 + Double(i % 3) * 0.025) + Double(i) * 0.19).truncatingRemainder(dividingBy: 1.45) - 0.22
                let x1 = CGFloat(progress) * (w + h * 0.6) - h * 0.3
                let y1: CGFloat = -40
                let x2 = x1 - h * 0.55
                let y2 = h + 40
                ctx.saveGState()
                ctx.setStrokeColor(sc.withAlphaComponent(0.13 * intensity).cgColor)
                ctx.setLineWidth(CGFloat(24 + (i % 3) * 16))
                ctx.move(to: CGPoint(x: x1, y: y1))
                ctx.addLine(to: CGPoint(x: x2, y: y2))
                ctx.strokePath()

                ctx.setStrokeColor(NSColor(white: 1.0, alpha: 0.20 * intensity).cgColor)
                ctx.setLineWidth(2.0)
                ctx.move(to: CGPoint(x: x1, y: y1))
                ctx.addLine(to: CGPoint(x: x2, y: y2))
                ctx.strokePath()
                ctx.restoreGState()
            }
        }

        let count: Int
        switch effect {
        case "minimal": count = 8
        case "particles": count = 36
        case "streams": count = 14
        default: count = 22
        }

        for i in 0..<min(count, particles.count) {
            let p = particles[i]
            let rawX = p.x + CGFloat(t) * p.vx
            let rawY = p.y + CGFloat(t) * p.vy
            let fx = (rawX.truncatingRemainder(dividingBy: 1.0) + 1.0).truncatingRemainder(dividingBy: 1.0)
            let fy = (rawY.truncatingRemainder(dividingBy: 1.0) + 1.0).truncatingRemainder(dividingBy: 1.0)
            let pulse = 0.55 + 0.45 * CGFloat(sin(t * 1.45 + Double(p.phase)))
            let pc = accents[p.colorIdx % accents.count]
            let rad = effect == "particles" ? p.r * (0.65 + pulse * 0.45) : p.r * 0.85
            let alpha = (effect == "particles" ? 0.28 : 0.18) * intensity * pulse

            drawGlowOrb(ctx: ctx, cx: fx * w, cy: fy * h, radius: rad * 3.4, color: pc, alpha: alpha * 0.65)
            ctx.setFillColor(pc.withAlphaComponent(min(1.0, alpha)).cgColor)
            ctx.fillEllipse(in: CGRect(x: fx * w - rad, y: fy * h - rad, width: rad * 2, height: rad * 2))
        }
    }
}

// MARK: - Main Application Delegate

private final class AppDelegate: NSObject, NSApplicationDelegate {
    private let options: HelperOptions
    private let isZh: Bool
    private var lock: InstanceLock?

    private var statusItem: NSStatusItem!
    private var pillPanel: FloatingPillPanel!
    private var pillView: LiquidPillView!
    private var overlayWindow: OverlayWindow!
    private var overlayView: OverlayRenderView!

    private var watchEnabled: Bool
    private var config = OverlayConfig()
    private var lastConfigMtime: Date?
    private var configTimer: Timer?
    private var renderTimer: Timer?
    private var startDate = Date()
    private var lastTargetMatched = false
    private var lastFrame: NSRect = .zero

    init(options: HelperOptions) {
        self.options = options
        self.watchEnabled = options.watchCodex
        let lang = Locale.preferredLanguages.first?.lowercased() ?? "en"
        self.isZh = lang.hasPrefix("zh")
        super.init()
    }

    private func tr(_ zh: String, _ en: String) -> String {
        return isZh ? zh : en
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard let instanceLock = InstanceLock(path: "/tmp/we-wallpaper-bridge-helper.lock") else {
            NSApp.terminate(nil)
            return
        }
        self.lock = instanceLock

        NSApp.setActivationPolicy(.accessory)
        loadConfigIfChanged(force: true)

        setupStatusItem()
        setupPillPanel()
        setupOverlayWindow()

        if options.launchCodex {
            launchCodexDesktop()
        }

        let wsNc = NSWorkspace.shared.notificationCenter
        wsNc.addObserver(self, selector: #selector(recoverDisplay), name: NSWorkspace.didWakeNotification, object: nil)
        wsNc.addObserver(self, selector: #selector(recoverDisplay), name: NSWorkspace.screensDidWakeNotification, object: nil)
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(recoverDisplay),
            name: NSApplication.didChangeScreenParametersNotification,
            object: nil
        )

        configTimer = Timer.scheduledTimer(withTimeInterval: 0.5, repeats: true) { [weak self] _ in
            self?.refreshStateAndWindows()
        }
        renderTimer = Timer.scheduledTimer(withTimeInterval: 0.04, repeats: true) { [weak self] _ in
            self?.tickOverlayFrame()
        }
        refreshStateAndWindows()
    }

    func applicationWillTerminate(_ notification: Notification) {
        configTimer?.invalidate()
        renderTimer?.invalidate()
        NSWorkspace.shared.notificationCenter.removeObserver(self)
        NotificationCenter.default.removeObserver(self)
    }

    private func setupStatusItem() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        if let btn = statusItem.button {
            if let sym = NSImage(systemSymbolName: "photo.on.rectangle.angled", accessibilityDescription: "WE Wallpaper Bridge") {
                btn.image = sym
            } else {
                btn.title = "WE"
            }
            btn.toolTip = "WE Wallpaper Bridge"
        }
        statusItem.menu = buildMenu()
    }

    private func setupPillPanel() {
        let size = NSSize(width: 118, height: 42)
        let initRect = NSRect(origin: .zero, size: size)
        pillPanel = FloatingPillPanel(contentRect: initRect, styleMask: .borderless, backing: .buffered, defer: false)

        let effect = NSVisualEffectView(frame: initRect)
        effect.material = .hudWindow
        effect.blendingMode = .behindWindow
        effect.state = .active
        effect.wantsLayer = true
        effect.layer?.cornerRadius = size.height * 0.5
        effect.layer?.masksToBounds = true

        pillView = LiquidPillView(frame: effect.bounds)
        pillView.autoresizingMask = [.width, .height]
        pillView.labelText = tr("WE 壁纸", "WE Panel")
        pillView.onClick = { [weak self] in self?.openPanelWindow() }
        pillView.onDragEnd = { [weak self] pt in self?.savePillPosition(pt) }
        pillView.menuProvider = { [weak self] in self?.buildMenu() ?? NSMenu() }

        effect.addSubview(pillView)
        pillPanel.contentView = effect

        pillPanel.setFrameOrigin(loadInitialPillPosition(size: size))
        clampPillToScreen()
        if !watchEnabled {
            pillPanel.orderFrontRegardless()
        }
    }

    private func setupOverlayWindow() {
        overlayWindow = OverlayWindow()
        overlayView = OverlayRenderView(frame: NSRect(x: 0, y: 0, width: 100, height: 100))
        overlayView.autoresizingMask = [.width, .height]
        overlayWindow.contentView = overlayView
        overlayWindow.orderOut(nil)
    }

    private func buildMenu() -> NSMenu {
        let menu = NSMenu()

        let openItem = NSMenuItem(title: tr("打开控制面板", "Open Control Panel"), action: #selector(openPanelWindow), keyEquivalent: "")
        openItem.target = self
        menu.addItem(openItem)

        let syncItem = NSMenuItem(title: tr("一键同步并复制 Codex 主题", "Quick Sync & Copy Codex Theme"), action: #selector(quickSyncCodex), keyEquivalent: "")
        syncItem.target = self
        menu.addItem(syncItem)

        let overlayItem = NSMenuItem(title: tr("开关背景动效叠加", "Toggle Live App Background"), action: #selector(toggleOverlay), keyEquivalent: "")
        overlayItem.target = self
        overlayItem.state = (config.enabled ?? true) ? .on : .off
        menu.addItem(overlayItem)

        menu.addItem(.separator())

        let watchItem = NSMenuItem(title: tr("随目标应用自动显隐", "Auto-show with Target Apps"), action: #selector(toggleWatchMode), keyEquivalent: "")
        watchItem.target = self
        watchItem.state = watchEnabled ? .on : .off
        menu.addItem(watchItem)

        let launchItem = NSMenuItem(title: tr("启动 Codex", "Launch Codex"), action: #selector(launchCodexDesktop), keyEquivalent: "")
        launchItem.target = self
        menu.addItem(launchItem)

        menu.addItem(.separator())

        let quitItem = NSMenuItem(title: tr("退出", "Quit"), action: #selector(quitHelper), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        return menu
    }

    private func loadInitialPillPosition(size: NSSize) -> NSPoint {
        if !options.stateFile.isEmpty,
           let data = try? Data(contentsOf: URL(fileURLWithPath: options.stateFile)),
           let pos = try? JSONDecoder().decode(PillPosition.self, from: data) {
            return NSPoint(x: pos.x, y: pos.y)
        }
        guard let visible = NSScreen.main?.visibleFrame else {
            return NSPoint(x: 100, y: 100)
        }
        return NSPoint(x: visible.maxX - size.width - 28, y: visible.maxY - size.height - 76)
    }

    private func savePillPosition(_ pt: NSPoint) {
        guard !options.stateFile.isEmpty else { return }
        let url = URL(fileURLWithPath: options.stateFile)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        if let data = try? JSONEncoder().encode(PillPosition(x: Double(pt.x), y: Double(pt.y))) {
            try? data.write(to: url, options: .atomic)
        }
    }

    private func clampPillToScreen() {
        guard let screen = NSScreen.main?.visibleFrame else { return }
        var origin = pillPanel.frame.origin
        origin.x = min(max(origin.x, screen.minX), max(screen.minX, screen.maxX - pillPanel.frame.width))
        origin.y = min(max(origin.y, screen.minY), max(screen.minY, screen.maxY - pillPanel.frame.height))
        pillPanel.setFrameOrigin(origin)
    }

    @objc private func recoverDisplay() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { [weak self] in
            self?.clampPillToScreen()
            self?.refreshStateAndWindows()
        }
    }

    @objc private func openPanelWindow() {
        guard let url = URL(string: options.panelUrl) else { return }
        let browsers = [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Arc.app/Contents/MacOS/Arc",
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ]
        if let appBin = browsers.first(where: { FileManager.default.fileExists(atPath: $0) }) {
            let p = Process()
            p.executableURL = URL(fileURLWithPath: appBin)
            p.arguments = ["--app=\(url.absoluteString)", "--window-size=1140,860"]
            if (try? p.run()) != nil {
                return
            }
        }
        NSWorkspace.shared.open(url)
    }

    @objc private func launchCodexDesktop() {
        let p = Process()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/open")
        p.arguments = ["-a", "Codex"]
        p.standardOutput = FileHandle.nullDevice
        p.standardError = FileHandle.nullDevice
        try? p.run()
    }

    @objc private func toggleWatchMode() {
        watchEnabled.toggle()
        statusItem.menu = buildMenu()
        refreshStateAndWindows()
    }

    @objc private func quickSyncCodex() {
        postJson(path: "/api/codex/apply", body: ["copyToClipboard": true, "applyCliConfig": true]) { [weak self] ok, errText in
            guard let self = self else { return }
            if ok {
                sendMacNotification(
                    title: "WE Wallpaper Bridge",
                    body: self.tr(
                        "已复制 codex-theme-v1，前往 Codex 外观导入框右键粘贴即可。",
                        "Copied codex-theme-v1. Paste it in Codex Settings > Appearance > Import."
                    )
                )
            } else {
                sendMacNotification(
                    title: "WE Wallpaper Bridge",
                    body: self.tr("同步失败：", "Sync failed: ") + (errText ?? "unknown")
                )
            }
        }
    }

    @objc private func toggleOverlay() {
        postJson(path: "/api/codex/overlay", body: ["toggle": true]) { [weak self] ok, errText in
            guard let self = self else { return }
            if ok {
                self.loadConfigIfChanged(force: true)
                self.refreshStateAndWindows()
                let isOn = self.config.enabled ?? true
                sendMacNotification(
                    title: "WE Wallpaper Bridge",
                    body: isOn
                        ? self.tr("已开启背景动效叠加", "Live app background overlay enabled")
                        : self.tr("已关闭背景动效叠加", "Live app background overlay hidden")
                )
            } else {
                sendMacNotification(
                    title: "WE Wallpaper Bridge",
                    body: self.tr("切换失败：", "Toggle failed: ") + (errText ?? "unknown")
                )
            }
        }
    }

    @objc private func quitHelper() {
        NSApp.terminate(nil)
    }

    private func postJson(path: String, body: [String: Any], completion: @escaping (Bool, String?) -> Void) {
        guard let url = URL(string: options.apiBase + path),
              let payload = try? JSONSerialization.data(withJSONObject: body, options: []) else {
            completion(false, "invalid url or payload")
            return
        }
        var req = URLRequest(url: url, timeoutInterval: 15.0)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(options.apiBase, forHTTPHeaderField: "Origin")
        req.httpBody = payload
        URLSession.shared.dataTask(with: req) { _, resp, err in
            DispatchQueue.main.async {
                if let err = err {
                    completion(false, err.localizedDescription)
                    return
                }
                let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
                if status >= 200 && status < 300 {
                    completion(true, nil)
                } else {
                    completion(false, "HTTP \(status)")
                }
            }
        }.resume()
    }

    private func loadConfigIfChanged(force: Bool = false) {
        guard !options.configFile.isEmpty else { return }
        let path = options.configFile
        guard FileManager.default.fileExists(atPath: path) else { return }
        let mtime = (try? FileManager.default.attributesOfItem(atPath: path)[.modificationDate]) as? Date
        if !force && mtime == lastConfigMtime {
            return
        }
        if let data = try? Data(contentsOf: URL(fileURLWithPath: path)),
           let decoded = try? JSONDecoder().decode(OverlayConfig.self, from: data) {
            config = decoded
            lastConfigMtime = mtime
            statusItem?.menu = buildMenu()
        }
    }

    private func resolveTargetApps() -> [TargetApp] {
        if let list = config.targetApps, !list.isEmpty {
            return list
        }
        return defaultTargetApps()
    }

    private func resolveStyle(for app: TargetApp) -> ResolvedOverlayStyle {
        let p = app.profile
        let enabled = (config.enabled ?? true) && (p?.enabled ?? true)
        let imagePath = (p?.imagePath?.isEmpty == false ? p?.imagePath : config.imagePath) ?? ""
        let opacity = clamp(p?.wallpaperOpacity ?? config.wallpaperOpacity ?? 0.18, min: 0.0, max: 0.45)
        let mask = clamp(p?.centerMask ?? config.centerMask ?? 0.50, min: 0.0, max: 0.90)
        let motionEnabled = p?.motionEnabled ?? config.motionEnabled ?? true
        let motionIntensity = clamp(p?.motionIntensity ?? config.motionIntensity ?? 0.78, min: 0.0, max: 1.0)
        let rawStyle = (p?.effectStyle ?? config.effectStyle ?? "aurora_motes").lowercased()
        let allowedStyles: Set<String> = ["aurora_motes", "particles", "streams", "minimal"]
        let effectStyle = allowedStyles.contains(rawStyle) ? rawStyle : "aurora_motes"
        let rawHexes = (p?.accents?.isEmpty == false ? p?.accents : nil)
            ?? (config.accents?.isEmpty == false ? config.accents : nil)
            ?? ["#6ea2ff", "#9b87f5", "#38bdf8"]
        let accents = rawHexes.map { colorFromHex($0) }
        return ResolvedOverlayStyle(
            enabled: enabled,
            imagePath: imagePath,
            wallpaperOpacity: opacity,
            centerMask: mask,
            motionEnabled: motionEnabled,
            motionIntensity: motionIntensity,
            effectStyle: effectStyle,
            accents: accents
        )
    }

    private func matchTargetApp(
        ownerName: String,
        localizedName: String,
        executableName: String,
        windowTitle: String
    ) -> TargetApp? {
        let lowerOwner = ownerName.lowercased()
        let lowerLoc = localizedName.lowercased()
        let lowerExe = executableName.lowercased()
        let lowerTitle = windowTitle.lowercased()

        for app in resolveTargetApps() {
            let aliases = targetNameAliases(for: app.processName)
            let nameMatch = aliases.contains(lowerOwner) || aliases.contains(lowerLoc) || aliases.contains(lowerExe)
            if !nameMatch { continue }
            if let needle = app.titleContains?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
               !needle.isEmpty {
                if !lowerTitle.isEmpty && !lowerTitle.contains(needle) {
                    continue
                }
            }
            return app
        }
        return nil
    }

    private func anyTargetAppRunning(windowList: [[String: Any]]) -> Bool {
        let runningApps = NSWorkspace.shared.runningApplications
        var appByPid: [pid_t: NSRunningApplication] = [:]
        for app in runningApps {
            appByPid[app.processIdentifier] = app
        }
        for info in windowList {
            guard let layer = info[kCGWindowLayer as String] as? Int, layer == 0,
                  let pid = info[kCGWindowOwnerPID as String] as? pid_t,
                  let bounds = info[kCGWindowBounds as String] as? [String: Any],
                  let w = bounds["Width"] as? CGFloat,
                  let h = bounds["Height"] as? CGFloat,
                  w >= 260, h >= 180 else { continue }
            let owner = (info[kCGWindowOwnerName as String] as? String) ?? ""
            let title = (info[kCGWindowName as String] as? String) ?? ""
            let runApp = appByPid[pid]
            let locName = runApp?.localizedName ?? ""
            let exeName = runApp?.executableURL?.deletingPathExtension().lastPathComponent ?? ""
            if matchTargetApp(ownerName: owner, localizedName: locName, executableName: exeName, windowTitle: title) != nil {
                return true
            }
        }
        return false
    }

    private func frontmostMatchedWindow(windowList: [[String: Any]]) -> (TargetApp, NSRect)? {
        guard let frontApp = NSWorkspace.shared.frontmostApplication,
              let primaryHeight = NSScreen.screens.first?.frame.height else {
            return nil
        }
        let frontPid = frontApp.processIdentifier
        let locName = frontApp.localizedName ?? ""
        let exeName = frontApp.executableURL?.deletingPathExtension().lastPathComponent ?? ""
        if locName.lowercased().contains("wewallpaperbridgehelper") || exeName.lowercased().contains("wewallpaperbridgehelper") {
            return nil
        }

        for info in windowList {
            guard let layer = info[kCGWindowLayer as String] as? Int, layer == 0,
                  let pid = info[kCGWindowOwnerPID as String] as? pid_t, pid == frontPid,
                  let bounds = info[kCGWindowBounds as String] as? [String: Any],
                  let x = bounds["X"] as? CGFloat,
                  let y = bounds["Y"] as? CGFloat,
                  let w = bounds["Width"] as? CGFloat,
                  let h = bounds["Height"] as? CGFloat,
                  w >= 260, h >= 180 else { continue }
            let owner = (info[kCGWindowOwnerName as String] as? String) ?? ""
            let title = (info[kCGWindowName as String] as? String) ?? ""
            if title.lowercased().contains("we wallpaper bridge") {
                continue
            }
            if let matched = matchTargetApp(ownerName: owner, localizedName: locName, executableName: exeName, windowTitle: title) {
                let cocoaY = primaryHeight - y - h
                return (matched, NSRect(x: x, y: cocoaY, width: w, height: h))
            }
        }
        return nil
    }

    private func refreshStateAndWindows() {
        loadConfigIfChanged()
        let windowList = (CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]]) ?? []

        if watchEnabled {
            if anyTargetAppRunning(windowList: windowList) {
                if !pillPanel.isVisible { pillPanel.orderFrontRegardless() }
            } else {
                if pillPanel.isVisible { pillPanel.orderOut(nil) }
            }
        } else if !pillPanel.isVisible {
            pillPanel.orderFrontRegardless()
        }

        guard (config.enabled ?? true),
              let (matchedApp, frame) = frontmostMatchedWindow(windowList: windowList) else {
            lastTargetMatched = false
            if overlayWindow.isVisible {
                overlayWindow.orderOut(nil)
            }
            return
        }

        let style = resolveStyle(for: matchedApp)
        guard style.enabled else {
            lastTargetMatched = false
            if overlayWindow.isVisible {
                overlayWindow.orderOut(nil)
            }
            return
        }

        overlayView.style = style
        let frameChanged = !NSEqualRects(frame, lastFrame)
        if frameChanged {
            lastFrame = frame
            overlayWindow.setFrame(frame, display: true)
            overlayView.frame = NSRect(origin: .zero, size: frame.size)
        }
        lastTargetMatched = true
        if !overlayWindow.isVisible {
            overlayWindow.orderFrontRegardless()
        }
        overlayView.needsDisplay = true
    }

    private func tickOverlayFrame() {
        guard lastTargetMatched, overlayWindow.isVisible, let st = overlayView.style, st.enabled else {
            return
        }
        guard st.motionEnabled && st.motionIntensity > 0.01 else {
            return
        }
        overlayView.phaseTime = Date().timeIntervalSince(startDate)
        overlayView.needsDisplay = true
    }
}

// MARK: - Entrypoint

let helperOptions = HelperOptions.parse(CommandLine.arguments)
let app = NSApplication.shared
let delegate = AppDelegate(options: helperOptions)
app.delegate = delegate
app.run()
