import Foundation

private let statusPath = "/api/owned-status"
private let maximumResponseBytes = 32768
private let dnsServiceNoAuth = -65555
private let dnsServicePolicyDenied = -65570

private struct LANEndpoint: Equatable {
  let host: String
  let port: Int
  let resolvedAt = ProcessInfo.processInfo.systemUptime

  static func pairedBoard(_ deviceId: String) -> LANEndpoint? {
    guard deviceId.range(of: "\\Aesp32-[0-9a-fA-F]{12}\\z", options: .regularExpression) != nil else {
      return nil
    }
    // Firmware names the host using the final four digits of its paired hardware ID.
    return LANEndpoint(host: "hygrow-\(deviceId.suffix(4).lowercased()).local", port: 80)
  }

  func url(path: String) throws -> URL {
    var components = URLComponents()
    components.scheme = "http"
    components.host = host
    components.port = port
    components.path = path
    guard let url = components.url else {
      throw DeviceTransportError("invalid_device", "The board advertised an invalid local address.")
    }
    return url
  }
}

final class DeviceLocalNetwork {
  private typealias Resolution = Result<LANEndpoint, Error>
  private typealias VerifiedStatus = Result<(endpoint: LANEndpoint, status: String), Error>
  private typealias FailedEndpoint = (endpoint: LANEndpoint, error: Error)
  private var endpoints: [String: LANEndpoint] = [:]
  private var resolutions: [String: BonjourResolution] = [:]
  private var waiting: [String: [(Resolution) -> Void]] = [:]

  func readStatus(_ deviceId: String, epoch: Int, key: String,
    _ completion: @escaping (Result<String, Error>) -> Void) {
    verifyEndpoint(deviceId, epoch: epoch, key: key) { completion($0.map { $0.status }) }
  }

  func revealWifiPassword(_ deviceId: String, epoch: Int, key: String, adminPassword: String,
    _ completion: @escaping (Result<String, Error>) -> Void) {
    verifyEndpoint(deviceId, epoch: epoch, key: key) { result in
      switch result {
      case .success(let verified):
        self.exchange(verified.endpoint, deviceId: deviceId, epoch: epoch, key: key, adminPassword: adminPassword, completion)
      case .failure(let error): completion(.failure(error))
      }
    }
  }

  func setPairingMode(_ deviceId: String, epoch: Int, key: String, password: String, enabled: Bool,
    _ completion: @escaping (Result<String, Error>) -> Void) {
    verifyEndpoint(deviceId, epoch: epoch, key: key) { result in
      do {
        let verified = try result.get()
        let status = try deviceJSONObject(Data(verified.status.utf8))
        guard let challenge = status["pairingChallenge"] as? String,
          challenge.range(of: "\\A[0-9a-f]{32}\\z", options: .regularExpression) != nil else {
          throw DeviceTransportError("unsupported_board", "Update the board firmware to control pairing from the app.")
        }
        self.exchange(verified.endpoint, deviceId: deviceId, epoch: epoch, key: key, adminPassword: password,
          pairing: (enabled, challenge), completion)
      } catch { completion(.failure(error)) }
    }
  }

  func readDoctorUrl(_ deviceId: String, epoch: Int, key: String,
    _ completion: @escaping (Result<String, Error>) -> Void) {
    verifyEndpoint(deviceId, epoch: epoch, key: key) { result in
      completion(result.flatMap { verified in Result { try verified.endpoint.url(path: "/").absoluteString } })
    }
  }

  private func verifyEndpoint(_ deviceId: String, epoch: Int, key: String,
    _ completion: @escaping (VerifiedStatus) -> Void) {
    guard epoch >= 1, deviceId.range(of: "^[A-Za-z0-9_-]{1,128}$", options: .regularExpression) != nil else {
      return completion(.failure(DeviceTransportError("invalid_device", "This device does not have a valid local access record.")))
    }
    let cached = endpoints[deviceId].flatMap { endpoint in
      ProcessInfo.processInfo.systemUptime - endpoint.resolvedAt < 30 ? endpoint : nil
    }
    // A known local hostname only requires permission to reach the board. Browsing
    // Bonjour also needs the service type declared by the process hosting this app.
    guard let endpoint = cached ?? LANEndpoint.pairedBoard(deviceId) else {
      searchAndExchange(deviceId, epoch: epoch, key: key, completion)
      return
    }
    exchangeVerified(endpoint, deviceId: deviceId, epoch: epoch, key: key) { result in
      switch result {
      case .success:
        completion(result)
      case .failure(let error):
        if (error as? DeviceTransportError)?.code == DeviceTransportError.accessCooldown.code {
          return completion(.failure(error))
        }
        if self.endpoints[deviceId] == endpoint { self.endpoints[deviceId] = nil }
        self.searchAndExchange(deviceId, epoch: epoch, key: key, after: (endpoint, error), completion)
      }
    }
  }

  private func searchAndExchange(_ deviceId: String, epoch: Int, key: String, after failure: FailedEndpoint? = nil,
    _ completion: @escaping (VerifiedStatus) -> Void) {
    discover(deviceId) { result in
      switch result {
      case .success(let endpoint):
        if let failure, endpoint.port == failure.endpoint.port,
          endpoint.host.caseInsensitiveCompare(failure.endpoint.host) == .orderedSame {
          return completion(.failure(failure.error))
        }
        self.exchangeVerified(endpoint, deviceId: deviceId, epoch: epoch, key: key, completion)
      case .failure(let error): completion(.failure(error))
      }
    }
  }

  private func exchangeVerified(_ endpoint: LANEndpoint, deviceId: String, epoch: Int, key: String,
    _ completion: @escaping (VerifiedStatus) -> Void) {
    exchange(endpoint, deviceId: deviceId, epoch: epoch, key: key) { result in
      completion(result.map { status in
        if self.endpoints.count >= 50 && self.endpoints[deviceId] == nil { self.endpoints.removeAll() }
        let verified = LANEndpoint(host: endpoint.host, port: endpoint.port)
        self.endpoints[deviceId] = verified
        return (endpoint: verified, status: status)
      })
    }
  }

  private func discover(_ deviceId: String, _ completion: @escaping (Resolution) -> Void) {
    waiting[deviceId, default: []].append(completion)
    guard resolutions[deviceId] == nil else { return }
    let resolution = BonjourResolution(deviceId: deviceId) { result in
      self.resolutions[deviceId] = nil
      let listeners = self.waiting.removeValue(forKey: deviceId)
      listeners?.forEach { $0(result) }
    }
    resolutions[deviceId] = resolution
    resolution.start()
  }

  private func exchange(_ endpoint: LANEndpoint, deviceId: String, epoch: Int, key: String, adminPassword: String? = nil,
    pairing: (enabled: Bool, challenge: String)? = nil,
    _ completion: @escaping (Result<String, Error>) -> Void) {
    do {
      let url = try endpoint.url(path: statusPath)
      let nonce = try deviceNonce()
      let purpose = pairing != nil ? "lan-pairing-v1" : (adminPassword == nil ? "lan-v1" : "lan-wifi-v1")
      let proof = try deviceProof("\(purpose)\n\(deviceId)\n\(epoch)\n\(nonce)", key: key)
      var fields: [String: Any] = ["nonce": nonce, "ownershipEpoch": epoch, "proof": proof]
      if let adminPassword {
        var access = ["nonce": nonce, "action": "reveal_wifi", "adminPassword": adminPassword]
        if let pairing {
          access["action"] = pairing.enabled ? "start_pairing" : "stop_pairing"
          access["challenge"] = pairing.challenge
        }
        let clear = try deviceJSONData(access)
        fields[pairing == nil ? "wifiAccess" : "pairingAccess"] = try sealDevicePayload(clear, key: key)
      }
      var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 4)
      request.httpMethod = "POST"
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try deviceJSONData(fields)
      LimitedDeviceRequest { response in
        let result = Result<String, Error> {
          if case .failure(let error as DeviceTransportError) = response,
            pairing != nil && error.code == "lan_denied_request" {
            throw DeviceTransportError("pairing_denied", "Check the device access password and try again.")
          }
          let body = try response.get()
          let decoded = try deviceJSONObject(openDevicePayload(deviceJSONObject(body), key: key))
          guard decoded["requestNonce"] as? String == nonce,
            decoded["ownershipEpoch"] as? Int == epoch,
            let status = decoded["status"] as? [String: Any], status["deviceId"] as? String == deviceId,
            let value = String(data: try deviceJSONData(status), encoding: .utf8) else {
            throw DeviceTransportError("invalid_device", "The board could not be verified on this network.")
          }
          return value
        }
        DispatchQueue.main.async { completion(result) }
      }.start(request)
    } catch { completion(.failure(error)) }
  }
}

private final class BonjourResolution: NSObject, NetServiceBrowserDelegate, NetServiceDelegate {
  private let deviceId: String
  private let browser = NetServiceBrowser()
  private var services: [ObjectIdentifier: NetService] = [:]
  private var completion: ((Result<LANEndpoint, Error>) -> Void)?

  init(deviceId: String, completion: @escaping (Result<LANEndpoint, Error>) -> Void) {
    self.deviceId = deviceId
    self.completion = completion
  }

  func start() {
    browser.delegate = self
    browser.searchForServices(ofType: "_hygrow._tcp.", inDomain: "local.")
    DispatchQueue.main.asyncAfter(deadline: .now() + 5.2) { [weak self] in
      self?.finish(.failure(DeviceTransportError("device_not_found", "HyGrow could not find this board on the current Wi-Fi network.")))
    }
  }

  func netServiceBrowser(_ browser: NetServiceBrowser, didNotSearch errorDict: [String: NSNumber]) {
    let code = errorDict[NetService.errorCode]?.intValue ?? 0
    let error: DeviceTransportError
    switch code {
    case dnsServicePolicyDenied:
      error = DeviceTransportError("lan_denied", "Allow Local Network in iPhone Settings to find HyGrow devices.")
    case dnsServiceNoAuth, NetService.ErrorCode.missingRequiredConfigurationError.rawValue:
      error = DeviceTransportError("lan_bonjour_unavailable", "Bonjour discovery is unavailable in this app container.")
    default:
      error = DeviceTransportError("lan_discovery_failed", "HyGrow could not start local device discovery.")
    }
    finish(.failure(error))
  }

  func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
    guard services.count < 50 else { return }
    services[ObjectIdentifier(service)] = service
    service.delegate = self
    service.resolve(withTimeout: 4)
  }

  func netServiceBrowser(_ browser: NetServiceBrowser, didRemove service: NetService, moreComing: Bool) {
    release(service)
  }

  func netService(_ sender: NetService, didNotResolve errorDict: [String: NSNumber]) {
    release(sender)
  }

  func netServiceDidResolveAddress(_ sender: NetService) {
    let advertised = sender.txtRecordData().map(NetService.dictionary(fromTXTRecord:)) ?? [:]
    let found = advertised["deviceId"].flatMap { String(data: $0, encoding: .utf8) }
    let path = advertised["path"].flatMap { String(data: $0, encoding: .utf8) }
    guard found == deviceId, path == statusPath, (1...65535).contains(sender.port),
      let rawHost = sender.hostName else { return release(sender) }
    let host = rawHost.hasSuffix(".") ? String(rawHost.dropLast()) : rawHost
    guard host.lowercased().hasSuffix(".local"),
      host.utf8.count <= 253,
      host.range(of: "^[A-Za-z0-9.-]+$", options: .regularExpression) != nil else {
      return release(sender)
    }
    finish(.success(LANEndpoint(host: host, port: sender.port)))
  }

  private func release(_ service: NetService) {
    service.stop()
    service.delegate = nil
    services.removeValue(forKey: ObjectIdentifier(service))
  }

  private func finish(_ result: Result<LANEndpoint, Error>) {
    guard let callback = completion else { return }
    completion = nil
    browser.stop()
    browser.delegate = nil
    for service in Array(services.values) { release(service) }
    callback(result)
  }
}

private final class LimitedDeviceRequest: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  private let completion: (Result<Data, Error>) -> Void
  private var session: URLSession?
  private var received = Data()
  private var refused = false
  private var statusCode: Int?

  init(completion: @escaping (Result<Data, Error>) -> Void) {
    self.completion = completion
  }

  func start(_ request: URLRequest) {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpShouldSetCookies = false
    configuration.timeoutIntervalForResource = 5
    configuration.connectionProxyDictionary = [:]
    let session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    self.session = session
    session.dataTask(with: request).resume()
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
    statusCode = (response as? HTTPURLResponse)?.statusCode
    guard statusCode == 200,
      response.expectedContentLength <= Int64(maximumResponseBytes) else {
      refused = true
      return completionHandler(.cancel)
    }
    completionHandler(.allow)
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard received.count + data.count <= maximumResponseBytes else {
      refused = true
      dataTask.cancel()
      return
    }
    received.append(data)
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    session.finishTasksAndInvalidate()
    self.session = nil
    if statusCode == 429 {
      completion(.failure(DeviceTransportError.accessCooldown))
    } else if refused {
      completion(.failure(DeviceTransportError(statusCode == 403 ? "lan_denied_request" : "lan_request_failed",
        "The board did not accept the local connection.")))
    } else if let error {
      completion(.failure(error))
    } else {
      completion(.success(received))
    }
  }
}
