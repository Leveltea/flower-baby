import Cocoa

// Generates a crisp multi-resolution Flower Angel Huabao macOS .icns file directly (no temp dirs needed).
let outputPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "AppIcon.icns"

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

    // Translucent fairy wings behind flower emblem
    let wingColor = NSColor(calibratedRed: 0.82, green: 0.95, blue: 1.0, alpha: 0.72)
    let wingStroke = NSColor(calibratedRed: 0.65, green: 0.52, blue: 0.74, alpha: 0.75)
    for side in [-1.0, 1.0] {
        cg.saveGState()
        cg.translateBy(x: 512, y: 500)
        cg.scaleBy(x: side, y: 1.0)
        let wing = NSBezierPath()
        wing.move(to: NSPoint(x: 50, y: 10))
        wing.curve(to: NSPoint(x: 345, y: 125), controlPoint1: NSPoint(x: 165, y: 165), controlPoint2: NSPoint(x: 335, y: 210))
        wing.curve(to: NSPoint(x: 75, y: -60), controlPoint1: NSPoint(x: 350, y: 15), controlPoint2: NSPoint(x: 200, y: -55))
        wing.close()
        wingColor.setFill()
        wing.fill()
        wingStroke.setStroke()
        wing.lineWidth = 10
        wing.stroke()
        cg.restoreGState()
    }

    // 5-petal sakura flower emblem in center
    let petalGrad = NSGradient(colors: [
        NSColor(calibratedRed: 1.0, green: 0.96, blue: 0.98, alpha: 1.0),
        NSColor(calibratedRed: 1.0, green: 0.66, blue: 0.82, alpha: 1.0),
        NSColor(calibratedRed: 0.93, green: 0.45, blue: 0.69, alpha: 1.0)
    ])!
    let outlineColor = NSColor(calibratedRed: 0.52, green: 0.26, blue: 0.39, alpha: 1.0)

    for i in 0..<5 {
        cg.saveGState()
        cg.translateBy(x: 512, y: 512)
        cg.rotate(by: CGFloat(i) * (2.0 * .pi / 5.0))
        let petal = NSBezierPath(ovalIn: CGRect(x: -95, y: 40, width: 190, height: 245))
        petalGrad.draw(in: petal, angle: -90)
        outlineColor.setStroke()
        petal.lineWidth = 12
        petal.stroke()
        cg.restoreGState()
    }

    // Golden glowing flower heart center
    let center = NSBezierPath(ovalIn: CGRect(x: 422, y: 422, width: 180, height: 180))
    let centerGrad = NSGradient(colors: [
        NSColor(calibratedRed: 1.0, green: 0.98, blue: 0.84, alpha: 1.0),
        NSColor(calibratedRed: 1.0, green: 0.84, blue: 0.36, alpha: 1.0)
    ])!
    centerGrad.draw(in: center, relativeCenterPosition: NSPoint(x: -0.2, y: 0.2))
    outlineColor.setStroke()
    center.lineWidth = 12
    center.stroke()

    // Highlight dot
    NSColor.white.withAlphaComponent(0.85).setFill()
    NSBezierPath(ovalIn: CGRect(x: 462, y: 525, width: 40, height: 26)).fill()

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
