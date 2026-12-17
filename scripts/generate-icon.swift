import Cocoa

// Generates a crisp multi-resolution Flower Angel Huabao macOS .icns file directly (no temp dirs needed).
let outputPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon.icns"
let babyImagePath = CommandLine.arguments.count > 2 ? CommandLine.arguments[2] : nil
let babyImage: NSImage? = babyImagePath.flatMap { NSImage(contentsOfFile: $0) }

func renderIconPNG(pixelSize: Int) -> Data {
    let rep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: pixelSize,
        pixelsHigh: pixelSize,
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )!

    NSGraphicsContext.saveGraphicsState()
    let ctx = NSGraphicsContext(bitmapImageRep: rep)!
    NSGraphicsContext.current = ctx
    let cg = ctx.cgContext
    let scale = CGFloat(pixelSize) / 1024.0
    cg.scaleBy(x: scale, y: scale)

    // Soft pastel rounded-square macOS icon background
    let iconRect = CGRect(x: 64, y: 64, width: 896, height: 896)
    let bgPath = NSBezierPath(roundedRect: iconRect, xRadius: 210, yRadius: 210)
    let bgGrad = NSGradient(colors: [
        NSColor(calibratedRed: 1.0, green: 0.96, blue: 0.98, alpha: 1.0),
        NSColor(calibratedRed: 1.0, green: 0.85, blue: 0.92, alpha: 1.0),
        NSColor(calibratedRed: 0.96, green: 0.80, blue: 0.96, alpha: 1.0)
    ])!
    bgGrad.draw(in: bgPath, angle: -55)

    // Delicate gold rim
    NSColor(calibratedRed: 0.92, green: 0.77, blue: 0.56, alpha: 0.95).setStroke()
    bgPath.lineWidth = 14
    bgPath.stroke()

    // Composite Baby Huabao (normal-baby.png) cleanly centered inside the macOS squircle
    if let img = babyImage {
        cg.saveGState()
        cg.interpolationQuality = .high
        let iw = img.size.width
        let ih = img.size.height
        let maxW: CGFloat = 710
        let maxH: CGFloat = 750
        let fit = min(maxW / max(iw, 1), maxH / max(ih, 1))
        let dw = iw * fit
        let dh = ih * fit
        let dest = NSRect(x: 512 - dw / 2.0, y: 500 - dh / 2.0, width: dw, height: dh)
        let shadow = NSShadow()
        shadow.shadowColor = NSColor(calibratedRed: 0.55, green: 0.22, blue: 0.36, alpha: 0.28)
        shadow.shadowBlurRadius = 18 * scale
        shadow.shadowOffset = NSSize(width: 0, height: -8 * scale)
        shadow.set()
        img.draw(in: dest, from: .zero, operation: .sourceOver, fraction: 1.0)
        cg.restoreGState()
    }

    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])!
}

// Apple ICNS modern PNG chunk table
let icnsEntries: [(String, Int)] = [
    ("icp4", 16),
    ("icp5", 32),
    ("icp6", 64),
    ("ic07", 128),
    ("ic08", 256),
    ("ic09", 512),
    ("ic10", 1024),
    ("ic11", 32),
    ("ic12", 64),
    ("ic13", 256),
    ("ic14", 512)
]

var pngCache: [Int: Data] = [:]
var body = Data()
for (fourCC, size) in icnsEntries {
    let png = pngCache[size] ?? {
        let d = renderIconPNG(pixelSize: size)
        pngCache[size] = d
        return d
    }()
    body.append(fourCC.data(using: .ascii)!)
    var chunkLen = UInt32(png.count + 8).bigEndian
    body.append(Data(bytes: &chunkLen, count: 4))
    body.append(png)
}

var icns = Data("icns".utf8)
var totalLen = UInt32(body.count + 8).bigEndian
icns.append(Data(bytes: &totalLen, count: 4))
icns.append(body)

try icns.write(to: URL(fileURLWithPath: outputPath))
