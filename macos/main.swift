import Cocoa
import WebKit

final class LocalAssetSchemeHandler: NSObject, WKURLSchemeHandler {
    private let rootDir: URL

    init(rootDir: URL) {
        self.rootDir = rootDir.standardizedFileURL
    }

    private func mimeType(for ext: String) -> String {
        switch ext.lowercased() {
        case "html", "htm": return "text/html; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "js", "mjs": return "application/javascript; charset=utf-8"
        case "json": return "application/json; charset=utf-8"
        case "wasm": return "application/wasm"
        case "swf": return "application/x-shockwave-flash"
        case "svg": return "image/svg+xml"
        case "png": return "image/png"
        case "gif": return "image/gif"
        case "webp": return "image/webp"
        case "jpg", "jpeg": return "image/jpeg"
        default: return "application/octet-stream"
        }
    }

    func webView(_ webView: WKWebView, start urlSchemeTask: WKURLSchemeTask) {
        guard let url = urlSchemeTask.request.url else {
            urlSchemeTask.didFailWithError(URLError(.badURL))
            return
        }
        var relPath = url.path
        if relPath.hasPrefix("/") { relPath.removeFirst() }
        if relPath.isEmpty { relPath = "index.html" }

        let fileURL = rootDir.appendingPathComponent(relPath).standardizedFileURL
        guard fileURL.path.hasPrefix(rootDir.path),
              let data = try? Data(contentsOf: fileURL) else {
            let resp = HTTPURLResponse(url: url, statusCode: 404, httpVersion: "HTTP/1.1", headerFields: [
                "Access-Control-Allow-Origin": "*"
            ])!
            urlSchemeTask.didReceive(resp)
            urlSchemeTask.didFinish()
            return
        }

        let headers: [String: String] = [
            "Content-Type": mimeType(for: fileURL.pathExtension),
            "Content-Length": "\(data.count)",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache"
        ]
        let response = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: headers)!
        urlSchemeTask.didReceive(response)
        urlSchemeTask.didReceive(data)
        urlSchemeTask.didFinish()
    }

    func webView(_ webView: WKWebView, stop urlSchemeTask: WKURLSchemeTask) {}
}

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
    private var alwaysShowBarMenuItem: NSMenuItem!

    private var isAlwaysOnTop = true
    private var alwaysShowBar = false
    private var currentScale: CGFloat = 1.0
    private var isPanelOpen = false
    private var currentPanelSide: String = "left"

    private var dragInitialMouse: NSPoint = .zero
    private var dragInitialOrigin: NSPoint = .zero

    private let basePetWidth: CGFloat = 320
    private let basePetHeight: CGFloat = 326
    private let sidePanelWidth: CGFloat = 244
    private let sidePanelGap: CGFloat = 8
    private let sidePanelMinHeight: CGFloat = 256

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

    private let updateRepo = "Leveltea/flower-baby"
    private var inAppUpdater: InAppUpdateController?
    private var appVersion: String {
        (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String) ?? "0.4.0"
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        ensureDirectories()
        setupStatusBar()
        setupWindow()
        loadWebUI()
        // Auto-check GitHub Releases silently 3 seconds after launch + every 6 hours (prompts at most once per day & respects skipped version)
        DispatchQueue.main.asyncAfter(deadline: .now() + 3.0) { [weak self] in
            self?.checkForUpdates(interactive: false)
        }
        Timer.scheduledTimer(withTimeInterval: 6 * 3600, repeats: true) { [weak self] _ in
            self?.checkForUpdates(interactive: false)
        }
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
              icon-status.png 状态按钮图标
              icon-feed.png   喂食按钮图标
              icon-clean.png  清洁按钮图标
              icon-play.png   玩耍按钮图标
            """
            try? guide.write(to: readmeURL, atomically: true, encoding: .utf8)
        }
    }

    private func effectiveVisualScale(for scale: CGFloat) -> CGFloat {
        if scale <= 0.85 { return 0.80 }
        if scale >= 1.15 { return 1.20 }
        return 1.00
    }

    private func effectivePanelScale(for scale: CGFloat) -> CGFloat {
        if scale <= 0.85 { return 0.82 }
        if scale >= 1.15 { return 1.06 }
        return 0.94
    }

    private func scaledPanelWidth(for scale: CGFloat) -> CGFloat {
        return round(sidePanelWidth * effectivePanelScale(for: scale))
    }

    private func scaledPanelMinHeight(for scale: CGFloat) -> CGFloat {
        return round(sidePanelMinHeight * effectivePanelScale(for: scale))
    }

    private func petCompactSize(for scale: CGFloat) -> NSSize {
        let eff = effectiveVisualScale(for: scale)
        return NSSize(
            width: round(312 * eff + 8),
            height: round(318 * eff + 8)
        )
    }

    private func defaultWindowOrigin(windowSize: NSSize) -> NSPoint {
        let frame = NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
        return NSPoint(
            x: frame.maxX - windowSize.width - 28,
            y: frame.minY + 26
        )
    }

    private func currentScreenVisibleFrame() -> NSRect {
        let center = NSPoint(x: window.frame.midX, y: window.frame.midY)
        for screen in NSScreen.screens where screen.frame.contains(center) {
            return screen.visibleFrame
        }
        return NSScreen.main?.visibleFrame ?? NSRect(x: 0, y: 0, width: 1440, height: 900)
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

    // Returns the current pet column's left-bottom screen point (independent of whether side panel is open)
    private func petColumnAnchorOrigin() -> NSPoint {
        let frame = window.frame
        let extraW = isPanelOpen ? (scaledPanelWidth(for: currentScale) + sidePanelGap) : 0
        let petX = (isPanelOpen && currentPanelSide == "left") ? (frame.origin.x + extraW) : frame.origin.x
        return NSPoint(x: petX, y: frame.origin.y)
    }

    private func persistPetAnchorOrigin() {
        let anchor = petColumnAnchorOrigin()
        var envelope = loadSavedEnvelope()
        envelope["windowX"] = Double(anchor.x)
        envelope["windowY"] = Double(anchor.y)
        writeSavedEnvelope(envelope)
    }

    private func applyLayout(panelOpen: Bool, scale: CGFloat) {
        let clampedScale = max(0.8, min(1.2, scale))
        let screenFrame = currentScreenVisibleFrame()
        let oldPetSize = petCompactSize(for: currentScale)
        let oldAnchor = petColumnAnchorOrigin()
        let oldPetCenterX = oldAnchor.x + oldPetSize.width * 0.5
        let oldPetBottomY = oldAnchor.y

        let newPetSize = petCompactSize(for: clampedScale)
        let extraW = scaledPanelWidth(for: clampedScale) + sidePanelGap

        // Keep pet bottom-center anchored when scaling
        let petX = round(oldPetCenterX - newPetSize.width * 0.5)
        let petY = round(oldPetBottomY)

        // Choose which side to open the floating panel so it never clips off screen
        var nextSide = currentPanelSide
        if panelOpen {
            let spaceLeft = petX - screenFrame.minX
            let spaceRight = screenFrame.maxX - (petX + newPetSize.width)
            if spaceLeft >= extraW + 8 {
                nextSide = "left"
            } else if spaceRight >= extraW + 8 {
                nextSide = "right"
            } else {
                nextSide = spaceLeft >= spaceRight ? "left" : "right"
            }
        }

        let targetWidth = panelOpen ? (newPetSize.width + extraW) : newPetSize.width
        let targetHeight = panelOpen ? max(newPetSize.height, scaledPanelMinHeight(for: clampedScale)) : newPetSize.height

        var targetX = (panelOpen && nextSide == "left") ? (petX - extraW) : petX
        var targetY = petY

        // Soft clamp inside visible screen bounds
        targetX = max(screenFrame.minX + 4, min(screenFrame.maxX - targetWidth - 4, targetX))
        targetY = max(screenFrame.minY + 4, min(screenFrame.maxY - targetHeight - 4, targetY))

        currentScale = clampedScale
        isPanelOpen = panelOpen
        currentPanelSide = nextSide

        webView.evaluateJavaScript("window.__huabaoSetPanelSide && window.__huabaoSetPanelSide('\(nextSide)');", completionHandler: nil)

        let newFrame = NSRect(x: round(targetX), y: round(targetY), width: round(targetWidth), height: round(targetHeight))
        if window.frame != newFrame {
            window.setFrame(newFrame, display: true, animate: false)
        }
    }

    private func resolveWebDir() -> URL {
        if let resourceURL = Bundle.main.resourceURL?.appendingPathComponent("web", isDirectory: true),
           FileManager.default.fileExists(atPath: resourceURL.appendingPathComponent("index.html").path) {
            return resourceURL
        }
        return URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
            .appendingPathComponent("web", isDirectory: true)
    }

    private func setupWindow() {
        let size = NSSize(width: basePetWidth, height: basePetHeight)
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
        config.setURLSchemeHandler(LocalAssetSchemeHandler(rootDir: resolveWebDir()), forURLScheme: "huabao")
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
        if let url = URL(string: "huabao://app/index.html") {
            webView.load(URLRequest(url: url))
        }
    }

    private func makeMenuBarFlowerIcon() -> NSImage {
        let size = NSSize(width: 17, height: 17)
        let img = NSImage(size: size, flipped: false) { rect in
            let cx = rect.midX
            let cy = rect.midY
            NSColor.black.setFill()
            // Slightly refined 5-petal Flower Angel icon (~15pt visual diameter)
            let petalDist: CGFloat = 4.15
            let petalRadius: CGFloat = 3.3
            for i in 0..<5 {
                let angle = CGFloat(i) * (2.0 * .pi / 5.0) + (.pi / 2.0)
                let px = cx + cos(angle) * petalDist
                let py = cy + sin(angle) * petalDist
                let petal = NSBezierPath(ovalIn: NSRect(
                    x: px - petalRadius,
                    y: py - petalRadius,
                    width: petalRadius * 2,
                    height: petalRadius * 2
                ))
                petal.fill()
            }
            // Punch clean center hole
            NSGraphicsContext.current?.compositingOperation = .destinationOut
            let holeR: CGFloat = 2.25
            let hole = NSBezierPath(ovalIn: NSRect(
                x: cx - holeR,
                y: cy - holeR,
                width: holeR * 2,
                height: holeR * 2
            ))
            hole.fill()
            NSGraphicsContext.current?.compositingOperation = .sourceOver
            return true
        }
        img.isTemplate = true
        return img
    }

    private func setupStatusBar() {
        statusItem = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        if let button = statusItem.button {
            button.image = makeMenuBarFlowerIcon()
            button.imagePosition = .imageLeading
            button.title = ""
            button.toolTip = "小花宝桌宠"
        }

        let menu = NSMenu()

        // 1. Window & Display Controls
        toggleVisibilityMenuItem = NSMenuItem(title: "隐藏小花宝", action: #selector(togglePetVisibility), keyEquivalent: "h")
        toggleVisibilityMenuItem.target = self
        menu.addItem(toggleVisibilityMenuItem)

        alwaysOnTopMenuItem = NSMenuItem(title: "始终置顶", action: #selector(toggleAlwaysOnTop), keyEquivalent: "")
        alwaysOnTopMenuItem.target = self
        alwaysOnTopMenuItem.state = .on
        menu.addItem(alwaysOnTopMenuItem)

        let resetPosItem = NSMenuItem(title: "重置位置到左下角", action: #selector(resetPosition), keyEquivalent: "")
        resetPosItem.target = self
        menu.addItem(resetPosItem)

        let openPanelItem = NSMenuItem(title: "展开 / 收起状态面板", action: #selector(menuTogglePanel), keyEquivalent: "")
        openPanelItem.target = self
        menu.addItem(openPanelItem)

        alwaysShowBarMenuItem = NSMenuItem(title: "快捷栏始终显示（默认悬停显示）", action: #selector(toggleAlwaysShowBar), keyEquivalent: "")
        alwaysShowBarMenuItem.target = self
        alwaysShowBarMenuItem.state = .off
        menu.addItem(alwaysShowBarMenuItem)

        menu.addItem(.separator())

        // Helper for menu triggers
        func makeActionItem(_ title: String, actionKey: String) -> NSMenuItem {
            let item = NSMenuItem(title: title, action: #selector(menuTrigger(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = actionKey
            return item
        }

        // 2. Four Collapsible Submenus covering ALL quick-bar & panel features
        // Submenu 1: 花宝状态与形态
        let statusSub = NSMenu()
        statusSub.addItem(makeActionItem("打开状态面板", actionKey: "open:status"))
        statusSub.addItem(makeActionItem("打开成长阶段面板", actionKey: "open:growth"))
        statusSub.addItem(.separator())

        let stageMenu = NSMenu()
        for (title, code) in [
            ("普通 · 婴儿阶段（7天）", "normal-baby"),
            ("普通 · 成长阶段（14天）", "normal-growth"),
            ("普通 · 完美阶段（21天）", "normal-perfect")
        ] {
            let item = NSMenuItem(title: title, action: #selector(selectForm(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = code
            stageMenu.addItem(item)
        }
        stageMenu.addItem(.separator())
        for (title, code) in [
            ("奇妙花宝 · 一阶（7天）", "miracle-baby"),
            ("奇妙花宝 · 二阶（14天）", "miracle-growth"),
            ("奇妙花宝 · 三阶（21天）", "miracle-perfect")
        ] {
            let item = NSMenuItem(title: title, action: #selector(selectForm(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = code
            stageMenu.addItem(item)
        }
        let stageParent = NSMenuItem(title: "切换成长阶段（预览）", action: nil, keyEquivalent: "")
        stageParent.submenu = stageMenu
        statusSub.addItem(stageParent)

        let kingdomMenu = NSMenu()
        for (title, code) in [("爱心国", "love"), ("美丽国", "beauty"), ("智慧国", "wisdom"), ("勇气国", "courage")] {
            let item = NSMenuItem(title: title, action: #selector(selectKingdom(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = code
            kingdomMenu.addItem(item)
        }
        let kingdomParent = NSMenuItem(title: "更改国籍", action: nil, keyEquivalent: "")
        kingdomParent.submenu = kingdomMenu
        statusSub.addItem(kingdomParent)

        let scaleMenu = NSMenu()
        for (title, val) in [("80%（小巧）", 0.8), ("100%（标准）", 1.0), ("120%（放大）", 1.2)] {
            let item = NSMenuItem(title: title, action: #selector(selectScale(_:)), keyEquivalent: "")
            item.target = self
            item.representedObject = val
            scaleMenu.addItem(item)
        }
        let scaleParent = NSMenuItem(title: "调整桌宠大小", action: nil, keyEquivalent: "")
        scaleParent.submenu = scaleMenu
        statusSub.addItem(scaleParent)

        statusSub.addItem(.separator())
        statusSub.addItem(makeActionItem("开关音效（静音 / 恢复）", actionKey: "toggle:mute"))

        let idleMenu = NSMenu()
        for (title, sec) in [
            ("关闭", 0),
            ("每 10 秒", 10),
            ("每 30 秒", 30),
            ("每 1 分钟", 60),
            ("每 3 分钟", 180),
            ("每 5 分钟", 300),
            ("每 10 分钟", 600)
        ] {
            idleMenu.addItem(makeActionItem(title, actionKey: "idle:\(sec)"))
        }
        let idleParent = NSMenuItem(title: "待机自主动作", action: nil, keyEquivalent: "")
        idleParent.submenu = idleMenu
        statusSub.addItem(idleParent)

        let statusParent = NSMenuItem(title: "花宝状态与形态", action: nil, keyEquivalent: "")
        statusParent.submenu = statusSub
        menu.addItem(statusParent)

        // Submenu 2: 喂食 · 清洁 · 抚摸
        let careSub = NSMenu()
        careSub.addItem(makeActionItem("打开喂食面板（购买 / 使用）", actionKey: "open:feed"))
        let feedQuick = NSMenu()
        for (title, id) in [
            ("露水奶瓶（饱食+16）", "feed-1"),
            ("浆果（饱食+22）", "feed-2"),
            ("莲蓬（饱食+28）", "feed-3"),
            ("滴答果（饱食+34）", "feed-4"),
            ("蓝莓果冻（饱食+42）", "feed-5"),
            ("咖啡松饼（饱食+52）", "feed-6")
        ] {
            feedQuick.addItem(makeActionItem(title, actionKey: "feed:\(id)"))
        }
        let feedQuickParent = NSMenuItem(title: "快捷喂食", action: nil, keyEquivalent: "")
        feedQuickParent.submenu = feedQuick
        careSub.addItem(feedQuickParent)

        careSub.addItem(.separator())
        careSub.addItem(makeActionItem("打开清洁面板（购买 / 使用）", actionKey: "open:clean"))
        let cleanQuick = NSMenu()
        for (title, id) in [
            ("泡泡肥皂（清洁+22）", "clean-1"),
            ("莲蓬花洒（清洁+30）", "clean-2"),
            ("美白雪花膏（清洁+38）", "clean-3"),
            ("蜂胶淋浴露（清洁+48）", "clean-4")
        ] {
            cleanQuick.addItem(makeActionItem(title, actionKey: "clean:\(id)"))
        }
        let cleanQuickParent = NSMenuItem(title: "快捷清洁", action: nil, keyEquivalent: "")
        cleanQuickParent.submenu = cleanQuick
        careSub.addItem(cleanQuickParent)

        careSub.addItem(.separator())
        let petQuick = NSMenu()
        petQuick.addItem(makeActionItem("摸摸头（心情+15）", actionKey: "pet:head"))
        petQuick.addItem(makeActionItem("亲亲脸蛋（心情+18）", actionKey: "pet:cheek"))
        petQuick.addItem(makeActionItem("挠挠痒痒（心情+15）", actionKey: "pet:tickle"))
        let petQuickParent = NSMenuItem(title: "抚摸小花宝", action: nil, keyEquivalent: "")
        petQuickParent.submenu = petQuick
        careSub.addItem(petQuickParent)

        let careParent = NSMenuItem(title: "喂食 · 清洁 · 抚摸", action: nil, keyEquivalent: "")
        careParent.submenu = careSub
        menu.addItem(careParent)

        // Submenu 3: 精力与健康
        let healthSub = NSMenu()
        healthSub.addItem(makeActionItem("打开精力与健康面板", actionKey: "open:health"))
        healthSub.addItem(.separator())
        healthSub.addItem(makeActionItem("休息睡觉 / 叫醒花宝", actionKey: "toggle:sleep"))
        healthSub.addItem(makeActionItem("使用药用雪莲治病", actionKey: "use:med"))

        let healthParent = NSMenuItem(title: "精力与健康", action: nil, keyEquivalent: "")
        healthParent.submenu = healthSub
        menu.addItem(healthParent)

        // Submenu 4: 花宝事件
        let eventSub = NSMenu()
        eventSub.addItem(makeActionItem("打开事件面板", actionKey: "open:event"))
        eventSub.addItem(.separator())
        eventSub.addItem(makeActionItem("开始 / 结束打工（工作日 10:30–18:30）", actionKey: "toggle:work"))
        eventSub.addItem(makeActionItem("开启 / 取消 40 分钟专注陪伴", actionKey: "toggle:focus"))
        eventSub.addItem(.separator())
        eventSub.addItem(makeActionItem("拉贝尔花语塔罗占卜", actionKey: "open:tarot"))
        eventSub.addItem(makeActionItem("花宝信箱", actionKey: "open:letter"))
        eventSub.addItem(makeActionItem("花宝备忘录", actionKey: "open:memo"))
        eventSub.addItem(makeActionItem("明日天气查询", actionKey: "open:weather"))

        let eventParent = NSMenuItem(title: "花宝事件", action: nil, keyEquivalent: "")
        eventParent.submenu = eventSub
        menu.addItem(eventParent)

        menu.addItem(.separator())

        // 3. Custom Assets
        let openAssetsItem = NSMenuItem(title: "打开自定义素材文件夹…", action: #selector(openCustomAssetsFolder), keyEquivalent: "")
        openAssetsItem.target = self
        menu.addItem(openAssetsItem)

        let reloadAssetsItem = NSMenuItem(title: "重新加载自定义素材", action: #selector(reloadCustomAssets), keyEquivalent: "")
        reloadAssetsItem.target = self
        menu.addItem(reloadAssetsItem)

        menu.addItem(.separator())

        // 4. Update & Quit
        let checkUpdateItem = NSMenuItem(title: "检查更新… (v\(appVersion))", action: #selector(menuCheckForUpdates), keyEquivalent: "")
        checkUpdateItem.target = self
        menu.addItem(checkUpdateItem)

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

    @objc private func menuTogglePanel() {
        showPetWindow()
        webView.evaluateJavaScript("window.__huabaoTriggerAction && window.__huabaoTriggerAction('panel');", completionHandler: nil)
    }

    @objc private func selectForm(_ sender: NSMenuItem) {
        guard let code = sender.representedObject as? String else { return }
        showPetWindow()
        webView.evaluateJavaScript("window.__huabaoSetForm && window.__huabaoSetForm('\(code)');", completionHandler: nil)
    }

    @objc private func selectKingdom(_ sender: NSMenuItem) {
        guard let code = sender.representedObject as? String else { return }
        showPetWindow()
        webView.evaluateJavaScript("window.__huabaoSetKingdom && window.__huabaoSetKingdom('\(code)');", completionHandler: nil)
    }

    @objc private func menuTrigger(_ sender: NSMenuItem) {
        guard let key = sender.representedObject as? String else { return }
        showPetWindow()
        let esc = key.replacingOccurrences(of: "'", with: "\\'")
        webView.evaluateJavaScript("window.__huabaoTriggerAction && window.__huabaoTriggerAction('\(esc)');", completionHandler: nil)
    }

    @objc private func selectScale(_ sender: NSMenuItem) {
        guard let val = sender.representedObject as? Double else { return }
        showPetWindow()
        webView.evaluateJavaScript("window.__huabaoSetScale && window.__huabaoSetScale(\(val));", completionHandler: nil)
    }

    @objc private func toggleAlwaysShowBar() {
        alwaysShowBar.toggle()
        alwaysShowBarMenuItem.state = alwaysShowBar ? .on : .off
        webView.evaluateJavaScript("window.__huabaoSetAlwaysShowBar && window.__huabaoSetAlwaysShowBar(\(alwaysShowBar ? "true" : "false"));", completionHandler: nil)
    }

    @objc private func toggleAlwaysOnTop() {
        isAlwaysOnTop.toggle()
        window.level = isAlwaysOnTop ? .floating : .normal
        alwaysOnTopMenuItem.state = isAlwaysOnTop ? .on : .off
    }

    @objc private func resetPosition() {
        let screenFrame = currentScreenVisibleFrame()
        let origin = NSPoint(x: screenFrame.minX + 24, y: screenFrame.minY + 24)
        window.setFrameOrigin(origin)
        persistPetAnchorOrigin()
        showPetWindow()
    }

    @objc private func openCustomAssetsFolder() {
        ensureDirectories()
        NSWorkspace.shared.open(customAssetsDir)
    }

    @objc private func reloadCustomAssets() {
        pushCustomAssetsToWebView()
    }

    @objc private func menuCheckForUpdates() {
        checkForUpdates(interactive: true)
    }

    private func isVersion(_ remote: String, newerThan local: String) -> Bool {
        let rParts = remote.trimmingCharacters(in: CharacterSet(charactersIn: "vV ")).split(separator: ".").map { Int($0) ?? 0 }
        let lParts = local.trimmingCharacters(in: CharacterSet(charactersIn: "vV ")).split(separator: ".").map { Int($0) ?? 0 }
        let count = max(rParts.count, lParts.count)
        for i in 0..<count {
            let rv = i < rParts.count ? rParts[i] : 0
            let lv = i < lParts.count ? lParts[i] : 0
            if rv != lv { return rv > lv }
        }
        return false
    }

    private func cleanReleaseNotes(_ raw: String) -> String {
        let lines = raw.components(separatedBy: .newlines).compactMap { line -> String? in
            var s = line.trimmingCharacters(in: .whitespaces)
            if s.isEmpty { return nil }
            while s.hasPrefix("#") { s.removeFirst() }
            s = s.trimmingCharacters(in: .whitespaces)
            s = s.replacingOccurrences(of: "**", with: "")
            s = s.replacingOccurrences(of: "`", with: "")
            return s.isEmpty ? nil : s
        }
        let joined = lines.joined(separator: "\n")
        if joined.isEmpty { return "包含新玩法与体验优化，覆盖安装将自动保留你的花宝存档。" }
        if joined.count > 280 {
            return String(joined.prefix(280)) + "…"
        }
        return joined
    }

    private let updateLastPromptDateKey = "huabao_last_update_prompt_date"
    private let updateSkippedVersionKey = "huabao_skipped_update_version"

    private func todayDateString() -> String {
        let df = DateFormatter()
        df.dateFormat = "yyyy-MM-dd"
        return df.string(from: Date())
    }

    private func checkForUpdates(interactive: Bool) {
        guard let url = URL(string: "https://api.github.com/repos/\(updateRepo)/releases/latest") else { return }
        var req = URLRequest(url: url, timeoutInterval: 10)
        req.setValue("HuabaoPet/\(appVersion)", forHTTPHeaderField: "User-Agent")
        req.setValue("application/vnd.github+json", forHTTPHeaderField: "Accept")

        URLSession.shared.dataTask(with: req) { [weak self] data, resp, err in
            guard let self = self else { return }
            let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
            guard err == nil, status == 200, let data = data,
                  let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let tagName = json["tag_name"] as? String else {
                if interactive {
                    DispatchQueue.main.async {
                        NSApp.activate(ignoringOtherApps: true)
                        let alert = NSAlert()
                        alert.messageText = "暂时无法获取更新信息"
                        alert.informativeText = status == 404
                            ? "当前版本 v\(self.appVersion)。暂未检测到已发布的公开 Release，可稍后再试。"
                            : "网络请求失败，请检查网络连接后再试。"
                        alert.addButton(withTitle: "好")
                        alert.runModal()
                    }
                }
                return
            }

            let remoteVer = tagName.trimmingCharacters(in: CharacterSet(charactersIn: "vV "))
            let releasePage = (json["html_url"] as? String) ?? "https://github.com/\(self.updateRepo)/releases/latest"
            var dmgDownloadURL: URL? = nil
            if let assets = json["assets"] as? [[String: Any]] {
                for a in assets {
                    if let name = a["name"] as? String,
                       name.hasSuffix(".dmg"),
                       let dl = a["browser_download_url"] as? String,
                       let u = URL(string: dl) {
                        dmgDownloadURL = u
                        break
                    }
                }
            }
            let body = (json["body"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            let previewBody = self.cleanReleaseNotes(body)

            DispatchQueue.main.async {
                if self.isVersion(remoteVer, newerThan: self.appVersion) {
                    let defaults = UserDefaults.standard
                    let todayStr = self.todayDateString()
                    if !interactive {
                        let skippedVer = defaults.string(forKey: self.updateSkippedVersionKey) ?? ""
                        let lastPromptDate = defaults.string(forKey: self.updateLastPromptDateKey) ?? ""
                        if skippedVer == remoteVer || lastPromptDate == todayStr {
                            return
                        }
                    }
                    defaults.set(todayStr, forKey: self.updateLastPromptDateKey)

                    NSApp.activate(ignoringOtherApps: true)
                    let alert = NSAlert()
                    alert.messageText = "发现小花宝新版本 v\(remoteVer)！"
                    alert.informativeText = "当前版本：v\(self.appVersion)\n\n\(previewBody)"
                    alert.addButton(withTitle: "立即下载并更新")
                    alert.addButton(withTitle: "稍后再说")
                    alert.addButton(withTitle: "跳过此版本")
                    let res = alert.runModal()
                    if res == .alertFirstButtonReturn {
                        if let dmgURL = dmgDownloadURL {
                            let updater = InAppUpdateController(version: remoteVer, downloadURL: dmgURL) { [weak self] in
                                self?.inAppUpdater = nil
                            }
                            self.inAppUpdater = updater
                            updater.start()
                        } else if let u = URL(string: releasePage) {
                            NSWorkspace.shared.open(u)
                        }
                    } else if res == .alertThirdButtonReturn {
                        defaults.set(remoteVer, forKey: self.updateSkippedVersionKey)
                    }
                } else if interactive {
                    NSApp.activate(ignoringOtherApps: true)
                    let alert = NSAlert()
                    alert.messageText = "小花宝已是最新版本"
                    alert.informativeText = "当前版本 v\(self.appVersion) 已是最新（线上最新：v\(remoteVer)）。"
                    alert.addButton(withTitle: "好")
                    alert.runModal()
                }
            }
        }.resume()
    }

    @objc private func quitApp() {
        NSApp.terminate(nil)
    }

    private func wmoCodeToChinese(_ code: Int) -> String {
        switch code {
        case 0: return "晴"
        case 1: return "大部晴朗"
        case 2: return "多云"
        case 3: return "阴"
        case 45, 48: return "有雾"
        case 51, 53, 55: return "毛毛雨"
        case 56, 57: return "冻毛毛雨"
        case 61: return "小雨"
        case 63: return "中雨"
        case 65: return "大雨"
        case 66, 67: return "冻雨"
        case 71: return "小雪"
        case 73: return "中雪"
        case 75, 77: return "大雪"
        case 80: return "小阵雨"
        case 81: return "阵雨"
        case 82: return "强阵雨"
        case 85, 86: return "阵雪"
        case 95: return "雷阵雨"
        case 96, 99: return "雷阵雨伴冰雹"
        default: return "多云"
        }
    }

    private func sendWeatherPayload(_ payload: [String: Any]) {
        if let jdata = try? JSONSerialization.data(withJSONObject: payload),
           let jstr = String(data: jdata, encoding: .utf8) {
            DispatchQueue.main.async { [weak self] in
                self?.webView.evaluateJavaScript("window.__huabaoWeatherResult && window.__huabaoWeatherResult(\(jstr));", completionHandler: nil)
            }
        }
    }

    private func queryOpenMeteo(cityName: String, lat: Double, lon: Double) {
        let urlStr = "https://api.open-meteo.com/v1/forecast?latitude=\(lat)&longitude=\(lon)&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2"
        guard let url = URL(string: urlStr) else { return }
        URLSession.shared.dataTask(with: URLRequest(url: url, timeoutInterval: 10)) { [weak self] data, _, err in
            guard let self = self else { return }
            if err == nil, let data = data,
               let root = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let daily = root["daily"] as? [String: Any],
               let times = daily["time"] as? [String], times.count >= 2,
               let codes = daily["weather_code"] as? [Int], codes.count >= 2,
               let maxs = daily["temperature_2m_max"] as? [Double], maxs.count >= 2,
               let mins = daily["temperature_2m_min"] as? [Double], mins.count >= 2 {
                let probs = daily["precipitation_probability_max"] as? [Int] ?? []
                let rain = probs.count >= 2 ? probs[1] : 0
                self.sendWeatherPayload([
                    "ok": true,
                    "city": cityName,
                    "date": times[1],
                    "minC": String(Int(round(mins[1]))),
                    "maxC": String(Int(round(maxs[1]))),
                    "desc": self.wmoCodeToChinese(codes[1]),
                    "rainChance": String(rain)
                ])
            } else {
                self.sendWeatherPayload(["ok": false, "error": "天气接口暂时不可用，请稍后再试"])
            }
        }.resume()
    }

    private func fetchTomorrowWeather(city: String) {
        if city.isEmpty {
            guard let url = URL(string: "https://ipwho.is/") else { return }
            URLSession.shared.dataTask(with: URLRequest(url: url, timeoutInterval: 8)) { [weak self] data, _, _ in
                guard let self = self else { return }
                if let data = data,
                   let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   let lat = json["latitude"] as? Double,
                   let lon = json["longitude"] as? Double {
                    let c = (json["city"] as? String) ?? "当前位置"
                    self.queryOpenMeteo(cityName: c, lat: lat, lon: lon)
                } else {
                    self.sendWeatherPayload(["ok": false, "error": "自动定位失败，请输入城市名查询"])
                }
            }.resume()
            return
        }

        let encoded = city.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? ""
        guard let url = URL(string: "https://geocoding-api.open-meteo.com/v1/search?name=\(encoded)&count=1&language=zh") else { return }
        URLSession.shared.dataTask(with: URLRequest(url: url, timeoutInterval: 8)) { [weak self] data, _, _ in
            guard let self = self else { return }
            if let data = data,
               let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let results = json["results"] as? [[String: Any]],
               let first = results.first,
               let lat = first["latitude"] as? Double,
               let lon = first["longitude"] as? Double {
                let name = (first["name"] as? String) ?? city
                self.queryOpenMeteo(cityName: name, lat: lat, lon: lon)
            } else {
                self.sendWeatherPayload(["ok": false, "error": "未找到城市「\(city)」，请换个城市名试试"])
            }
        }.resume()
    }

    private func pushSavedStateToWebView() {
        let envelope = loadSavedEnvelope()
        guard let petState = envelope["petState"] as? [String: Any],
              let data = try? JSONSerialization.data(withJSONObject: petState),
              let jsonStr = String(data: data, encoding: .utf8) else {
            return
        }
        if let flag = petState["alwaysShowBar"] as? Bool {
            alwaysShowBar = flag
            alwaysShowBarMenuItem.state = flag ? .on : .off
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
            ("iconStatus", ["icon-status.png", "icon-status.gif", "icon-status.webp"]),
            ("iconFeed", ["icon-feed.png", "icon-feed.gif", "icon-feed.webp"]),
            ("iconClean", ["icon-clean.png", "icon-clean.gif", "icon-clean.webp"]),
            ("iconPlay", ["icon-play.png", "icon-play.gif", "icon-play.webp"])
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
        case "setLayout":
            let open = body["panelOpen"] as? Bool ?? false
            let scale = (body["scale"] as? Double).map { CGFloat($0) } ?? currentScale
            applyLayout(panelOpen: open, scale: scale)
        case "updateMenuBar":
            let text = body["text"] as? String ?? ""
            if let button = statusItem.button {
                button.title = text.isEmpty ? "" : " \(text)"
            }
        case "fetchWeather":
            let city = (body["city"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
            fetchTomorrowWeather(city: city)
        case "saveState":
            if let petState = body["state"] {
                let anchor = petColumnAnchorOrigin()
                var envelope = loadSavedEnvelope()
                envelope["petState"] = petState
                envelope["windowX"] = Double(anchor.x)
                envelope["windowY"] = Double(anchor.y)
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
            persistPetAnchorOrigin()
        default:
            break
        }
    }
}

final class InAppUpdateController: NSObject, URLSessionDownloadDelegate {
    private let version: String
    private let downloadURL: URL
    private let onFinish: () -> Void

    private var panel: NSPanel!
    private var titleLabel: NSTextField!
    private var detailLabel: NSTextField!
    private var progressBar: NSProgressIndicator!
    private var cancelButton: NSButton!

    private var session: URLSession?
    private var downloadTask: URLSessionDownloadTask?
    private var isCancelled = false

    init(version: String, downloadURL: URL, onFinish: @escaping () -> Void) {
        self.version = version
        self.downloadURL = downloadURL
        self.onFinish = onFinish
        super.init()
    }

    func start() {
        buildPanel()
        NSApp.activate(ignoringOtherApps: true)
        panel.center()
        panel.makeKeyAndOrderFront(nil)

        let config = URLSessionConfiguration.default
        config.timeoutIntervalForRequest = 30
        config.timeoutIntervalForResource = 300
        session = URLSession(configuration: config, delegate: self, delegateQueue: .main)
        var req = URLRequest(url: downloadURL)
        req.setValue("HuabaoPet-Updater", forHTTPHeaderField: "User-Agent")
        let task = session!.downloadTask(with: req)
        downloadTask = task
        task.resume()
    }

    private func buildPanel() {
        let rect = NSRect(x: 0, y: 0, width: 390, height: 146)
        panel = NSPanel(
            contentRect: rect,
            styleMask: [.titled, .closable],
            backing: .buffered,
            defer: false
        )
        panel.title = "小花宝在线更新"
        panel.isFloatingPanel = true
        panel.level = .floating
        panel.isReleasedWhenClosed = false

        let content = NSView(frame: rect)
        panel.contentView = content

        let iconView = NSImageView(frame: NSRect(x: 20, y: 72, width: 52, height: 52))
        iconView.image = NSApp.applicationIconImage
        iconView.imageScaling = .scaleProportionallyUpOrDown
        content.addSubview(iconView)

        titleLabel = NSTextField(labelWithString: "正在下载小花宝 v\(version)…")
        titleLabel.frame = NSRect(x: 86, y: 100, width: 284, height: 22)
        titleLabel.font = NSFont.systemFont(ofSize: 13.5, weight: .semibold)
        content.addSubview(titleLabel)

        detailLabel = NSTextField(labelWithString: "正在连接下载服务器…")
        detailLabel.frame = NSRect(x: 86, y: 78, width: 284, height: 18)
        detailLabel.font = NSFont.systemFont(ofSize: 11.5)
        detailLabel.textColor = .secondaryLabelColor
        content.addSubview(detailLabel)

        progressBar = NSProgressIndicator(frame: NSRect(x: 20, y: 48, width: 350, height: 16))
        progressBar.style = .bar
        progressBar.isIndeterminate = true
        progressBar.startAnimation(nil)
        content.addSubview(progressBar)

        cancelButton = NSButton(title: "取消", target: self, action: #selector(cancelDownload))
        cancelButton.bezelStyle = .rounded
        cancelButton.frame = NSRect(x: 292, y: 14, width: 78, height: 26)
        content.addSubview(cancelButton)
    }

    @objc private func cancelDownload() {
        isCancelled = true
        downloadTask?.cancel()
        session?.invalidateAndCancel()
        panel.close()
        onFinish()
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask,
                    didWriteData bytesWritten: Int64, totalBytesWritten: Int64,
                    totalBytesExpectedToWrite: Int64) {
        let writtenMB = Double(totalBytesWritten) / (1024.0 * 1024.0)
        if totalBytesExpectedToWrite > 0 {
            let totalMB = Double(totalBytesExpectedToWrite) / (1024.0 * 1024.0)
            let pct = min(100.0, max(0.0, Double(totalBytesWritten) / Double(totalBytesExpectedToWrite) * 100.0))
            if progressBar.isIndeterminate {
                progressBar.stopAnimation(nil)
                progressBar.isIndeterminate = false
                progressBar.minValue = 0
                progressBar.maxValue = 100
            }
            progressBar.doubleValue = pct
            detailLabel.stringValue = String(format: "%.1f MB / %.1f MB (%.0f%%)", writtenMB, totalMB, pct)
        } else {
            detailLabel.stringValue = String(format: "已下载 %.1f MB…", writtenMB)
        }
    }

    func urlSession(_ session: URLSession, downloadTask: URLSessionDownloadTask,
                    didFinishDownloadingTo location: URL) {
        if isCancelled { return }
        let fm = FileManager.default
        let dmgURL = fm.temporaryDirectory.appendingPathComponent("flower-baby-v\(version).dmg")
        try? fm.removeItem(at: dmgURL)
        do {
            try fm.moveItem(at: location, to: dmgURL)
        } catch {
            showFailure("保存更新包失败：\(error.localizedDescription)")
            return
        }

        titleLabel.stringValue = "下载完成，正在安装新版本…"
        detailLabel.stringValue = "将自动替换当前应用并重启，存档完整保留"
        progressBar.isIndeterminate = true
        progressBar.startAnimation(nil)
        cancelButton.isEnabled = false

        installFromDMG(dmgURL: dmgURL)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        if isCancelled { return }
        if let err = error {
            showFailure("下载失败：\(err.localizedDescription)")
        }
    }

    private func installFromDMG(dmgURL: URL) {
        let targetAppPath = Bundle.main.bundlePath
        let pid = ProcessInfo.processInfo.processIdentifier
        let mntPath = FileManager.default.temporaryDirectory
            .appendingPathComponent("huabao-mnt-\(UUID().uuidString)").path

        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self = self else { return }
            let attach = Process()
            attach.executableURL = URL(fileURLWithPath: "/usr/bin/hdiutil")
            attach.arguments = ["attach", dmgURL.path, "-nobrowse", "-quiet", "-mountpoint", mntPath]
            do {
                try attach.run()
                attach.waitUntilExit()
            } catch {
                self.fallbackOpenDMG(dmgURL)
                return
            }

            let sourceAppPath = (mntPath as NSString).appendingPathComponent("小花宝.app")
            let fm = FileManager.default
            guard attach.terminationStatus == 0,
                  fm.fileExists(atPath: sourceAppPath),
                  targetAppPath.hasSuffix(".app"),
                  fm.isWritableFile(atPath: (targetAppPath as NSString).deletingLastPathComponent) else {
                // Fallback: detach temp mount and open DMG directly in Finder for drag-to-replace
                let detach = Process()
                detach.executableURL = URL(fileURLWithPath: "/usr/bin/hdiutil")
                detach.arguments = ["detach", mntPath, "-quiet"]
                try? detach.run()
                detach.waitUntilExit()
                self.fallbackOpenDMG(dmgURL)
                return
            }

            // Detached shell script replaces current .app right after this process exits, strips quarantine, and relaunches!
            let scriptPath = fm.temporaryDirectory.appendingPathComponent("huabao-apply-\(pid).sh").path
            let esc: (String) -> String = { "'" + $0.replacingOccurrences(of: "'", with: "'\\''") + "'" }
            let script = """
            #!/bin/sh
            while kill -0 \(pid) 2>/dev/null; do sleep 0.2; done
            rm -rf \(esc(targetAppPath))
            cp -R \(esc(sourceAppPath)) \(esc(targetAppPath))
            xattr -cr \(esc(targetAppPath)) 2>/dev/null || true
            /usr/bin/hdiutil detach \(esc(mntPath)) -quiet 2>/dev/null || true
            rm -f \(esc(dmgURL.path)) \(esc(scriptPath))
            open \(esc(targetAppPath))
            """
            do {
                try script.write(toFile: scriptPath, atomically: true, encoding: .utf8)
                try fm.setAttributes([.posixPermissions: 0o755], ofItemAtPath: scriptPath)
                let runner = Process()
                runner.executableURL = URL(fileURLWithPath: "/bin/sh")
                runner.arguments = [scriptPath]
                try runner.run()
                DispatchQueue.main.async {
                    NSApp.terminate(nil)
                }
            } catch {
                self.fallbackOpenDMG(dmgURL)
            }
        }
    }

    private func fallbackOpenDMG(_ dmgURL: URL) {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.panel.close()
            NSWorkspace.shared.open(dmgURL)
            let alert = NSAlert()
            alert.messageText = "更新包已下载完成"
            alert.informativeText = "已为你打开安装包，将「小花宝.app」拖入「应用程序」替换即可完成更新（存档会自动保留）。"
            alert.addButton(withTitle: "好")
            alert.runModal()
            self.onFinish()
        }
    }

    private func showFailure(_ message: String) {
        panel.close()
        session?.invalidateAndCancel()
        let alert = NSAlert()
        alert.messageText = "更新未完成"
        alert.informativeText = message
        alert.addButton(withTitle: "好")
        alert.runModal()
        onFinish()
    }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let delegate = PetAppDelegate()
app.delegate = delegate
app.run()
