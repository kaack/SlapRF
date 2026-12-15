// SimulatorSpeechHelper.swift
// Loopback-only (127.0.0.1:18099) macOS SpeechAnalyzer / SpeechTranscriber bridge for iOS Simulator.
//
// Why this exists:
// On physical iPads and iPhones, iOS mounts the Siri ASR Cryptex natively so SFSpeechRecognizer runs
// 100% in-process on-device. Inside Xcode's iOS 26/27 Simulator, CoreSimulator does not mount the
// MobileAsset Siri ASR Cryptex DMG (leaving AssetData/mini.json unmounted and throwing kLSRErrorDomain
// Code=300 / SFSpeechErrorDomain Code=4). Streaming Simulator AVAudioEngine 16 kHz Int16 PCM frames over
// 127.0.0.1:18099 to the host macOS SpeechTranscriber provides real-time progressive transcription in
// the Simulator using the Mac's mounted SpeechTranscriber model with zero extra permission prompts.

import AVFoundation
import CoreMedia
import Foundation
import Network
import Speech

private enum FrameType: UInt8 {
    case start = 1      // Client -> Server: UTF-8 locale identifier (e.g. "en-US")
    case audioPCM = 2   // Client -> Server: Raw 16 kHz mono Int16 little-endian PCM bytes
    case endAudio = 3   // Client -> Server: End of audio stream (finalize transcript)
    case result = 10    // Server -> Client: UTF-8 JSON {"transcript":"...","isFinal":Bool}
    case error = 11     // Server -> Client: UTF-8 error description
}

@available(macOS 26.0, *)
private final class SpeechSessionHandler: @unchecked Sendable {
    private let conn: NWConnection
    private let onClosed: (() -> Void)?
    private let queue = DispatchQueue(label: "app.slaprf.simspeech.conn")
    private var buffer = Data()
    private var pcmContinuation: AsyncStream<AVAudioPCMBuffer>.Continuation?
    private var sessionTask: Task<Void, Never>?
    private var closed = false

    private let pcmFormat = AVAudioFormat(
        commonFormat: .pcmFormatInt16,
        sampleRate: 16_000,
        channels: 1,
        interleaved: true
    )!

    init(conn: NWConnection, onClosed: (() -> Void)? = nil) {
        self.conn = conn
        self.onClosed = onClosed
    }

    func start() {
        conn.stateUpdateHandler = { [weak self] state in
            switch state {
            case .failed, .cancelled:
                self?.cleanup()
            default:
                break
            }
        }
        conn.start(queue: queue)
        receiveLoop()
    }

    private func receiveLoop() {
        conn.receive(minimumIncompleteLength: 1, maximumLength: 65_536) { [weak self] data, _, isComplete, err in
            guard let self = self else { return }
            if let data = data, !data.isEmpty {
                self.buffer.append(data)
                self.drainFrames()
            }
            if isComplete || err != nil {
                self.pcmContinuation?.finish()
                return
            }
            if !self.closed {
                self.receiveLoop()
            }
        }
    }

    private func drainFrames() {
        while buffer.count >= 5 {
            let startIdx = buffer.startIndex
            let rawType = buffer[startIdx]
            let b0 = UInt32(buffer[startIdx + 1])
            let b1 = UInt32(buffer[startIdx + 2])
            let b2 = UInt32(buffer[startIdx + 3])
            let b3 = UInt32(buffer[startIdx + 4])
            let payloadLen = Int((b0 << 24) | (b1 << 16) | (b2 << 8) | b3)
            if payloadLen < 0 || payloadLen > 1_048_576 {
                cleanup()
                return
            }
            guard buffer.count >= 5 + payloadLen else {
                return
            }
            let payloadStart = startIdx + 5
            let payloadEnd = payloadStart + payloadLen
            let payload = Data(buffer[payloadStart..<payloadEnd])
            buffer.removeSubrange(startIdx..<payloadEnd)
            handleFrame(rawType: rawType, payload: payload)
        }
    }

    private func handleFrame(rawType: UInt8, payload: Data) {
        guard let fType = FrameType(rawValue: rawType) else { return }
        switch fType {
        case .start:
            let lang = String(data: payload, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? "en-US"
            beginTranscriber(lang: lang.isEmpty ? "en-US" : lang)

        case .audioPCM:
            let sampleCount = payload.count / 2
            guard sampleCount > 0,
                  let pcmBuf = AVAudioPCMBuffer(pcmFormat: pcmFormat, frameCapacity: AVAudioFrameCount(sampleCount)),
                  let dst = pcmBuf.int16ChannelData?[0] else {
                return
            }
            pcmBuf.frameLength = AVAudioFrameCount(sampleCount)
            payload.withUnsafeBytes { rawBuf in
                if let base = rawBuf.baseAddress {
                    memcpy(dst, base, sampleCount * 2)
                }
            }
            pcmContinuation?.yield(pcmBuf)

        case .endAudio:
            pcmContinuation?.finish()

        default:
            break
        }
    }

    private func beginTranscriber(lang: String) {
        sessionTask?.cancel()
        let (pcmStream, cont) = AsyncStream<AVAudioPCMBuffer>.makeStream()
        self.pcmContinuation = cont
        let sourceFormat = self.pcmFormat

        sessionTask = Task { [weak self] in
            guard let self = self else { return }
            let requested = Locale(identifier: lang)
            var resolvedLocale = await SpeechTranscriber.supportedLocale(equivalentTo: requested)
            if resolvedLocale == nil {
                resolvedLocale = await SpeechTranscriber.supportedLocale(equivalentTo: Locale(identifier: "en-US"))
            }
            let locale = resolvedLocale ?? Locale(identifier: "en_US")

            let transcriber = SpeechTranscriber(locale: locale, preset: .progressiveTranscription)
            let targetFormat = await SpeechAnalyzer.bestAvailableAudioFormat(compatibleWith: [transcriber]) ?? sourceFormat
            let analyzer = SpeechAnalyzer(modules: [transcriber])

            do {
                try await analyzer.prepareToAnalyze(in: targetFormat)
            } catch {
                self.sendFrame(.error, string: "prepareToAnalyze failed: \(error.localizedDescription)")
                self.cleanup()
                return
            }

            actor TranscriptAccumulator {
                struct Segment {
                    let start: CMTime
                    let text: String
                }
                private var segments: [Segment] = []

                func update(range: CMTimeRange, rawText: String) -> String {
                    segments.removeAll { CMTimeCompare($0.start, range.start) >= 0 }
                    let clean = rawText.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !clean.isEmpty {
                        segments.append(Segment(start: range.start, text: clean))
                    }
                    return segments.map(\.text).joined(separator: " ")
                }

                func current() -> String {
                    return segments.map(\.text).joined(separator: " ")
                }
            }

            let acc = TranscriptAccumulator()
            let readerTask = Task { [weak self] in
                do {
                    for try await res in transcriber.results {
                        let full = await acc.update(range: res.range, rawText: String(res.text.characters))
                        self?.sendResult(transcript: full, isFinal: false)
                    }
                } catch {
                    // Stream cancelled or ended
                }
            }

            let (analyzerStream, analyzerCont) = AsyncStream<AnalyzerInput>.makeStream()
            let converter: AVAudioConverter? = (targetFormat == sourceFormat)
                ? nil
                : AVAudioConverter(from: sourceFormat, to: targetFormat)
            Task {
                for await inBuf in pcmStream {
                    if let converter = converter {
                        let outCap = AVAudioFrameCount(
                            Double(inBuf.frameLength) * targetFormat.sampleRate / sourceFormat.sampleRate
                        ) + 64
                        if let outBuf = AVAudioPCMBuffer(pcmFormat: targetFormat, frameCapacity: outCap) {
                            var convErr: NSError?
                            var fed = false
                            converter.convert(to: outBuf, error: &convErr) { _, outStatus in
                                if fed {
                                    outStatus.pointee = .noDataNow
                                    return nil
                                }
                                fed = true
                                outStatus.pointee = .haveData
                                return inBuf
                            }
                            if outBuf.frameLength > 0 {
                                analyzerCont.yield(AnalyzerInput(buffer: outBuf))
                            }
                        }
                    } else {
                        analyzerCont.yield(AnalyzerInput(buffer: inBuf))
                    }
                }
                analyzerCont.finish()
            }

            do {
                try await analyzer.start(inputSequence: analyzerStream)
                try await analyzer.finalizeAndFinishThroughEndOfInput()
            } catch {
                // Ignore normal cancellation
            }

            _ = await readerTask.value
            let finalTranscript = await acc.current()
            self.sendResult(transcript: finalTranscript, isFinal: true)
            self.queue.asyncAfter(deadline: .now() + 0.15) { [weak self] in
                self?.cleanup()
            }
        }
    }

    private func sendResult(transcript: String, isFinal: Bool) {
        let obj: [String: Any] = [
            "transcript": transcript,
            "isFinal": isFinal,
        ]
        guard let data = try? JSONSerialization.data(withJSONObject: obj) else { return }
        sendFrame(.result, data: data)
    }

    private func sendFrame(_ fType: FrameType, string: String) {
        sendFrame(fType, data: Data(string.utf8))
    }

    private func sendFrame(_ fType: FrameType, data: Data) {
        queue.async { [weak self] in
            guard let self = self, !self.closed else { return }
            var packet = Data(capacity: 5 + data.count)
            packet.append(fType.rawValue)
            let len = UInt32(data.count)
            packet.append(UInt8((len >> 24) & 0xFF))
            packet.append(UInt8((len >> 16) & 0xFF))
            packet.append(UInt8((len >> 8) & 0xFF))
            packet.append(UInt8(len & 0xFF))
            packet.append(data)
            self.conn.send(content: packet, completion: .contentProcessed { _ in })
        }
    }

    private func cleanup() {
        queue.async { [weak self] in
            guard let self = self, !self.closed else { return }
            self.closed = true
            self.pcmContinuation?.finish()
            self.pcmContinuation = nil
            self.sessionTask?.cancel()
            self.sessionTask = nil
            self.conn.cancel()
            self.onClosed?()
        }
    }
}

@main
struct SimulatorSpeechHelperMain {
    static func main() {
        guard #available(macOS 26.0, *) else {
            fputs("[slaprf-sim-speech-helper] macOS 26.0+ required for SpeechTranscriber\n", stderr)
            exit(0)
        }

        var portValue: UInt16 = 18099
        let args = CommandLine.arguments
        if let idx = args.firstIndex(of: "-port"), idx + 1 < args.count, let p = UInt16(args[idx + 1]) {
            portValue = p
        }

        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: NWEndpoint.Port(rawValue: portValue)!)

        do {
            let listener = try NWListener(using: params)
            var activeSessions: [UUID: SpeechSessionHandler] = [:]
            let sessionsLock = NSLock()

            listener.newConnectionHandler = { conn in
                let id = UUID()
                let handler = SpeechSessionHandler(conn: conn) {
                    sessionsLock.lock()
                    activeSessions.removeValue(forKey: id)
                    sessionsLock.unlock()
                }
                sessionsLock.lock()
                activeSessions[id] = handler
                sessionsLock.unlock()
                handler.start()
            }
            listener.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    print("[slaprf-sim-speech-helper] listening on 127.0.0.1:\(portValue)")
                    fflush(stdout)
                case .failed(let err):
                    fputs("[slaprf-sim-speech-helper] listener failed: \(err)\n", stderr)
                    exit(1)
                default:
                    break
                }
            }
            listener.start(queue: .main)
            dispatchMain()
        } catch {
            fputs("[slaprf-sim-speech-helper] failed to start listener: \(error)\n", stderr)
            exit(1)
        }
    }
}
