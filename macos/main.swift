import Cocoa
import WebKit

final class PetWindow: NSWindow {
    override var canBecomeKey: Bool { true }
    override var canBecomeMain: Bool { true }
}

final class PetAppDelegate: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    private var window: PetWindow!
    private var webView: WKWebView!
    private var statusItem: NSStatusItem!
    private var toggleVisibilityMenuItem: NSMenuItem!
    private var alwaysOnTopMenuItem: NSMenuItem!

    private var isAlwaysOnTop = true
    private var dragInitialMouse: NSPoint = .zero
    private var dragInitialOrigin: NSPoint = .zero

    private let appSupportDir: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
        return base.appendingPathComponent("HuabaoPet", isDirectory: true)
    }()

    private var saveFileURL: URL {
        appSupportDir.appendingPathComponent("save.json")
    }

    private var customAssetsDir: URL {
        appSupportDir.appendingPathComponent("custom-assets", isDirectory: true)
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        ensureDirectories()
        setupStatusBar()
        setupWindow()
        loadWebUI()
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        showPetWindow()
        return true
    }

    private func ensureDirectories() {
        let fm = FileManager.default
        try? fm.createDirectory(at: appSupportDir, withIntermediateDirectories: true)
        try? fm.createDirectory(at: customAssetsDir, withIntermediateDirectories: true)

        let readmeURL = customAssetsDir.appendingPathComponent("放素材说明.txt")
        if !fm.fileExists(atPath: readmeURL.path) {
            let guide = """
            【小花宝自定义素材替换说明】
            如果你从社区或原版 SWF 拆包拿到了透明底的小花宝 PNG / GIF 素材，
            直接放进这个文件夹，然后点击顶部菜单栏花朵图标 ->「重新加载自定义素材」即可生效：

            角色动画（支持 .gif / .png / .webp）：
              idle.gif     待机动画（或 idle.png）
              feed.gif     喂食动画
              clean.gif    洗澡清洁动画
              play.gif     玩耍动画
              pet.gif      抚摸开心动画
              drag.gif     拖拽晃动动画
              sleep.gif    打盹/低状态动画

            快捷栏图标（可选，支持 .png / .gif / .webp）：
              icon-feed.png   喂食按钮图标
              icon-clean.png  清洁按钮图标
              icon-play.png   玩耍按钮图标
              icon-pet.png    抚摸按钮图标
            """
            try? guide.write(to: readmeURL, atomically: true, encoding: .utf8)
        }
    }

    private func defaultWindowOrigin(windowSize: NSSize) -> NSPoint {
        let frame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        return NSPoint(
            x: frame.maxX - windowSize.width - 36,
            y: frame.minY + 34
        )
    }

    private func clampedOrigin(_ origin: NSPoint, windowSize: NSSize) -> NSPoint {
        let screens = NSScreen.screens
        guard !screens.isEmpty else { return origin }
        for screen in screens {
            let expanded = screen.visibleFrame.insetBy(dx: -windowSize.width * 0.5, dy: -windowSize.height * 0.5)
            if expanded.contains(origin) {
                return origin
            }
        }
        return defaultWindowOrigin(windowSize: windowSize)
    }

    private func loadSavedEnvelope() -> [String: Any] {
        guard let data = try? Data(contentsOf: saveFileURL),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            return [:]
        }
        return json
    }

    private func writeSavedEnvelope(_ envelope: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: envelope, options: [.prettyPrinted]) else {
            return
        }
        try? data.write(to: saveFileURL, options: .atomic)
    }

    private func setupWindow() {
        let size = NSSize(width: 280, height: 332)
        let saved = loadSavedEnvelope()
        var origin = defaultWindowOrigin(windowSize: size)
        if let wx = saved["windowX"] as? Double, let wy = saved["windowY"] as? Double {
            origin = clampedOrigin(NSPoint(x: wx, y: wy), windowSize: size)
        }

        let rect = NSRect(origin: origin, size: size)
        window = PetWindow(
            contentRect: rect,
            styleMask: [.borderless],
            backing: .buffered,
            defer: false
        )
        window.isOpaque = false
        window.backgroundColor = .clear
        window.hasShadow = false
        window.level = .floating
        window.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary]
        window.isMovableByWindowBackground = false
        window.ignoresMouseEvents = false

        let config = WKWebViewConfiguration()
        config.userContentController.add(self, name: "petHost")
        config.preferences.setValue(true, forKey: "allowFileAccessFromFileURLs")

        webView = WKWebView(frame: NSRect(origin: .zero, size: size), configuration: config)
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        if #available(macOS 12.0, *) {
            webView.underPageBackgroundColor = .clear
        }
        webView.allowsMagnification = false
        webView.autoresizingMask = [.width, .height]

        window.contentView = webView
        window.makeKeyAndOrderFront(nil)
    }

    private func loadWebUI() {
        let webDir: URL
        if let resourceURL = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true),
           FileManager.default.fileExists(atPath: resourceURL.appendingPathComponent("index.html").path) {
            webDir = resourceURL
        } else {
            // Dev fallback relative to executable
            let fallback = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
                .appendingPathComponent("web", isDirectory: true)
            webDir = fallback
        }

        let indexURL = webDir.appendingPathComponent("index.html")
        webView.loadFileURL(indexURL, allowingReadAccessTo: webDir)
    }

    private func setupStatusBar() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = statusItem.button {
            button.title = "✿"
            button.toolTip = "小花宝桌宠"
        }

        let menu = NSMenu()

        toggleVisibilityMenuItem = NSMenuItem(title: "隐藏小花宝", action: #selector(togglePetVisibility), keyEquivalent: "h")
        toggleVisibilityMenuItem.target = self
        menu.addItem(toggleVisibilityMenuItem)

        menu.addItem(.separator())

        let feedItem = NSMenuItem(title: "喂食 · 露珠花蜜", action: #selector(menuFeed), keyEquivalent: "")
        feedItem.target = self
        menu.addItem(feedItem)

        let cleanItem = NSMenuItem(title: "清洁 · 泡泡浴", action: #selector(menuClean), keyEquivalent: "")
        cleanItem.target = self
        menu.addItem(cleanItem)

        let playItem = NSMenuItem(title: "玩耍 · 魔法花球", action: #selector(menuPlay), keyEquivalent: "")
        playItem.target = self
        menu.addItem(playItem)

        menu.addItem(.separator())

        let colorMenu = NSMenu()
        let colors: [(String, String)] = [
            ("粉樱花宝", "pink"),
            ("晴蓝花宝", "blue"),
            ("鹅黄花宝", "yellow"),
            ("浅紫花宝", "purple")
        ]
        for (title, code) in colors {
            let item = NSMenuItem(title: title, action: #selector(selectColor(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = code
            colorMenu.addItem(item)
        }
        let colorParent = NSMenuItem(title: "切换花宝花色", action: nil, keyEquivalent: "")
        colorParent.submenu = colorMenu
        menu.addItem(colorParent)

        alwaysOnTopMenuItem = NSMenuItem(title: "始终置顶", action: #selector(toggleAlwaysOnTop), keyEquivalent: "")
        alwaysOnTopMenuItem.target = self
        alwaysOnTopMenuItem.state = .on
        menu.addItem(alwaysOnTopMenuItem)

        let resetPosItem = NSMenuItem(title: "重置位置到右下角", action: #selector(resetPosition), keyEquivalent: "")
        resetPosItem.target = self
        menu.addItem(resetPosItem)

        menu.addItem(.separator())

        let openAssetsItem = NSMenuItem(title: "打开自定义素材文件夹…", action: #selector(openCustomAssetsFolder), keyEquivalent: "")
        openAssetsItem.target = self
        menu.addItem(openAssetsItem)

        let reloadAssetsItem = NSMenuItem(title: "重新加载自定义素材", action: #selector(reloadCustomAssets), keyEquivalent: "")
        reloadAssetsItem.target = self
        menu.addItem(reloadAssetsItem)

        menu.addItem(.separator())

        let quitItem = NSMenuItem(title: "退出小花宝", action: #selector(quitApp), keyEquivalent: "q")
        quitItem.target = self
        menu.addItem(quitItem)

        statusItem.menu = menu
    }

    private func showPetWindow() {
        window.orderFrontRegardless()
        toggleVisibilityMenuItem.title = "隐藏小花宝"
    }

    @objc private func togglePetVisibility() {
        if window.isVisible {
            window.orderOut(nil)
            toggleVisibilityMenuItem.title = "显示小花宝"
        } else {
            showPetWindow()
        }
    }

    @objc private func toggleAlwaysOnTop() {
        isAlwaysOnTop.toggle()
        window.level = isAlwaysOnTop ? .floating : .normal
        alwaysOnTopMenuItem.state = isAlwaysOnTop ? .on : .off
    }

    @objc private func resetPosition() {
        let origin = defaultWindowOrigin(windowSize: window.frame.size)
        window.setFrameOrigin(origin)
        persistWindowOrigin(origin)
        showPetWindow()
    }

    @objc private func menuFeed() {
        showPetWindow()
        webView.evaluateJavaScript("window.__huabaoTriggerAction && window.__huabaoTriggerAction('feed');", completionHandler: nil)
    }

    @objc private func menuClean() {
        showPetWindow()
        webView.evaluateJavaScript("window.__huabaoTriggerAction && window.__huabaoTriggerAction('clean');", completionHandler: nil)
    }

    @objc private func menuPlay() {
        showPetWindow()
        webView.evaluateJavaScript("window.__huabaoTriggerAction && window.__huabaoTriggerAction('play');", completionHandler: nil)
    }

    @objc private func selectColor(_ sender: NSMenuItem) {
        guard let color = sender.representedObject as? String else { return }
        showPetWindow()
        webView.evaluateJavaScript("window.__huabaoSetColor && window.__huabaoSetColor('\(color)');", completionHandler: nil)
    }

    @objc private func openCustomAssetsFolder() {
        ensureDirectories()
        NSWorkspace.shared.open(customAssetsDir)
    }

    @objc private func reloadCustomAssets() {
        pushCustomAssetsToWebView()
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }

    private func persistWindowOrigin(_ origin: NSPoint) {
        var envelope = loadSavedEnvelope()
        envelope["windowX"] = Double(origin.x)
        envelope["windowY"] = Double(origin.y)
        writeSavedEnvelope(envelope)
    }

    private func pushSavedStateToWebView() {
        let envelope = loadSavedEnvelope()
        guard let petState = envelope["petState"],
              let data = try? JSONSerialization.data(withJSONObject: petState),
              let jsonStr = String(data: data, encoding: .utf8) else {
            return
        }
        webView.evaluateJavaScript("window.__huabaoLoadState && window.__huabaoLoadState(\(jsonStr));", completionHandler: nil)
    }

    private func pushCustomAssetsToWebView() {
        let fm = FileManager.default
        let slotMapping: [(String, [String])] = [
            ("idle", ["idle.gif", "idle.png", "idle.webp"]),
            ("feed", ["feed.gif", "feed.png", "feed.webp"]),
            ("clean", ["clean.gif", "clean.png", "clean.webp"]),
            ("play", ["play.gif", "play.png", "play.webp"]),
            ("pet", ["pet.gif", "pet.png", "pet.webp"]),
            ("drag", ["drag.gif", "drag.png", "drag.webp"]),
            ("sleep", ["sleep.gif", "sleep.png", "sleep.webp", "hungry.gif", "hungry.png"]),
            ("iconFeed", ["icon-feed.png", "icon-feed.gif", "icon-feed.webp"]),
            ("iconClean", ["icon-clean.png", "icon-clean.gif", "icon-clean.webp"]),
            ("iconPlay", ["icon-play.png", "icon-play.gif", "icon-play.webp"]),
            ("iconPet", ["icon-pet.png", "icon-pet.gif", "icon-pet.webp"])
        ]

        var assetMap: [String: String] = [:]
        for (slot, candidates) in slotMapping {
            for filename in candidates {
                let fileURL = customAssetsDir.appendingPathComponent(filename)
                if fm.fileExists(atPath: fileURL.path),
                   let data = try? Data(contentsOf: fileURL) {
                    let ext = fileURL.pathExtension.lowercased()
                    let mime = ext == "gif" ? "image/gif" : (ext == "webp" ? "image/webp" : "image/png")
                    assetMap[slot] = "data:\(mime);base64,\(data.base64EncodedString())"
                    break
                }
            }
        }

        if let data = try? JSONSerialization.data(withJSONObject: assetMap),
           let jsonStr = String(data: data, encoding: .utf8) {
            webView.evaluateJavaScript("window.__huabaoApplyCustomAssets && window.__huabaoApplyCustomAssets(\(jsonStr));", completionHandler: nil)
        }
    }

    // MARK: - WKScriptMessageHandler
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any],
              let type = body["type"] as? String else {
            return
        }

        switch type {
        case "ready":
            pushSavedStateToWebView()
            pushCustomAssetsToWebView()
        case "saveState":
            if let petState = body["state"] {
                var envelope = loadSavedEnvelope()
                envelope["petState"] = petState
                envelope["windowX"] = Double(window.frame.origin.x)
                envelope["windowY"] = Double(window.frame.origin.y)
                writeSavedEnvelope(envelope)
            }
        case "dragPrepare", "dragStart":
            dragInitialMouse = NSEvent.mouseLocation
            dragInitialOrigin = window.frame.origin
        case "dragMove":
            let current = NSEvent.mouseLocation
            let dx = current.x - dragInitialMouse.x
            let dy = current.y - dragInitialMouse.y
            window.setFrameOrigin(NSPoint(x: dragInitialOrigin.x + dx, y: dragInitialOrigin.y + dy))
        case "dragEnd":
            persistWindowOrigin(window.frame.origin)
        default:
            break
        }
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = PetAppDelegate()
app.delegate = delegate
app.run()
