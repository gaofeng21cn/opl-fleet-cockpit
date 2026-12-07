import Foundation

enum OPLFleetCockpitClientError: LocalizedError, Equatable {
    case invalidServerURL
    case invalidResponse
    case unsupportedSchema(Int)
    case sseUnsupported(Int)
    case sseWatchdogTimeout
    case server(Int)

    var errorDescription: String? {
        switch self {
        case .invalidServerURL:
            String(localized: "Enter a valid Gateway address.")
        case .invalidResponse:
            String(localized: "The server returned an invalid response.")
        case .unsupportedSchema(let version):
            String(
                localized: "This app does not support status schema \(version).",
                comment: "Error shown when the server status API is newer than the app."
            )
        case .sseUnsupported(let status):
            String(localized: "Event stream unavailable (HTTP \(status)).")
        case .sseWatchdogTimeout:
            String(localized: "Event stream timed out.")
        case .server(let status):
            String(
                localized: "The Gateway returned HTTP \(status).",
                comment: "HTTP error returned by the user's self-hosted server."
            )
        }
    }
}

struct SSEFrame: Equatable, Sendable {
    let event: String
    let data: String
}

struct SSEParser: Sendable {
    private var currentEvent: String = "message"
    private var dataLines: [String] = []
    private var partialBuffer = Data()

    mutating func feed(_ chunk: Data) -> [SSEFrame] {
        guard !chunk.isEmpty else { return [] }
        partialBuffer.append(chunk)
        var frames: [SSEFrame] = []
        while let newlineIndex = partialBuffer.firstIndex(of: 0x0A) {
            var lineData = partialBuffer[..<newlineIndex]
            if lineData.last == 0x0D {
                lineData = lineData.dropLast()
            }
            let line = String(decoding: lineData, as: UTF8.self)
            partialBuffer.removeSubrange(...newlineIndex)
            if let frame = feedLine(line) {
                frames.append(frame)
            }
        }
        return frames
    }

    mutating func feedLine(_ rawLine: String) -> SSEFrame? {
        let line = rawLine.hasSuffix("\r") ? String(rawLine.dropLast()) : rawLine
        if line.isEmpty {
            return flushFrame()
        }
        if line.hasPrefix(":") {
            return nil
        }
        let field: String
        let value: String
        if let colonIndex = line.firstIndex(of: ":") {
            field = String(line[..<colonIndex])
            let afterColon = line.index(after: colonIndex)
            if afterColon < line.endIndex, line[afterColon] == " " {
                value = String(line[line.index(after: afterColon)...])
            } else {
                value = String(line[afterColon...])
            }
        } else {
            field = line
            value = ""
        }

        switch field {
        case "event":
            currentEvent = value.isEmpty ? "message" : value
        case "data":
            dataLines.append(value)
        default:
            break
        }
        return nil
    }

    mutating func flush() -> SSEFrame? {
        if !partialBuffer.isEmpty {
            let line = String(decoding: partialBuffer, as: UTF8.self)
            partialBuffer.removeAll(keepingCapacity: false)
            if let frame = feedLine(line) {
                return frame
            }
        }
        return flushFrame()
    }

    private mutating func flushFrame() -> SSEFrame? {
        defer {
            currentEvent = "message"
            dataLines.removeAll(keepingCapacity: true)
        }
        guard !dataLines.isEmpty else { return nil }
        return SSEFrame(event: currentEvent, data: dataLines.joined(separator: "\n"))
    }
}

enum ServerEvent: Sendable {
    case connected
    case status(AmbientStatus)
    case matrix(MatrixLiveSnapshot)
    case ping
}

struct OPLFleetCockpitClient: Sendable {
    private static let streamSession: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 45
        configuration.timeoutIntervalForResource = 0
        configuration.requestCachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        return URLSession(configuration: configuration)
    }()

    func fetchStatus(from serverURL: URL) async throws -> AmbientStatus {
        guard let endpoint = URL(string: "/api/v1/status", relativeTo: serverURL)?.absoluteURL else {
            throw OPLFleetCockpitClientError.invalidServerURL
        }
        var request = URLRequest(url: endpoint)
        request.timeoutInterval = 8
        request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw OPLFleetCockpitClientError.invalidResponse
        }
        guard (200..<300).contains(http.statusCode) else {
            throw OPLFleetCockpitClientError.server(http.statusCode)
        }
        let snapshot = try JSONDecoder().decode(AmbientStatus.self, from: data)
        guard snapshot.schemaVersion == 1 else {
            throw OPLFleetCockpitClientError.unsupportedSchema(snapshot.schemaVersion)
        }
        return snapshot
    }

    func fetchMatrixLive(from serverURL: URL) async -> MatrixLiveSnapshot? {
        guard let endpoint = URL(string: "/api/v1/matrix/live", relativeTo: serverURL)?.absoluteURL else {
            return nil
        }
        var request = URLRequest(url: endpoint)
        request.timeoutInterval = 4
        request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              let http = response as? HTTPURLResponse,
              (200..<300).contains(http.statusCode),
              let snapshot = try? JSONDecoder().decode(MatrixLiveSnapshot.self, from: data) else {
            return nil
        }
        return snapshot
    }

    func streamEvents(from serverURL: URL) -> AsyncThrowingStream<ServerEvent, Error> {
        AsyncThrowingStream { continuation in
            let task = Task {
                do {
                    guard let endpoint = URL(string: "/api/v1/events", relativeTo: serverURL)?.absoluteURL else {
                        throw OPLFleetCockpitClientError.invalidServerURL
                    }
                    var request = URLRequest(url: endpoint)
                    request.timeoutInterval = 45
                    request.cachePolicy = .reloadIgnoringLocalAndRemoteCacheData
                    request.setValue("text/event-stream", forHTTPHeaderField: "Accept")

                    let (bytes, response) = try await Self.streamSession.bytes(for: request)
                    guard let http = response as? HTTPURLResponse else {
                        throw OPLFleetCockpitClientError.invalidResponse
                    }
                    if http.statusCode == 404 || http.statusCode == 405 || http.statusCode == 501 {
                        throw OPLFleetCockpitClientError.sseUnsupported(http.statusCode)
                    }
                    guard (200..<300).contains(http.statusCode) else {
                        throw OPLFleetCockpitClientError.server(http.statusCode)
                    }

                    continuation.yield(.connected)

                    var parser = SSEParser()
                    var buffer = Data()
                    buffer.reserveCapacity(1024)
                    let decoder = JSONDecoder()

                    for try await byte in bytes {
                        try Task.checkCancellation()
                        if byte == 0x0A {
                            if buffer.last == 0x0D {
                                buffer.removeLast()
                            }
                            let line = String(decoding: buffer, as: UTF8.self)
                            buffer.removeAll(keepingCapacity: true)
                            if let frame = parser.feedLine(line),
                               let event = Self.decodeEvent(frame, decoder: decoder) {
                                continuation.yield(event)
                            }
                        } else {
                            buffer.append(byte)
                        }
                    }

                    if !buffer.isEmpty {
                        let line = String(decoding: buffer, as: UTF8.self)
                        if let frame = parser.feedLine(line),
                           let event = Self.decodeEvent(frame, decoder: decoder) {
                            continuation.yield(event)
                        }
                    }
                    if let tail = parser.flush(),
                       let event = Self.decodeEvent(tail, decoder: decoder) {
                        continuation.yield(event)
                    }
                    continuation.finish()
                } catch is CancellationError {
                    continuation.finish()
                } catch {
                    continuation.finish(throwing: error)
                }
            }
            continuation.onTermination = { _ in
                task.cancel()
            }
        }
    }

    static func decodeEvent(_ frame: SSEFrame, decoder: JSONDecoder = JSONDecoder()) -> ServerEvent? {
        switch frame.event {
        case "status", "message":
            guard let data = frame.data.data(using: .utf8),
                  let snapshot = try? decoder.decode(AmbientStatus.self, from: data),
                  snapshot.schemaVersion == 1 else {
                return nil
            }
            return .status(snapshot)
        case "matrix":
            guard let data = frame.data.data(using: .utf8),
                  let snapshot = try? decoder.decode(MatrixLiveSnapshot.self, from: data) else {
                return nil
            }
            return .matrix(snapshot)
        case "ping":
            return .ping
        default:
            return nil
        }
    }

    static func normalizedServerURL(_ value: String) -> URL? {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        let withScheme = trimmed.contains("://") ? trimmed : "http://\(trimmed)"
        guard var components = URLComponents(string: withScheme),
              let host = components.host,
              !host.isEmpty else {
            return nil
        }
        components.path = ""
        components.query = nil
        components.fragment = nil
        return components.url
    }
}
