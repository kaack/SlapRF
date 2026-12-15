import AVFoundation
import Foundation
import Speech
import UIKit
import UniformTypeIdentifiers
import WebKit
import os.lock

private final class WeakScriptMessageHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) {
        self.target = target
    }
    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(userContentController, didReceive: message)
    }
}

/// Low-latency polyphonic triangle-wave crossing beep synthesizer (`48 kHz` `AVAudioEngine` source node)
/// + background silent audio keep-alive so PoE Bridge TCP `:5480` and Pocket LAN `:8090` stay active when the screen locks.
final class SlapRFAudioController: NSObject, AVSpeechSynthesizerDelegate, @unchecked Sendable {
    static let shared = SlapRFAudioController()

    private struct BeepVoice {
        var phaseInc: Double
        var totalSamples: Int
        var attackSamples: Int
        var sustainEnd: Int
        var releaseSamples: Int
        var peakAmp: Float
        var cursor: Int
    }

    private struct VoiceRingState {
        static let capacity = 8
        var lock = os_unfair_lock_s()
        let voices: UnsafeMutablePointer<BeepVoice>
        var count: Int = 0

        init() {
            voices = UnsafeMutablePointer<BeepVoice>.allocate(capacity: Self.capacity)
        }
    }

    private let sampleRate: Double = 48_000.0
    private let audioQueue = DispatchQueue(label: "app.slaprf.audio.session", qos: .userInitiated)
    private let voiceStatePtr: UnsafeMutablePointer<VoiceRingState> = {
        let p = UnsafeMutablePointer<VoiceRingState>.allocate(capacity: 1)
        p.initialize(to: VoiceRingState())
        return p
    }()

    private let engine = AVAudioEngine()
    private var sourceNode: AVAudioSourceNode?
    private let synthesizer = AVSpeechSynthesizer()
    private var audioConfigured = false
    private var sessionActive = false
    private let stateFlagsLock = NSLock()
    private var utteranceSeqByID: [ObjectIdentifier: Int] = [:]
    var onSpeechSeqFinished: ((Int) -> Void)?

    private override init() {
        super.init()
        synthesizer.delegate = self

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAudioInterruption(_:)),
            name: AVAudioSession.interruptionNotification,
            object: AVAudioSession.sharedInstance()
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleRouteChange(_:)),
            name: AVAudioSession.routeChangeNotification,
            object: AVAudioSession.sharedInstance()
        )
    }

    private func isReadyFast() -> Bool {
        stateFlagsLock.lock()
        let ready = audioConfigured && sessionActive && engine.isRunning
        stateFlagsLock.unlock()
        return ready
    }

    func ensureStarted() {
        if isReadyFast() {
            return
        }
        audioQueue.async { [weak self] in
            self?.ensureStartedOnAudioQueue(forceSessionRefresh: false)
        }
    }

    private func ensureSessionActiveOnAudioQueue(forceRefresh: Bool) {
        stateFlagsLock.lock()
        let needSession = forceRefresh || !sessionActive
        stateFlagsLock.unlock()
        guard needSession else { return }

        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
            try session.setActive(true)
            stateFlagsLock.lock()
            sessionActive = true
            stateFlagsLock.unlock()
        } catch {
            // Non-fatal on headless CI simulator without audio hardware.
        }
    }

    private func ensureStartedOnAudioQueue(forceSessionRefresh: Bool) {
        ensureSessionActiveOnAudioQueue(forceRefresh: forceSessionRefresh)

        stateFlagsLock.lock()
        let needGraph = !audioConfigured
        stateFlagsLock.unlock()

        if needGraph {
            let statePtr = self.voiceStatePtr
            if let fmt = AVAudioFormat(standardFormatWithSampleRate: sampleRate, channels: 1) {
                let node = AVAudioSourceNode(format: fmt) { _, _, frameCount, audioBufferList -> OSStatus in
                    SlapRFAudioController.renderAudioRealtime(
                        statePtr: statePtr,
                        frameCount: Int(frameCount),
                        audioBufferList: audioBufferList
                    )
                    return noErr
                }
                sourceNode = node
                engine.attach(node)
                engine.connect(node, to: engine.mainMixerNode, format: fmt)
                engine.prepare()
            }
            stateFlagsLock.lock()
            audioConfigured = true
            stateFlagsLock.unlock()
        }

        if !engine.isRunning {
            do {
                try engine.start()
            } catch {
                // Non-fatal on headless CI simulator.
            }
        }
    }

    @objc private func handleAudioInterruption(_ notification: Notification) {
        guard let info = notification.userInfo,
              let rawType = info[AVAudioSessionInterruptionTypeKey] as? UInt,
              let type = AVAudioSession.InterruptionType(rawValue: rawType) else {
            return
        }
        if type == .began {
            stateFlagsLock.lock()
            sessionActive = false
            stateFlagsLock.unlock()
        } else if type == .ended {
            audioQueue.async { [weak self] in
                self?.ensureStartedOnAudioQueue(forceSessionRefresh: true)
            }
        }
    }

    @objc private func handleRouteChange(_: Notification) {
        audioQueue.async { [weak self] in
            guard let self = self else { return }
            if !self.engine.isRunning {
                self.ensureStartedOnAudioQueue(forceSessionRefresh: false)
            }
        }
    }

    private static func renderAudioRealtime(
        statePtr: UnsafeMutablePointer<VoiceRingState>,
        frameCount: Int,
        audioBufferList: UnsafeMutablePointer<AudioBufferList>
    ) {
        let abl = UnsafeMutableAudioBufferListPointer(audioBufferList)
        guard let firstBuf = abl.first,
              let rawOut = firstBuf.mData?.assumingMemoryBound(to: Float.self),
              frameCount > 0 else {
            return
        }

        os_unfair_lock_lock(&statePtr.pointee.lock)
        let vCount = statePtr.pointee.count
        if vCount == 0 {
            os_unfair_lock_unlock(&statePtr.pointee.lock)
            memset(rawOut, 0, frameCount * MemoryLayout<Float>.size)
            if abl.count > 1 {
                for ch in 1..<abl.count {
                    if let chOut = abl[ch].mData {
                        memset(chOut, 0, frameCount * MemoryLayout<Float>.size)
                    }
                }
            }
            return
        }

        let voices = statePtr.pointee.voices
        for i in 0..<frameCount {
            var sum: Float = 0.0
            var vIdx = 0
            while vIdx < vCount {
                let pos = voices[vIdx].cursor
                let total = voices[vIdx].totalSamples
                if pos < total {
                    voices[vIdx].cursor = pos + 1
                    let phase = (Double(pos) * voices[vIdx].phaseInc).truncatingRemainder(dividingBy: 1.0)
                    let tri = phase < 0.5 ? (4.0 * phase - 1.0) : (3.0 - 4.0 * phase)
                    let env: Double
                    let attack = voices[vIdx].attackSamples
                    let sustainEnd = voices[vIdx].sustainEnd
                    if pos < attack {
                        env = Double(pos) / Double(attack)
                    } else if pos < sustainEnd {
                        env = 1.0
                    } else {
                        let relFrac = min(1.0, Double(pos - sustainEnd) / Double(voices[vIdx].releaseSamples))
                        env = 0.5 * (1.0 + cos(Double.pi * relFrac))
                    }
                    sum += Float(tri * env) * voices[vIdx].peakAmp
                }
                vIdx += 1
            }
            rawOut[i] = max(-1.0, min(1.0, sum))
        }

        var writeIdx = 0
        for readIdx in 0..<vCount {
            if voices[readIdx].cursor < voices[readIdx].totalSamples {
                if writeIdx != readIdx {
                    voices[writeIdx] = voices[readIdx]
                }
                writeIdx += 1
            }
        }
        statePtr.pointee.count = writeIdx
        os_unfair_lock_unlock(&statePtr.pointee.lock)

        if abl.count > 1 {
            for ch in 1..<abl.count {
                if let chOut = abl[ch].mData {
                    memcpy(chOut, rawOut, frameCount * MemoryLayout<Float>.size)
                }
            }
        }
    }

    func playBeep(freqHz: Double, durationMs: Int, volume: Float) {
        if !isReadyFast() {
            ensureStarted()
        }
        let safeFreq = max(220.0, min(8000.0, freqHz))
        let safeDurMs = max(80, min(500, durationMs))
        let safeVol = max(0.08, min(1.0, volume))
        let sr = Int(sampleRate)
        let total = max(960, (sr * safeDurMs) / 1000)
        let attack = max(1, (sr * 6) / 1000)
        let release = max(1, (sr * 30) / 1000)
        let sustainEnd = max(attack, total - release)

        let voice = BeepVoice(
            phaseInc: safeFreq / sampleRate,
            totalSamples: total,
            attackSamples: attack,
            sustainEnd: sustainEnd,
            releaseSamples: release,
            peakAmp: 0.55 * safeVol,
            cursor: 0
        )

        os_unfair_lock_lock(&voiceStatePtr.pointee.lock)
        let voices = voiceStatePtr.pointee.voices
        var count = voiceStatePtr.pointee.count
        if count >= VoiceRingState.capacity {
            for idx in 1..<VoiceRingState.capacity {
                voices[idx - 1] = voices[idx]
            }
            count = VoiceRingState.capacity - 1
        }
        voices[count] = voice
        voiceStatePtr.pointee.count = count + 1
        os_unfair_lock_unlock(&voiceStatePtr.pointee.lock)
    }

    private static func resolveSpeechVoice(_ voiceURI: String?) -> AVSpeechSynthesisVoice? {
        let raw = (voiceURI ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !raw.isEmpty && raw != "system" && raw != "android:system" {
            if let exact = AVSpeechSynthesisVoice(identifier: raw) {
                return exact
            }
            let voices = AVSpeechSynthesisVoice.speechVoices()
            if let byIdOrName = voices.first(where: {
                $0.identifier.caseInsensitiveCompare(raw) == .orderedSame ||
                $0.name.caseInsensitiveCompare(raw) == .orderedSame
            }) {
                return byIdOrName
            }
        }
        return AVSpeechSynthesisVoice(language: "en-US")
    }

    func speak(text: String, rate: Float, volume: Float, flush: Bool, seq: Int = 0, voiceURI: String? = nil) {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            if seq > 0 {
                DispatchQueue.main.async { [weak self] in
                    self?.onSpeechSeqFinished?(seq)
                }
            }
            return
        }

        let clampedRate = max(0.5, min(2.5, rate))
        let iosRate: Float
        if clampedRate <= 1.0 {
            iosRate = 0.25 + (clampedRate - 0.5) * 0.50 // 0.5 -> 0.25, 1.0 -> 0.50 (AVSpeechUtteranceDefaultSpeechRate)
        } else {
            iosRate = 0.50 + (clampedRate - 1.0) * (0.22 / 1.5) // 1.0 -> 0.50, 2.5 -> 0.72
        }

        let utt = AVSpeechUtterance(string: trimmed)
        utt.voice = Self.resolveSpeechVoice(voiceURI)
        utt.rate = max(AVSpeechUtteranceMinimumSpeechRate, min(AVSpeechUtteranceMaximumSpeechRate, iosRate))
        utt.volume = max(0.0, min(1.0, volume))

        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            if seq > 0 {
                self.utteranceSeqByID[ObjectIdentifier(utt)] = seq
            }
            if flush && self.synthesizer.isSpeaking {
                self.synthesizer.stopSpeaking(at: .immediate)
            }
            self.synthesizer.speak(utt)
        }
    }

    func stopSpeech() {
        DispatchQueue.main.async { [weak self] in
            guard let self = self else { return }
            self.utteranceSeqByID.removeAll()
            self.synthesizer.stopSpeaking(at: .immediate)
        }
    }

    func speechSynthesizer(_: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
        let key = ObjectIdentifier(utterance)
        if let seq = utteranceSeqByID.removeValue(forKey: key), seq > 0 {
            onSpeechSeqFinished?(seq)
        }
    }

    func speechSynthesizer(_: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
        let key = ObjectIdentifier(utterance)
        if let seq = utteranceSeqByID.removeValue(forKey: key), seq > 0 {
            onSpeechSeqFinished?(seq)
        }
    }

    func isSpeaking() -> Bool {
        if Thread.isMainThread {
            return synthesizer.isSpeaking
        }
        var speaking = false
        DispatchQueue.main.sync {
            speaking = synthesizer.isSpeaking
        }
        return speaking
    }
}

/// Full-screen `WKWebView` controller hosting the embedded SlapRF SPA and bridging native TTS,
/// crossing beeps, Keep-Screen-Awake, status-bar theme sync, LAN Pocket Server, and file export.
final class SlapRFViewController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
    static let prefLanEnabledKey = "slaprf.ios.lan_enabled"
    private static let syncPromptPrefix = "__slaprf_sync__:"

    private static let darkBg = UIColor(red: 0x0B / 255.0, green: 0x0C / 255.0, blue: 0x0F / 255.0, alpha: 1.0)
    private static let lightBg = UIColor(red: 0xF3 / 255.0, green: 0xF5 / 255.0, blue: 0xF8 / 255.0, alpha: 1.0)

    private let serverURL: String
    private var webView: WKWebView!
    private var isDarkTheme = true
    private var lastPushedKbCssPx: CGFloat = -1.0
    private let speechRecEngine = AVAudioEngine()
    private var speechRecRequest: SFSpeechAudioBufferRecognitionRequest?
    private var speechRecTask: SFSpeechRecognitionTask?
    private var speechRecSessionID: Int = 0
    private var speechSilenceTimer: Timer?

    init(serverURL: String) {
        self.serverURL = serverURL
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder _: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        return isDarkTheme ? .lightContent : .darkContent
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = Self.darkBg

        let userController = WKUserContentController()
        userController.add(WeakScriptMessageHandler(self), name: "slaprf")
        let initialStateScript = WKUserScript(
            source: Self.buildInitialStateJavaScript(),
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        userController.addUserScript(initialStateScript)
        let bridgeScript = WKUserScript(
            source: Self.injectedBridgeJavaScript,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        )
        userController.addUserScript(bridgeScript)

        // iPads without hardware AV1 decode (such as iPad A16 / iPad15,7) fail VTDecompressionSession
        // creation with kVTCouldNotFindVideoDecoderErr (-12906) when WebKit 27+ advertises av01 to
        // YouTube's MSE player, stalling video after ~1 s of audio. Filter av01 in YouTube embed
        // frames so YouTube always serves hardware-accelerated H.264 (avc1) / VP9.
        let youtubeCodecScript = WKUserScript(
            source: Self.youtubeAv1FilterJavaScript,
            injectionTime: .atDocumentStart,
            forMainFrameOnly: false
        )
        userController.addUserScript(youtubeCodecScript)

        let cfg = WKWebViewConfiguration()
        cfg.userContentController = userController
        cfg.allowsInlineMediaPlayback = true
        cfg.allowsPictureInPictureMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []

        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.translatesAutoresizingMaskIntoConstraints = false
        wv.isOpaque = false
        wv.backgroundColor = Self.darkBg
        wv.scrollView.backgroundColor = Self.darkBg
        wv.scrollView.contentInsetAdjustmentBehavior = .never
        wv.scrollView.bounces = false
        wv.navigationDelegate = self
        wv.uiDelegate = self
        if #available(iOS 16.4, *) {
            wv.isInspectable = true
        }
        self.webView = wv

        SlapRFAudioController.shared.onSpeechSeqFinished = { [weak self] seq in
            self?.webView?.evaluateJavaScript(
                "if(window.__slaprfIosSpeakSeq===\(seq))window.__slaprfIosSpeaking=false;",
                completionHandler: nil
            )
        }

        view.addSubview(wv)
        NSLayoutConstraint.activate([
            wv.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            wv.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            wv.leadingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.leadingAnchor),
            wv.trailingAnchor.constraint(equalTo: view.safeAreaLayoutGuide.trailingAnchor),
        ])

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleKeyboardWillChangeFrame(_:)),
            name: UIResponder.keyboardWillChangeFrameNotification,
            object: nil
        )
        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleAppDidBecomeActive(_:)),
            name: UIApplication.didBecomeActiveNotification,
            object: nil
        )

        if let url = URL(string: serverURL) {
            let cacheTypes: Set<String> = [WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache]
            WKWebsiteDataStore.default().removeData(ofTypes: cacheTypes, modifiedSince: .distantPast) {
                let req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15.0)
                wv.load(req)
            }
        }
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
    }

    @objc private func handleAppDidBecomeActive(_: Notification) {
        let lanJson = Self.getLanStatusJson()
        if let encoded = try? JSONSerialization.data(withJSONObject: [lanJson]),
           let arrStr = String(data: encoded, encoding: .utf8) {
            webView?.evaluateJavaScript(
                "if(window.__slaprfSetCachedLanJson)window.__slaprfSetCachedLanJson((\(arrStr))[0]);",
                completionHandler: nil
            )
        }
    }

    private static func buildInitialStateJavaScript() -> String {
        let lanJson = getLanStatusJson()
        var webPrefs: [String: String] = [:]
        let prefix = "slaprf.web."
        for (k, v) in UserDefaults.standard.dictionaryRepresentation() {
            if k.hasPrefix(prefix), let strVal = v as? String {
                webPrefs[String(k.dropFirst(prefix.count))] = strVal
            }
        }
        let payload: [String: Any] = [
            "lanJson": lanJson,
            "prefs": webPrefs,
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: payload),
              let jsonStr = String(data: data, encoding: .utf8) else {
            return "window.__slaprfBootstrap = { lanJson: '', prefs: {} };"
        }
        return "window.__slaprfBootstrap = \(jsonStr);"
    }

    private func applyTheme(dark: Bool) {
        isDarkTheme = dark
        let bg = dark ? Self.darkBg : Self.lightBg
        view.backgroundColor = bg
        view.window?.backgroundColor = bg
        webView?.backgroundColor = bg
        webView?.scrollView.backgroundColor = bg
        setNeedsStatusBarAppearanceUpdate()
    }

    @objc private func handleKeyboardWillChangeFrame(_ notification: Notification) {
        guard let info = notification.userInfo,
              let endFrameVal = info[UIResponder.keyboardFrameEndUserInfoKey] as? NSValue else {
            return
        }
        let endFrameInView = view.convert(endFrameVal.cgRectValue, from: nil)
        let overlap = max(0.0, view.bounds.maxY - endFrameInView.minY - view.safeAreaInsets.bottom)
        let durationSec = (info[UIResponder.keyboardAnimationDurationUserInfoKey] as? NSNumber)?.doubleValue ?? 0.25
        let durationMs = max(0, Int((durationSec * 1000.0).rounded()))
        let showing = overlap > 1.0

        if durationMs == 0 && abs(overlap - lastPushedKbCssPx) < 0.25 {
            return
        }
        lastPushedKbCssPx = overlap
        let js = String(
            format: "if(window.__slaprfSetKbOffset)window.__slaprfSetKbOffset(%.2f,%d,%@);",
            overlap,
            durationMs,
            showing ? "true" : "false"
        )
        webView?.evaluateJavaScript(js, completionHandler: nil)
    }

    // MARK: - Native Go C String Helpers

    static func callGoString(_ ptr: UnsafeMutablePointer<CChar>?) -> String {
        guard let ptr = ptr else { return "" }
        defer { SlapRFFreeString(ptr) }
        return String(cString: ptr)
    }

    static func getLanStatusJson() -> String {
        return callGoString(SlapRFGetLanStatusJson())
    }

    static func setLanEnabled(_ enabled: Bool) -> String {
        UserDefaults.standard.set(enabled, forKey: prefLanEnabledKey)
        return callGoString(SlapRFSetLanEnabled(enabled ? 1 : 0))
    }

    // MARK: - WKScriptMessageHandler (Async Fire-and-Forget Bridge)

    func userContentController(_: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "slaprf",
              let body = message.body as? [String: Any],
              let op = body["op"] as? String else {
            return
        }

        switch op {
        case "speak":
            let text = (body["text"] as? String) ?? ""
            let rate = (body["rate"] as? NSNumber)?.floatValue ?? 1.0
            let volume = (body["volume"] as? NSNumber)?.floatValue ?? 1.0
            let flush = (body["flush"] as? Bool) ?? false
            let seq = (body["seq"] as? NSNumber)?.intValue ?? 0
            let voiceURI = body["voiceURI"] as? String
            SlapRFAudioController.shared.speak(text: text, rate: rate, volume: volume, flush: flush, seq: seq, voiceURI: voiceURI)

        case "stopSpeech":
            SlapRFAudioController.shared.stopSpeech()

        case "playBeep":
            let freq = (body["freqHz"] as? NSNumber)?.doubleValue ?? 880.0
            let dur = (body["durationMs"] as? NSNumber)?.intValue ?? 140
            let vol = (body["volume"] as? NSNumber)?.floatValue ?? 0.8
            SlapRFAudioController.shared.playBeep(freqHz: freq, durationMs: dur, volume: vol)

        case "setKeepScreenOn":
            let enabled = (body["enabled"] as? Bool) ?? false
            UIApplication.shared.isIdleTimerDisabled = enabled

        case "setThemeMode":
            let mode = (body["mode"] as? String) ?? "dark"
            applyTheme(dark: mode.lowercased() != "light")

        case "setStringPref":
            if let key = body["key"] as? String {
                let clean = key.trimmingCharacters(in: .whitespacesAndNewlines)
                if !clean.isEmpty {
                    let val = (body["value"] as? String) ?? ""
                    UserDefaults.standard.set(val, forKey: "slaprf.web." + clean)
                }
            }

        case "saveBase64File":
            let filename = (body["filename"] as? String) ?? "slaprf-export.json"
            let base64 = (body["base64Data"] as? String) ?? ""
            exportBase64File(filename: filename, base64Data: base64)

        case "startSpeechRec":
            let sid = (body["sid"] as? NSNumber)?.intValue ?? 0
            let lang = (body["lang"] as? String) ?? "en-US"
            let continuous = (body["continuous"] as? Bool) ?? false
            startNativeSpeechRecognition(sid: sid, lang: lang, continuous: continuous)

        case "stopSpeechRec":
            let sid = (body["sid"] as? NSNumber)?.intValue ?? 0
            stopNativeSpeechRecognition(sid: sid, abort: false)

        case "abortSpeechRec":
            let sid = (body["sid"] as? NSNumber)?.intValue ?? 0
            stopNativeSpeechRecognition(sid: sid, abort: true)

        default:
            break
        }
    }

    private func exportBase64File(filename: String, base64Data: String) {
        guard !base64Data.isEmpty,
              let data = Data(base64Encoded: base64Data, options: [.ignoreUnknownCharacters]) else {
            return
        }
        let rawName = (filename as NSString).lastPathComponent.trimmingCharacters(in: .whitespacesAndNewlines)
        let safeName = rawName.isEmpty ? "slaprf-export.json" : rawName
        let exportDir = FileManager.default.temporaryDirectory.appendingPathComponent("slaprf-exports", isDirectory: true)
        try? FileManager.default.createDirectory(at: exportDir, withIntermediateDirectories: true)
        let fileURL = exportDir.appendingPathComponent(safeName)
        do {
            try data.write(to: fileURL, options: .atomic)
        } catch {
            return
        }

        let picker = UIDocumentPickerViewController(forExporting: [fileURL], asCopy: true)
        if let pop = picker.popoverPresentationController {
            pop.sourceView = view
            pop.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            pop.permittedArrowDirections = []
        }
        present(picker, animated: true)
    }

    // MARK: - Native SFSpeechRecognizer Polyfill for WKWebView Voice Orb

    private func emitSpeechRecJSEvent(sid: Int, payload: [String: Any]) {
        guard sid > 0,
              let data = try? JSONSerialization.data(withJSONObject: payload),
              let jsonStr = String(data: data, encoding: .utf8) else {
            return
        }
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript(
                "if(window.__slaprfOnNativeSpeechEvent)window.__slaprfOnNativeSpeechEvent(\(sid),\(jsonStr));",
                completionHandler: nil
            )
        }
    }

    private func startNativeSpeechRecognition(sid: Int, lang: String, continuous: Bool) {
        guard sid > 0 else { return }
        teardownNativeSpeechRecognition(restorePlaybackCategory: false)
        speechRecSessionID = sid

        SFSpeechRecognizer.requestAuthorization { [weak self] authStatus in
            DispatchQueue.main.async {
                guard let self = self, self.speechRecSessionID == sid else { return }
                guard authStatus == .authorized else {
                    self.emitSpeechRecJSEvent(sid: sid, payload: ["type": "error", "error": "not-allowed"])
                    self.emitSpeechRecJSEvent(sid: sid, payload: ["type": "end"])
                    self.speechRecSessionID = 0
                    return
                }
                AVAudioSession.sharedInstance().requestRecordPermission { [weak self] granted in
                    DispatchQueue.main.async {
                        guard let self = self, self.speechRecSessionID == sid else { return }
                        guard granted else {
                            self.emitSpeechRecJSEvent(sid: sid, payload: ["type": "error", "error": "audio-capture"])
                            self.emitSpeechRecJSEvent(sid: sid, payload: ["type": "end"])
                            self.speechRecSessionID = 0
                            return
                        }
                        self.beginAuthorizedSpeechRecognition(sid: sid, lang: lang, continuous: continuous)
                    }
                }
            }
        }
    }

    private func beginAuthorizedSpeechRecognition(sid: Int, lang: String, continuous: Bool) {
        let locale = Locale(identifier: lang.isEmpty ? "en-US" : lang)
        guard let recognizer = SFSpeechRecognizer(locale: locale) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US")),
              recognizer.isAvailable else {
            emitSpeechRecJSEvent(sid: sid, payload: ["type": "error", "error": "service-not-allowed"])
            emitSpeechRecJSEvent(sid: sid, payload: ["type": "end"])
            speechRecSessionID = 0
            return
        }

        let audioSession = AVAudioSession.sharedInstance()
        do {
            try audioSession.setCategory(
                .playAndRecord,
                mode: .measurement,
                options: [.defaultToSpeaker, .allowBluetoothHFP, .allowBluetoothA2DP, .mixWithOthers]
            )
            try audioSession.setActive(true, options: .notifyOthersOnDeactivation)
        } catch {
            emitSpeechRecJSEvent(sid: sid, payload: ["type": "error", "error": "audio-capture"])
            emitSpeechRecJSEvent(sid: sid, payload: ["type": "end"])
            speechRecSessionID = 0
            restorePlaybackAudioCategory()
            return
        }

        let req = SFSpeechAudioBufferRecognitionRequest()
        req.shouldReportPartialResults = true
        if recognizer.supportsOnDeviceRecognition {
            req.requiresOnDeviceRecognition = true
        }
        self.speechRecRequest = req

        let inputNode = speechRecEngine.inputNode
        inputNode.removeTap(onBus: 0)
        let format = inputNode.outputFormat(forBus: 0)
        guard format.sampleRate > 0 && format.channelCount > 0 else {
            emitSpeechRecJSEvent(sid: sid, payload: ["type": "error", "error": "audio-capture"])
            emitSpeechRecJSEvent(sid: sid, payload: ["type": "end"])
            teardownNativeSpeechRecognition(restorePlaybackCategory: true)
            return
        }

        var lastLevelPushTime: CFAbsoluteTime = 0
        inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self, weak req] buffer, _ in
            req?.append(buffer)
            let now = CFAbsoluteTimeGetCurrent()
            if now - lastLevelPushTime >= 0.05,
               let chData = buffer.floatChannelData?[0] {
                let n = Int(buffer.frameLength)
                if n > 0 {
                    var sumSq: Float = 0
                    let step = max(1, n / 128)
                    var count = 0
                    var i = 0
                    while i < n {
                        let s = chData[i]
                        sumSq += s * s
                        count += 1
                        i += step
                    }
                    let rms = sqrt(sumSq / Float(max(1, count)))
                    let level = min(1.0, pow(Double(rms) * 5.2, 0.78))
                    lastLevelPushTime = now
                    DispatchQueue.main.async { [weak self] in
                        self?.webView?.evaluateJavaScript(
                            String(format: "window.__slaprfNativeMicLevel=%.3f;", level),
                            completionHandler: nil
                        )
                    }
                }
            }
        }

        var latestTranscript = ""
        self.speechRecTask = recognizer.recognitionTask(with: req) { [weak self] result, error in
            DispatchQueue.main.async { [weak self] in
                guard let self = self, self.speechRecSessionID == sid else { return }
                if let result = result {
                    let text = result.bestTranscription.formattedString
                    latestTranscript = text
                    let isFinal = result.isFinal
                    self.emitSpeechRecJSEvent(sid: sid, payload: [
                        "type": "result",
                        "transcript": text,
                        "isFinal": isFinal,
                    ])
                    if isFinal {
                        self.finishNativeSpeechSession(sid: sid)
                        return
                    }
                    if !continuous && !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                        self.speechSilenceTimer?.invalidate()
                        self.speechSilenceTimer = Timer.scheduledTimer(withTimeInterval: 1.35, repeats: false) { [weak self] _ in
                            guard let self = self, self.speechRecSessionID == sid else { return }
                            if !latestTranscript.isEmpty {
                                self.emitSpeechRecJSEvent(sid: sid, payload: [
                                    "type": "result",
                                    "transcript": latestTranscript,
                                    "isFinal": true,
                                ])
                            }
                            self.finishNativeSpeechSession(sid: sid)
                        }
                    }
                }
                if error != nil {
                    if latestTranscript.isEmpty {
                        self.emitSpeechRecJSEvent(sid: sid, payload: ["type": "error", "error": "no-speech"])
                    } else {
                        self.emitSpeechRecJSEvent(sid: sid, payload: [
                            "type": "result",
                            "transcript": latestTranscript,
                            "isFinal": true,
                        ])
                    }
                    self.finishNativeSpeechSession(sid: sid)
                }
            }
        }

        do {
            speechRecEngine.prepare()
            try speechRecEngine.start()
        } catch {
            emitSpeechRecJSEvent(sid: sid, payload: ["type": "error", "error": "audio-capture"])
            finishNativeSpeechSession(sid: sid)
        }
    }

    private func stopNativeSpeechRecognition(sid: Int, abort: Bool) {
        guard speechRecSessionID == sid || sid == 0 else { return }
        let activeSid = speechRecSessionID
        if abort {
            teardownNativeSpeechRecognition(restorePlaybackCategory: true)
            if activeSid > 0 {
                emitSpeechRecJSEvent(sid: activeSid, payload: ["type": "end"])
            }
            return
        }
        speechSilenceTimer?.invalidate()
        speechSilenceTimer = nil
        if speechRecEngine.isRunning {
            speechRecEngine.stop()
            speechRecEngine.inputNode.removeTap(onBus: 0)
        }
        speechRecRequest?.endAudio()
        // Safety fallback if recognitionTask doesn't emit isFinal within 450ms after endAudio()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.45) { [weak self] in
            guard let self = self, self.speechRecSessionID == activeSid, activeSid > 0 else { return }
            self.finishNativeSpeechSession(sid: activeSid)
        }
    }

    private func finishNativeSpeechSession(sid: Int) {
        guard speechRecSessionID == sid else { return }
        teardownNativeSpeechRecognition(restorePlaybackCategory: true)
        emitSpeechRecJSEvent(sid: sid, payload: ["type": "end"])
    }

    private func teardownNativeSpeechRecognition(restorePlaybackCategory: Bool) {
        speechSilenceTimer?.invalidate()
        speechSilenceTimer = nil
        speechRecSessionID = 0
        if speechRecEngine.isRunning {
            speechRecEngine.stop()
        }
        speechRecEngine.inputNode.removeTap(onBus: 0)
        speechRecRequest?.endAudio()
        speechRecRequest = nil
        speechRecTask?.cancel()
        speechRecTask = nil
        DispatchQueue.main.async { [weak self] in
            self?.webView?.evaluateJavaScript("window.__slaprfNativeMicLevel=0;", completionHandler: nil)
        }
        if restorePlaybackCategory {
            restorePlaybackAudioCategory()
        }
    }

    private func restorePlaybackAudioCategory() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [.mixWithOthers])
        try? session.setActive(true)
        SlapRFAudioController.shared.ensureStarted()
    }

    // MARK: - WKUIDelegate (Sync Prompt Bridge + Standard Dialogs + target="_blank")

    func webView(
        _: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame _: WKFrameInfo,
        completionHandler: @escaping (String?) -> Void
    ) {
        if prompt.hasPrefix(Self.syncPromptPrefix) {
            let jsonStr = String(prompt.dropFirst(Self.syncPromptPrefix.count))
            guard let data = jsonStr.data(using: .utf8),
                  let payload = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
                  let op = payload["op"] as? String else {
                completionHandler("")
                return
            }
            switch op {
            case "getLanStatusJson":
                completionHandler(Self.getLanStatusJson())
            case "setLanEnabled":
                let enabled = (payload["enabled"] as? Bool) ?? false
                completionHandler(Self.setLanEnabled(enabled))
            case "getStringPref":
                let key = ((payload["key"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
                if key.isEmpty {
                    completionHandler("")
                } else {
                    completionHandler(UserDefaults.standard.string(forKey: "slaprf.web." + key) ?? "")
                }
            case "isSpeaking":
                completionHandler(SlapRFAudioController.shared.isSpeaking() ? "1" : "0")
            default:
                completionHandler("")
            }
            return
        }

        let alert = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        alert.addTextField { tf in tf.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in
            completionHandler(alert.textFields?.first?.text ?? "")
        })
        present(alert, animated: true)
    }

    func webView(
        _: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame _: WKFrameInfo,
        completionHandler: @escaping () -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(alert, animated: true)
    }

    func webView(
        _: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame _: WKFrameInfo,
        completionHandler: @escaping (Bool) -> Void
    ) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }

    func webView(
        _: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame _: WKFrameInfo,
        type _: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let host = origin.host.lowercased()
        if host == "127.0.0.1" || host == "localhost" {
            decisionHandler(.grant)
        } else {
            decisionHandler(.prompt)
        }
    }

    func webView(
        _: WKWebView,
        createWebViewWith _: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures _: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
        return nil
    }

    // MARK: - WKNavigationDelegate

    func webView(
        _: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.allow)
            return
        }
        let scheme = (url.scheme ?? "").lowercased()
        let host = (url.host ?? "").lowercased()
        if let targetFrame = navigationAction.targetFrame, !targetFrame.isMainFrame {
            if navigationAction.navigationType == .linkActivated,
               scheme == "http" || scheme == "https",
               host != "127.0.0.1", host != "localhost",
               !url.path.hasPrefix("/embed/") {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
                decisionHandler(.cancel)
                return
            }
            if scheme == "http" || scheme == "https" || scheme == "about" || scheme == "blob" || scheme == "data" {
                decisionHandler(.allow)
            } else {
                decisionHandler(.cancel)
            }
            return
        }
        if scheme != "http" && scheme != "https" {
            if scheme == "about" || scheme == "blob" || scheme == "data" {
                decisionHandler(.allow)
            } else {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
                decisionHandler(.cancel)
            }
            return
        }
        if host == "127.0.0.1" || host == "localhost" {
            decisionHandler(.allow)
            return
        }
        UIApplication.shared.open(url, options: [:], completionHandler: nil)
        decisionHandler(.cancel)
    }

    private static let injectedBridgeJavaScript: String = """
    (function() {
      if (window.SlapRFNative) return;
      function post(msg) {
        try {
          if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.slaprf) {
            window.webkit.messageHandlers.slaprf.postMessage(msg);
          }
        } catch (e) {}
      }
      function syncCall(msg) {
        try {
          var res = window.prompt("__slaprf_sync__:" + JSON.stringify(msg), "");
          return typeof res === "string" ? res : "";
        } catch (e) {
          return "";
        }
      }
      var boot = window.__slaprfBootstrap || {};
      var cachedLanJson = typeof boot.lanJson === "string" && boot.lanJson ? boot.lanJson : '{"enabled":false,"port":0,"urls":[]}';
      var cachedPrefs = (boot.prefs && typeof boot.prefs === "object") ? boot.prefs : {};
      window.__slaprfSetCachedLanJson = function(nextJson) {
        if (typeof nextJson === "string" && nextJson) {
          cachedLanJson = nextJson;
        }
      };
      var bridge = {
        platform: "ios",
        isAndroidApp: function() { return true; },
        isIosApp: function() { return true; },
        speak: function(text, rate, volume, flush, voiceURI) {
          var seq = (window.__slaprfIosSpeakSeq = (window.__slaprfIosSpeakSeq || 0) + 1);
          var clean = String(text || "");
          window.__slaprfIosSpeaking = clean.trim().length > 0;
          post({ op: "speak", text: clean, rate: Number(rate || 1), volume: Number(volume ?? 1), flush: Boolean(flush), seq: seq, voiceURI: String(voiceURI || "") });
        },
        stopSpeech: function() {
          window.__slaprfIosSpeakSeq = (window.__slaprfIosSpeakSeq || 0) + 1;
          window.__slaprfIosSpeaking = false;
          post({ op: "stopSpeech" });
        },
        isSpeaking: function() { return Boolean(window.__slaprfIosSpeaking); },
        playBeep: function(freqHz, durationMs, volume) {
          post({ op: "playBeep", freqHz: Number(freqHz || 880), durationMs: Number(durationMs || 140), volume: Number(volume ?? 0.8) });
        },
        setKeepScreenOn: function(enabled) { post({ op: "setKeepScreenOn", enabled: Boolean(enabled) }); },
        setThemeMode: function(mode) { post({ op: "setThemeMode", mode: String(mode || "dark") }); },
        getLanStatusJson: function() { return cachedLanJson; },
        setLanEnabled: function(enabled) {
          var res = syncCall({ op: "setLanEnabled", enabled: Boolean(enabled) });
          if (res) cachedLanJson = res;
          return cachedLanJson;
        },
        getStringPref: function(key) {
          var k = String(key || "");
          return Object.prototype.hasOwnProperty.call(cachedPrefs, k) ? String(cachedPrefs[k] || "") : "";
        },
        setStringPref: function(key, value) {
          var k = String(key || "");
          var v = String(value ?? "");
          if (k) cachedPrefs[k] = v;
          post({ op: "setStringPref", key: k, value: v });
        },
        saveBase64File: function(filename, mimeType, base64Data) {
          post({ op: "saveBase64File", filename: String(filename || ""), mimeType: String(mimeType || ""), base64Data: String(base64Data || "") });
        }
      };
      window.SlapRFNative = bridge;
      window.SlapRFAndroid = bridge;

      // Always override WKWebView's built-in SpeechRecognition / webkitSpeechRecognition with native
      // SFSpeechRecognizer + AVAudioEngine: in iOS Simulator, WebKit's MockAudioCapture SpeechRecognition
      // immediately emits a synthetic "Test" transcript and fires onend in a tight loop, and on physical
      // iOS devices WKWebView's sandboxed WebSpeech lacks full on-device SFSpeechRecognizer control.
      (function installNativeSpeechRecognition() {
        var nextSpeechSid = 1;
        var activeSpeechMap = {};
        window.__slaprfNativeMicLevel = 0;
        window.__slaprfOnNativeSpeechEvent = function(sid, ev) {
          var inst = activeSpeechMap[sid];
          if (!inst || !ev) return;
          if (ev.type === "result") {
            if (typeof inst.onresult === "function") {
              var alt = { transcript: String(ev.transcript || ""), confidence: 0.95 };
              var resItem = { 0: alt, length: 1, isFinal: Boolean(ev.isFinal) };
              inst.onresult({ resultIndex: 0, results: { 0: resItem, length: 1 } });
            }
          } else if (ev.type === "error") {
            if (typeof inst.onerror === "function") {
              inst.onerror({ error: String(ev.error || "aborted") });
            }
          } else if (ev.type === "end") {
            delete activeSpeechMap[sid];
            if (inst._sid === sid) {
              inst._sid = 0;
            }
            if (typeof inst.onend === "function") {
              inst.onend();
            }
          }
        };
        function NativeSpeechRecognition() {
          this.lang = "en-US";
          this.continuous = false;
          this.interimResults = true;
          this.maxAlternatives = 1;
          this.onresult = null;
          this.onerror = null;
          this.onend = null;
          this._sid = 0;
        }
        NativeSpeechRecognition.prototype.start = function() {
          if (this._sid) return;
          var sid = nextSpeechSid++;
          this._sid = sid;
          activeSpeechMap[sid] = this;
          post({ op: "startSpeechRec", sid: sid, lang: String(this.lang || "en-US"), continuous: Boolean(this.continuous) });
        };
        NativeSpeechRecognition.prototype.stop = function() {
          if (!this._sid) return;
          post({ op: "stopSpeechRec", sid: this._sid });
        };
        NativeSpeechRecognition.prototype.abort = function() {
          if (!this._sid) return;
          var sid = this._sid;
          this._sid = 0;
          delete activeSpeechMap[sid];
          post({ op: "abortSpeechRec", sid: sid });
        };
        window.SpeechRecognition = NativeSpeechRecognition;
        window.webkitSpeechRecognition = NativeSpeechRecognition;
      })();
    })();
    """

    private static let youtubeAv1FilterJavaScript: String = """
    (function() {
      var host = (location && location.hostname || "").toLowerCase();
      if (host.indexOf("youtube") === -1) return;
      function hasAv1(t) { return typeof t === "string" && /av01/i.test(t); }
      ["MediaSource", "ManagedMediaSource", "WebKitMediaSource"].forEach(function(name) {
        var MS = window[name];
        if (MS && typeof MS.isTypeSupported === "function") {
          var orig = MS.isTypeSupported.bind(MS);
          MS.isTypeSupported = function(type) {
            if (hasAv1(type)) return false;
            return orig(type);
          };
        }
      });
      if (window.HTMLMediaElement && HTMLMediaElement.prototype.canPlayType) {
        var origCanPlay = HTMLMediaElement.prototype.canPlayType;
        HTMLMediaElement.prototype.canPlayType = function(type) {
          if (hasAv1(type)) return "";
          return origCanPlay.call(this, type);
        };
      }
      if (navigator.mediaCapabilities && typeof navigator.mediaCapabilities.decodingInfo === "function") {
        var origDec = navigator.mediaCapabilities.decodingInfo.bind(navigator.mediaCapabilities);
        navigator.mediaCapabilities.decodingInfo = function(cfg) {
          var ct = cfg && cfg.video && cfg.video.contentType;
          if (hasAv1(ct)) {
            return Promise.resolve({ supported: false, smooth: false, powerEfficient: false });
          }
          return origDec(cfg);
        };
      }
    })();
    """
}
