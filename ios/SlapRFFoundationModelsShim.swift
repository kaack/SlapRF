import Darwin
import Foundation

#if canImport(FoundationModels)
import FoundationModels
#endif

/// Native Apple Intelligence (`FoundationModels`) <-> SlapRF MCP bridge for iOS / iPadOS 26+.
///
/// - Weak-linked against `FoundationModels.framework` and guarded by `#if canImport(FoundationModels)`
///   and `@available(iOS 26.0, *)` so `SlapRF.app` continues to compile on older Xcode SDKs and
///   run cleanly on iOS 16–25 or non-Apple-Intelligence devices (such as iPad A16).
/// - Executes SlapRF's in-process Go MCP tools directly over C (`SlapRFAIListMCPToolsJson` /
///   `SlapRFAICallMCPToolJson`) with zero network overhead and streams live `start`, `tool_start`,
///   `tool_done`, `delta`, and `done` events back to `POST /v1/ai/chat`.
final class SlapRFFoundationModelsShim {
    static let shared = SlapRFFoundationModelsShim()

    private static var didRegister = false
    private let lock = NSLock()
    private var tasksByReqID: [Int64: Task<Void, Never>] = [:]
    private var activeConversationID: String = ""
    private var activeRouteSignature: String = ""
    private var recentTurnHistory: [(user: String, assistant: String)] = []

    #if canImport(FoundationModels)
    // Stored as `AnyObject?` so the outer class does not require `@available(iOS 26.0, *)`.
    private var cachedSessionBox: AnyObject?
    #endif

    private init() {}

    static func registerWithGoBridge() {
        guard !didRegister else { return }
        didRegister = true
        slaprf_ios_register_ai_callbacks(
            cAIStatusJson,
            cAIPrewarm,
            cAIReset,
            cAICancel,
            cAIStartChat
        )
    }

    // MARK: - Helper C String & Event Emitters

    fileprivate static func makeCString(_ str: String) -> UnsafeMutablePointer<CChar>? {
        return strdup(str)
    }

    fileprivate static func emitEvent(reqID: Int64, payload: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(payload),
              let data = try? JSONSerialization.data(withJSONObject: payload),
              let jsonStr = String(data: data, encoding: .utf8),
              let cstr = strdup(jsonStr) else {
            return
        }
        defer { free(cstr) }
        SlapRFAIEmitStreamEvent(reqID, cstr)
    }

    fileprivate static func fetchRawMCPTools() -> [[String: Any]] {
        let jsonStr = SlapRFViewController.callGoString(SlapRFAIListMCPToolsJson())
        guard let data = jsonStr.data(using: .utf8),
              let arr = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else {
            return []
        }
        return arr
    }

    fileprivate static func invokeMCPToolSync(name: String, argsJson: String) -> String {
        let cName = strdup(name)
        let cArgs = strdup(argsJson)
        defer {
            if let cName = cName { free(cName) }
            if let cArgs = cArgs { free(cArgs) }
        }
        return SlapRFViewController.callGoString(SlapRFAICallMCPToolJson(cName, cArgs))
    }

    // MARK: - Status, Prewarm, Reset, Cancel, Chat

    func statusJSON() -> String {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            return Self.probeFoundationModelsStatusJSON()
        }
        #endif
        return Self.encodeJSON([
            "installed": false,
            "available": false,
            "detail": "Apple Intelligence requires iOS / iPadOS 26 or newer on an Apple Intelligence-capable device.",
        ])
    }

    func prewarm() {
        #if canImport(FoundationModels)
        if #available(iOS 26.0, *) {
            Task.detached(priority: .utility) {
                await self.prewarmAvailableSession()
            }
        }
        #endif
    }

    func resetConversation() {
        lock.lock()
        let tasks = Array(tasksByReqID.values)
        tasksByReqID.removeAll()
        activeConversationID = ""
        activeRouteSignature = ""
        recentTurnHistory.removeAll()
        #if canImport(FoundationModels)
        cachedSessionBox = nil
        #endif
        lock.unlock()

        for t in tasks {
            t.cancel()
        }
    }

    func cancelRequest(reqID: Int64) {
        lock.lock()
        let task = tasksByReqID.removeValue(forKey: reqID)
        lock.unlock()
        task?.cancel()
    }

    func startChat(reqID: Int64, reqJSON: String) {
        let task = Task.detached(priority: .userInitiated) {
            defer {
                self.removeTask(reqID: reqID)
            }
            #if canImport(FoundationModels)
            if #available(iOS 26.0, *) {
                await self.runFoundationModelsTurn(reqID: reqID, reqJSON: reqJSON)
                return
            }
            #endif
            Self.emitEvent(reqID: reqID, payload: [
                "type": "error",
                "error": "Apple Intelligence (FoundationModels) requires iOS / iPadOS 26 or newer.",
            ])
        }
        lock.lock()
        tasksByReqID[reqID] = task
        lock.unlock()
    }

    fileprivate func removeTask(reqID: Int64) {
        lock.lock()
        tasksByReqID.removeValue(forKey: reqID)
        lock.unlock()
    }

    fileprivate func ensureActiveConversationID() -> String {
        lock.lock()
        defer { lock.unlock() }
        if activeConversationID.isEmpty {
            activeConversationID = "apple-fm-" + UUID().uuidString.lowercased()
        }
        return activeConversationID
    }

    fileprivate static func encodeJSON(_ dict: [String: Any]) -> String {
        guard let data = try? JSONSerialization.data(withJSONObject: dict),
              let s = String(data: data, encoding: .utf8) else {
            return "{\"installed\":false,\"available\":false}"
        }
        return s
    }
}

#if canImport(FoundationModels)
@available(iOS 26.0, *)
private struct SlapRFMCPDynamicTool: FoundationModels.Tool {
    typealias Arguments = GeneratedContent
    typealias Output = String

    let reqIDBox: SlapRFActiveRequestBox
    let name: String
    let description: String
    let parameters: GenerationSchema

    func call(arguments: GeneratedContent) async throws -> String {
        try Task.checkCancellation()
        let argsJSON = arguments.jsonString
        let activeReqID = reqIDBox.currentReqID
        let convID = reqIDBox.currentConvID

        var parsedArgs: Any = [:]
        if let data = argsJSON.data(using: .utf8),
           let obj = try? JSONSerialization.jsonObject(with: data) {
            parsedArgs = obj
        }

        if activeReqID > 0 {
            SlapRFFoundationModelsShim.emitEvent(reqID: activeReqID, payload: [
                "type": "tool_start",
                "conversationId": convID,
                "tool": name,
                "args": parsedArgs,
            ])
        }

        let t0 = Date()
        let rawResult = await Task.detached(priority: .userInitiated) {
            SlapRFFoundationModelsShim.invokeMCPToolSync(name: name, argsJson: argsJSON)
        }.value
        let durMs = Int64((Date().timeIntervalSince(t0) * 1000.0).rounded())

        if activeReqID > 0 {
            SlapRFFoundationModelsShim.emitEvent(reqID: activeReqID, payload: [
                "type": "tool_done",
                "conversationId": convID,
                "tool": name,
                "durationMs": max(1, durMs),
            ])
        }

        return Self.compactToolResult(rawResult, maxChars: 2400)
    }

    private static func compactToolResult(_ raw: String, maxChars: Int) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.count <= maxChars {
            return trimmed.isEmpty ? "{\"ok\":true}" : trimmed
        }
        let prefix = String(trimmed.prefix(maxChars))
        return prefix + "...(truncated)"
    }
}

@available(iOS 26.0, *)
private final class SlapRFActiveRequestBox: @unchecked Sendable {
    private let lock = NSLock()
    private var _reqID: Int64 = 0
    private var _convID: String = ""

    var currentReqID: Int64 {
        lock.lock()
        defer { lock.unlock() }
        return _reqID
    }

    var currentConvID: String {
        lock.lock()
        defer { lock.unlock() }
        return _convID
    }

    func set(reqID: Int64, convID: String) {
        lock.lock()
        _reqID = reqID
        _convID = convID
        lock.unlock()
    }
}

@available(iOS 26.0, *)
private final class SlapRFSessionHolder {
    let session: LanguageModelSession
    let reqBox: SlapRFActiveRequestBox

    init(session: LanguageModelSession, reqBox: SlapRFActiveRequestBox) {
        self.session = session
        self.reqBox = reqBox
    }
}

@available(iOS 26.0, *)
extension SlapRFFoundationModelsShim {
    private static let baseToolPriority: [String] = [
        "system_get_overview",
        "ui_control",
        "pilots_list",
        "pilots_upsert",
        "pilots_delete",
        "pilot_analytics",
        "practice_list_sessions",
        "practice_manage_session",
        "practice_control_session",
        "practice_manage_pilots",
        "practice_manage_laps",
        "race_list_sessions",
        "race_manage_session",
        "race_manage_roster",
        "race_manage_heats",
        "race_control_lifecycle",
        "race_control_heat",
        "race_get_standings",
        "race_marshal_pilot",
        "timers_manage",
        "track_get",
        "track_manage_gates",
        "sim_control",
        "sim_hardware_manage",
    ]

    fileprivate static func probeFoundationModelsStatusJSON() -> String {
        let model = SystemLanguageModel.default
        var variantLabel = "On-Device Neural Engine"
        if #available(iOS 27.0, *) {
            let v = model.variant.displayName.trimmingCharacters(in: .whitespacesAndNewlines)
            let ctxK = max(4, model.contextSize / 1024)
            variantLabel = v.isEmpty ? "On-Device (\(ctxK)K)" : "\(v) (\(ctxK)K)"
        }

        switch model.availability {
        case .available:
            return encodeJSON([
                "installed": true,
                "available": true,
                "variant": variantLabel,
                "detail": "Ready on device — runs privately via Apple FoundationModels + SlapRF MCP with zero sign-in.",
                "efforts": ["low", "medium", "high"],
            ])
        case .unavailable(let reason):
            switch reason {
            case .deviceNotEligible:
                // Hide AI Assistant cleanly on hardware without Apple Intelligence (e.g. iPad A16 / 6 GB RAM).
                return encodeJSON([
                    "installed": false,
                    "available": false,
                    "variant": variantLabel,
                    "detail": "This device does not support Apple Intelligence.",
                ])
            case .appleIntelligenceNotEnabled:
                return encodeJSON([
                    "installed": false,
                    "available": false,
                    "variant": variantLabel,
                    "detail": "Enable Apple Intelligence in Settings -> Apple Intelligence & Siri to use the on-device AI Assistant.",
                ])
            case .modelNotReady:
                return encodeJSON([
                    "installed": false,
                    "available": false,
                    "variant": variantLabel,
                    "detail": "Apple Intelligence on-device model is still downloading or preparing in the background.",
                ])
            @unknown default:
                return encodeJSON([
                    "installed": false,
                    "available": false,
                    "variant": variantLabel,
                    "detail": "Apple Intelligence is currently unavailable on this device.",
                ])
            }
        }
    }

    fileprivate func prewarmAvailableSession() async {
        let model = SystemLanguageModel.default
        guard case .available = model.availability else { return }
        let holder = await getOrCreateSession(route: "general", reset: false)
        holder?.session.prewarm()
    }

    fileprivate func runFoundationModelsTurn(reqID: Int64, reqJSON: String) async {
        guard let reqData = reqJSON.data(using: .utf8),
              let reqObj = (try? JSONSerialization.jsonObject(with: reqData)) as? [String: Any] else {
            Self.emitEvent(reqID: reqID, payload: [
                "type": "error",
                "error": "Invalid FoundationModels chat request payload.",
            ])
            return
        }

        let model = SystemLanguageModel.default
        guard case .available = model.availability else {
            Self.emitEvent(reqID: reqID, payload: [
                "type": "error",
                "error": "Apple Intelligence is not available or not enabled on this device.",
            ])
            return
        }

        let prompt = ((reqObj["prompt"] as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        let rawUserPrompt = ((reqObj["rawUserPrompt"] as? String) ?? prompt).trimmingCharacters(in: .whitespacesAndNewlines)
        let effort = ((reqObj["effort"] as? String) ?? "low").lowercased()
        let wantReset = (reqObj["resetConversation"] as? Bool) ?? false
        var route = "general"
        if let uiCtx = reqObj["uiContext"] as? [String: Any],
           let r = uiCtx["route"] as? String, !r.isEmpty {
            route = r.lowercased()
        }

        if prompt.isEmpty {
            Self.emitEvent(reqID: reqID, payload: [
                "type": "error",
                "error": "Prompt is required.",
            ])
            return
        }

        guard var holder = await getOrCreateSession(route: route, reset: wantReset) else {
            Self.emitEvent(reqID: reqID, payload: [
                "type": "error",
                "error": "Failed to initialize Apple FoundationModels session.",
            ])
            return
        }

        let convID = ensureActiveConversationID()

        holder.reqBox.set(reqID: reqID, convID: convID)
        defer { holder.reqBox.set(reqID: 0, convID: convID) }

        Self.emitEvent(reqID: reqID, payload: [
            "type": "start",
            "conversationId": convID,
        ])

        let genOpts = Self.generationOptions(forEffort: effort)

        do {
            let finalReply = try await streamFromSession(
                holder: holder,
                reqID: reqID,
                convID: convID,
                prompt: prompt,
                options: genOpts
            )
            appendTurnSummary(user: rawUserPrompt, assistant: finalReply)
            await rolloverSessionIfNearContextLimit(holder: holder, route: route)

            Self.emitEvent(reqID: reqID, payload: [
                "type": "done",
                "conversationId": convID,
                "text": finalReply,
            ])
        } catch is CancellationError {
            Self.emitEvent(reqID: reqID, payload: [
                "type": "error",
                "conversationId": convID,
                "error": "Cancelled.",
            ])
        } catch {
            // If the multi-turn transcript exceeded the on-device 8K context window, roll over cleanly once with recent summary.
            let errDesc = "\(error) \(error.localizedDescription)".lowercased()
            if errDesc.contains("context") || errDesc.contains("window") || errDesc.contains("token") {
                if let freshHolder = await getOrCreateSession(route: route, reset: true, preserveSummary: true) {
                    holder = freshHolder
                    holder.reqBox.set(reqID: reqID, convID: convID)
                    do {
                        let retryReply = try await streamFromSession(
                            holder: holder,
                            reqID: reqID,
                            convID: convID,
                            prompt: prompt,
                            options: genOpts
                        )
                        appendTurnSummary(user: rawUserPrompt, assistant: retryReply)
                        Self.emitEvent(reqID: reqID, payload: [
                            "type": "done",
                            "conversationId": convID,
                            "text": retryReply,
                        ])
                        return
                    } catch {
                        // Fall through to surface error below
                    }
                }
            }
            if Task.isCancelled {
                Self.emitEvent(reqID: reqID, payload: [
                    "type": "error",
                    "conversationId": convID,
                    "error": "Cancelled.",
                ])
                return
            }
            Self.emitEvent(reqID: reqID, payload: [
                "type": "error",
                "conversationId": convID,
                "error": error.localizedDescription,
            ])
        }
    }

    private func streamFromSession(
        holder: SlapRFSessionHolder,
        reqID: Int64,
        convID: String,
        prompt: String,
        options: GenerationOptions
    ) async throws -> String {
        var emittedSoFar = ""
        let stream = holder.session.streamResponse(to: prompt, options: options)
        for try await snap in stream {
            try Task.checkCancellation()
            let cur = snap.content
            if cur.count >= emittedSoFar.count && cur.hasPrefix(emittedSoFar) {
                let delta = String(cur.dropFirst(emittedSoFar.count))
                if !delta.isEmpty {
                    Self.emitEvent(reqID: reqID, payload: [
                        "type": "delta",
                        "conversationId": convID,
                        "text": delta,
                    ])
                }
                emittedSoFar = cur
            } else if !cur.isEmpty && cur != emittedSoFar {
                // Non-monotonic replacement snapshot fallback
                emittedSoFar = cur
            }
        }
        return emittedSoFar.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func appendTurnSummary(user: String, assistant: String) {
        let u = String(user.prefix(180))
        let a = String(assistant.prefix(220))
        guard !u.isEmpty || !a.isEmpty else { return }
        lock.lock()
        recentTurnHistory.append((user: u, assistant: a))
        if recentTurnHistory.count > 4 {
            recentTurnHistory.removeFirst(recentTurnHistory.count - 4)
        }
        lock.unlock()
    }

    private func rolloverSessionIfNearContextLimit(holder: SlapRFSessionHolder, route: String) async {
        if #available(iOS 27.0, *) {
            let maxCtx = SystemLanguageModel.default.contextSize
            let used = holder.session.usage.totalTokenCount
            if maxCtx > 0 && used > max(4096, maxCtx - 1800) {
                _ = await getOrCreateSession(route: route, reset: true, preserveSummary: true)
            }
        }
    }

    private static func generationOptions(forEffort effort: String) -> GenerationOptions {
        switch effort {
        case "high":
            return GenerationOptions(temperature: 0.25, maximumResponseTokens: 900)
        case "medium":
            return GenerationOptions(temperature: 0.2, maximumResponseTokens: 650)
        default:
            return GenerationOptions(temperature: 0.15, maximumResponseTokens: 450)
        }
    }

    private func lookupCachedSessionSync(
        routeBucket: String,
        reset: Bool,
        preserveSummary: Bool
    ) -> (existing: SlapRFSessionHolder?, summary: [(user: String, assistant: String)]) {
        lock.lock()
        defer { lock.unlock() }
        if !reset,
           activeRouteSignature == routeBucket,
           let existing = cachedSessionBox as? SlapRFSessionHolder {
            return (existing, [])
        }
        if reset && !preserveSummary {
            recentTurnHistory.removeAll()
            activeConversationID = ""
        }
        return (nil, recentTurnHistory)
    }

    private func storeCachedSessionSync(holder: SlapRFSessionHolder, routeBucket: String) {
        lock.lock()
        cachedSessionBox = holder
        activeRouteSignature = routeBucket
        lock.unlock()
    }

    private func getOrCreateSession(
        route: String,
        reset: Bool,
        preserveSummary: Bool = false
    ) async -> SlapRFSessionHolder? {
        let routeBucket = Self.routeBucket(for: route)
        let cached = lookupCachedSessionSync(routeBucket: routeBucket, reset: reset, preserveSummary: preserveSummary)
        if let existing = cached.existing {
            return existing
        }

        let reqBox = SlapRFActiveRequestBox()
        let rawTools = Self.fetchRawMCPTools()
        let selectedTools = await Self.buildBudgetedTools(rawTools: rawTools, routeBucket: routeBucket, reqBox: reqBox)
        let instructions = Self.buildInstructions(summary: cached.summary)
        let session = LanguageModelSession(
            model: SystemLanguageModel.default,
            tools: selectedTools,
            instructions: instructions
        )
        let holder = SlapRFSessionHolder(session: session, reqBox: reqBox)
        storeCachedSessionSync(holder: holder, routeBucket: routeBucket)
        return holder
    }

    private static func routeBucket(for route: String) -> String {
        if route.contains("network") || route.contains("hardware") || route.contains("debug") || route.contains("flasher") {
            return "hardware"
        }
        if route.contains("setup") || route.contains("settings") {
            return "settings"
        }
        if route.contains("gatecam") {
            return "gatecam"
        }
        if route.contains("race") {
            return "races"
        }
        if route.contains("practice") {
            return "practice"
        }
        return "general"
    }

    private static func priorityOrder(for routeBucket: String) -> [String] {
        var list: [String] = []
        switch routeBucket {
        case "races":
            list += [
                "system_get_overview", "ui_control", "race_list_sessions", "race_manage_session",
                "race_manage_roster", "race_manage_stages", "race_manage_rounds", "race_manage_heats",
                "race_control_lifecycle", "race_control_heat", "race_marshal_pilot", "race_get_standings",
                "pilots_list", "pilots_upsert", "pilot_analytics", "timers_manage",
                "track_manage_gates", "track_configure_rules", "sim_control", "sim_hardware_manage",
            ]
        case "practice":
            list += [
                "system_get_overview", "ui_control", "practice_list_sessions", "practice_manage_session",
                "practice_control_session", "practice_manage_pilots", "practice_manage_laps",
                "pilot_analytics", "pilots_list", "pilots_upsert", "timers_manage",
                "track_get", "track_manage_gates", "track_configure_rules", "sim_control", "sim_hardware_manage",
            ]
        case "hardware":
            list += [
                "system_get_overview", "ui_control", "timers_manage", "slaprf_hardware_manage",
                "external_hardware_manage", "timing_configure", "sim_control", "sim_hardware_manage",
                "track_get", "track_manage_gates", "telemetry_sample_rf", "logs_manage",
            ]
        case "settings":
            list += [
                "system_get_overview", "ui_control", "timing_configure", "sim_control",
                "sim_hardware_manage", "slaprf_hardware_manage", "external_hardware_manage",
                "multigp_sync", "storage_manage", "logs_manage", "pilots_list",
            ]
        case "gatecam":
            list += [
                "system_get_overview", "ui_control", "gatecam_manage", "practice_list_sessions",
                "race_list_sessions", "pilots_list", "pilot_analytics",
            ]
        default:
            break
        }
        for t in baseToolPriority where !list.contains(t) {
            list.append(t)
        }
        return list
    }

    private static func buildBudgetedTools(
        rawTools: [[String: Any]],
        routeBucket: String,
        reqBox: SlapRFActiveRequestBox
    ) async -> [any FoundationModels.Tool] {
        var byName: [String: [String: Any]] = [:]
        for item in rawTools {
            if let name = item["name"] as? String, !name.isEmpty {
                byName[name] = item
            }
        }

        let orderedNames = priorityOrder(for: routeBucket)
        var candidates: [SlapRFMCPDynamicTool] = []
        for name in orderedNames {
            guard let raw = byName[name],
                  let built = compileDynamicTool(raw: raw, reqBox: reqBox) else {
                continue
            }
            candidates.append(built)
        }

        if #available(iOS 26.4, *) {
            let model = SystemLanguageModel.default
            let maxContext = max(4096, model.contextSize)
            let toolTokenBudget = min(3500, Int(Double(maxContext) * 0.44))
            var accepted: [any FoundationModels.Tool] = []
            for tool in candidates {
                let probe = accepted + [tool]
                if let count = try? await model.tokenCount(for: probe) {
                    if count > toolTokenBudget && accepted.count >= 8 {
                        break
                    }
                }
                accepted.append(tool)
            }
            return accepted
        }

        // Conservative fallback for iOS 26.0–26.3 (4K–8K window): top 14 route-prioritized tools
        return Array(candidates.prefix(14))
    }

    private static let uiControlAllowedProps: Set<String> = [
        "action", "view", "tab", "section", "sessionId",
        "focusNode", "target", "ref", "option", "checked", "value", "theme",
    ]

    private static func compileDynamicTool(
        raw: [String: Any],
        reqBox: SlapRFActiveRequestBox
    ) -> SlapRFMCPDynamicTool? {
        guard let name = (raw["name"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines),
              !name.isEmpty else {
            return nil
        }
        let rawDesc = (raw["description"] as? String) ?? ""
        let conciseDesc = shortenDescription(rawDesc, maxLen: 140)
        var inputSchema = (raw["inputSchema"] as? [String: Any]) ?? [:]
        if name == "ui_control",
           let props = inputSchema["properties"] as? [String: [String: Any]] {
            inputSchema["properties"] = props.filter { uiControlAllowedProps.contains($0.key) }
        }
        let rootDyn = buildDynamicObjectSchema(
            schemaName: "\(name)_args",
            schemaDict: inputSchema,
            depth: 0
        )
        guard let compiledSchema = try? GenerationSchema(root: rootDyn, dependencies: []) else {
            return nil
        }
        return SlapRFMCPDynamicTool(
            reqIDBox: reqBox,
            name: name,
            description: conciseDesc,
            parameters: compiledSchema
        )
    }

    private static func buildDynamicObjectSchema(
        schemaName: String,
        schemaDict: [String: Any],
        depth: Int
    ) -> DynamicGenerationSchema {
        let propsDict = (schemaDict["properties"] as? [String: [String: Any]]) ?? [:]
        let reqList = (schemaDict["required"] as? [String]) ?? []
        let requiredSet = Set(reqList)

        let sortedKeys = propsDict.keys.sorted { a, b in
            let aReq = requiredSet.contains(a)
            let bReq = requiredSet.contains(b)
            if aReq != bReq { return aReq && !bReq }
            return a < b
        }

        var builtProps: [DynamicGenerationSchema.Property] = []
        for key in sortedKeys {
            guard let pSpec = propsDict[key] else { continue }
            let pDesc = shortenDescription((pSpec["description"] as? String) ?? "", maxLen: 85)
            let childSchema = buildDynamicValueSchema(
                nameHint: "\(schemaName)_\(key)",
                spec: pSpec,
                depth: depth + 1
            )
            builtProps.append(
                DynamicGenerationSchema.Property(
                    name: key,
                    description: pDesc.isEmpty ? nil : pDesc,
                    schema: childSchema,
                    isOptional: !requiredSet.contains(key)
                )
            )
        }

        return DynamicGenerationSchema(
            name: sanitizeSchemaIdentifier(schemaName),
            description: nil,
            properties: builtProps
        )
    }

    private static func buildDynamicValueSchema(
        nameHint: String,
        spec: [String: Any],
        depth: Int
    ) -> DynamicGenerationSchema {
        if let enumVals = spec["enum"] as? [String], !enumVals.isEmpty {
            return DynamicGenerationSchema(
                name: sanitizeSchemaIdentifier(nameHint),
                description: nil,
                anyOf: enumVals
            )
        }

        let rawType = ((spec["type"] as? String) ?? "string").lowercased()
        switch rawType {
        case "integer":
            return DynamicGenerationSchema(type: Int.self)
        case "number":
            return DynamicGenerationSchema(type: Double.self)
        case "boolean":
            return DynamicGenerationSchema(type: Bool.self)
        case "array":
            if depth < 3, let itemSpec = spec["items"] as? [String: Any] {
                let itemSchema = buildDynamicValueSchema(
                    nameHint: "\(nameHint)_item",
                    spec: itemSpec,
                    depth: depth + 1
                )
                return DynamicGenerationSchema(arrayOf: itemSchema)
            }
            return DynamicGenerationSchema(arrayOf: DynamicGenerationSchema(type: String.self))
        case "object":
            if depth < 2,
               let subProps = spec["properties"] as? [String: [String: Any]],
               !subProps.isEmpty {
                return buildDynamicObjectSchema(schemaName: nameHint, schemaDict: spec, depth: depth + 1)
            }
            // Arbitrary JSON dictionary (such as `body` / `patch`): accept JSON object string, decoded in Go.
            return DynamicGenerationSchema(type: String.self)
        default:
            return DynamicGenerationSchema(type: String.self)
        }
    }

    private static func sanitizeSchemaIdentifier(_ raw: String) -> String {
        let filtered = raw.unicodeScalars.map { sc -> Character in
            if CharacterSet.alphanumerics.contains(sc) || sc == "_" {
                return Character(sc)
            }
            return "_"
        }
        let s = String(filtered)
        return s.isEmpty ? "args" : s
    }

    private static func shortenDescription(_ raw: String, maxLen: Int) -> String {
        let collapsed = raw
            .replacingOccurrences(of: "\n", with: " ")
            .replacingOccurrences(of: "  ", with: " ")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        guard collapsed.count > maxLen else { return collapsed }
        if let dotRange = collapsed.range(of: ". "),
           collapsed.distance(from: collapsed.startIndex, to: dotRange.lowerBound) <= maxLen {
            return String(collapsed[...dotRange.lowerBound])
        }
        return String(collapsed.prefix(maxLen - 1)).trimmingCharacters(in: .whitespaces) + "…"
    }

    private static func buildInstructions(summary: [(user: String, assistant: String)]) -> String {
        var base = """
        You are the built-in AI Assistant inside SlapRF (FPV Drone Gate Timer & Race Control).
        Always execute every requested action by calling the matching SlapRF MCP tools before replying:
        - Add or update pilots: call pilots_upsert(callsign: "Name", channelCode: "R1") (or pilots_list to inspect pilots).
        - Practice sessions: call practice_manage_session(action: "create", name: "...") and practice_control_session(action: "start"|"stop").
        - Race brackets: ensure requested pilots exist & are checked in (pilots_list / pilots_upsert / race_manage_roster), then call race_manage_session(action: "create" or "configure", ...).
        - Lap stats & outlier deletion: call pilot_analytics, then delete via practice_manage_laps(action: "delete_lap", lapId: ...) or race_marshal_pilot(action: "delete_lap", ...).
        - Simulated timers: in Simulation Mode, connect Hub H1 via sim_hardware_manage(target: "hub_usb", action: "set", connected: true).
        - Navigate UI screens & sections: call ui_control(action: "navigate", view: "settings"|"pilots"|"practice"|"races"|"network"|"sim"|"debug", tab: "...", section: "ai-assistant"|"datasource"|"announcer"|...). For buttons/checkboxes, call ui_control(action: "inspect") then click/toggle.
        - If the user asks for two actions (e.g. add a pilot AND navigate to a screen), call BOTH tools before giving your 1-2 sentence confirmation.
        """
        if !summary.isEmpty {
            base += "\n\nRecent conversation context:\n"
            for turn in summary {
                base += "- User: \(turn.user)\n  Assistant: \(turn.assistant)\n"
            }
        }
        return base
    }
}
#endif

// MARK: - @convention(c) Callbacks Registered with cmd/slaprf-ios/cbridge.c

private let cAIStatusJson: slaprf_ios_ai_status_json_fn = {
    let json = SlapRFFoundationModelsShim.shared.statusJSON()
    return SlapRFFoundationModelsShim.makeCString(json)
}

private let cAIPrewarm: slaprf_ios_ai_prewarm_fn = {
    SlapRFFoundationModelsShim.shared.prewarm()
}

private let cAIReset: slaprf_ios_ai_reset_fn = {
    SlapRFFoundationModelsShim.shared.resetConversation()
}

private let cAICancel: slaprf_ios_ai_cancel_fn = { reqID in
    SlapRFFoundationModelsShim.shared.cancelRequest(reqID: reqID)
}

private let cAIStartChat: slaprf_ios_ai_start_chat_fn = { reqID, reqJsonPtr in
    let reqJSON = reqJsonPtr != nil ? String(cString: reqJsonPtr!) : "{}"
    SlapRFFoundationModelsShim.shared.startChat(reqID: reqID, reqJSON: reqJSON)
}
