import Foundation

private let statusPath = "/api/owned-status"
private let maximumResponseBytes = 32768

private struct LANEndpoint: Equatable {
  let host: String
  let port: Int
  let resolvedAt = ProcessInfo.processInfo.systemUptime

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
  private var endpoints: [String: LANEndpoint] = [:]
  private var resolutions: [String: BonjourResolution] = [:]
  private var waiting: [String: [(Resolution) -> Void]] = [:]

  func readStatus(_ deviceId: String, epoch: Int, key: String,
    _ completion: @escaping (Result<String, Error>) -> Void) {
    verifyEndpoint(deviceId, epoch: epoch, key: key) { completion($0.map { $0.status }) }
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
    if let cached = endpoints[deviceId], ProcessInfo.processInfo.systemUptime - cached.resolvedAt < 30 {
      exchange(cached, deviceId: deviceId, epoch: epoch, key: key) { result in
        switch result {
        case .success: completion(result.map { (endpoint: cached, status: $0) })
        case .failure:
          if self.endpoints[deviceId] == cached { self.endpoints[deviceId] = nil }
          self.searchAndExchange(deviceId, epoch: epoch, key: key, completion)
        }
      }
    } else {
      searchAndExchange(deviceId, epoch: epoch, key: key, completion)
    }
  }

  private func searchAndExchange(_ deviceId: String, epoch: Int, key: String,
    _ completion: @escaping (VerifiedStatus) -> Void) {
    discover(deviceId) { result in
      switch result {
      case .success(let endpoint):
        self.exchange(endpoint, deviceId: deviceId, epoch: epoch, key: key) { received in
          if case .success = received {
            if self.endpoints.count >= 50 { self.endpoints.removeAll() }
            self.endpoints[deviceId] = endpoint
          }
          completion(received.map { (endpoint: endpoint, status: $0) })
        }
      case .failure(let error): completion(.failure(error))
      }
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

  private func exchange(_ endpoint: LANEndpoint, deviceId: String, epoch: Int, key: String,
    _ completion: @escaping (Result<String, Error>) -> Void) {
    do {
      let url = try endpoint.url(path: statusPath)
      let nonce = try deviceNonce()
      let proof = try deviceProof("lan-v1\n\(deviceId)\n\(epoch)\n\(nonce)", key: key)
      var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 4)
      request.httpMethod = "POST"
      request.setValue("application/json", forHTTPHeaderField: "Content-Type")
      request.httpBody = try deviceJSONData(["nonce": nonce, "ownershipEpoch": epoch, "proof": proof])
      LimitedDeviceRequest { response in
        let result = Result<String, Error> {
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
    finish(.failure(DeviceTransportError("lan_denied", "Allow Local Network in iPhone Settings to find HyGrow devices.")))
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
    guard let status = (response as? HTTPURLResponse)?.statusCode, status == 200,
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
    if refused {
      completion(.failure(DeviceTransportError("lan_request_failed", "The board did not accept the local connection.")))
    } else if let error {
      completion(.failure(error))
    } else {
      completion(.success(received))
    }
  }
}
