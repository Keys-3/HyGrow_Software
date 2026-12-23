import CoreBluetooth
import ExpoModulesCore
import Foundation

struct DeviceTransportError: Error {
  static let accessCooldown = DeviceTransportError("access_cooldown",
    "Too many attempts. Wait 30 seconds before trying the device access password again.")
  let code: String
  let message: String
  init(_ code: String, _ message: String) {
    self.code = code
    self.message = message
  }
}

func rejectDeviceTransport(_ promise: Promise, _ error: Error) {
  let problem = error as? DeviceTransportError
  promise.reject(problem?.code ?? "transport_failed",
    problem?.message ?? "Could not communicate with the HyGrow device. Try again.")
}

public final class HyGrowDeviceModule: Module {
  private lazy var bluetooth = BoardBluetooth()
  private let localNetwork = DeviceLocalNetwork()

  public func definition() -> ModuleDefinition {
    Name("HyGrowDevice")
    Events("onPairingDeviceFound")

    AsyncFunction("scan") { (promise: Promise) in
      self.startScan(promise)
    }

    AsyncFunction("scanWithUpdates") { (scanId: Int, promise: Promise) in
      self.startScan(promise, scanId: scanId)
    }

    AsyncFunction("read") { (id: String, kind: String, promise: Promise) in
      DispatchQueue.main.async {
        guard let characteristic = BoardBluetooth.characteristic(for: kind) else {
          return rejectDeviceTransport(promise, DeviceTransportError("invalid_request", "Unknown Bluetooth setup request."))
        }
        self.bluetooth.read(id, characteristic) { result in
          switch result {
          case .success(let data):
            guard let text = String(data: data, encoding: .utf8) else {
              return rejectDeviceTransport(promise, DeviceTransportError("invalid_response", "The board returned invalid setup information."))
            }
            promise.resolve(text)
          case .failure(let error): rejectDeviceTransport(promise, error)
          }
        }
      }
    }

    AsyncFunction("identify") { (id: String, promise: Promise) in
      DispatchQueue.main.async {
        self.bluetooth.send(id, Data("{\"action\":\"identify\"}\n".utf8)) { result in
          switch result {
          case .success: promise.resolve(nil)
          case .failure(let error): rejectDeviceTransport(promise, error)
          }
        }
      }
    }

    AsyncFunction("configure") { (id: String, key: String, envelope: String, credentials: String, promise: Promise) in
      do {
        var instructions = try deviceJSONObject(Data(envelope.utf8))
        instructions["wifi"] = try sealDevicePayload(Data(credentials.utf8), key: key)
        var data = try deviceJSONData(instructions)
        data.append(10)
        DispatchQueue.main.async {
          self.bluetooth.configure(id, data) { result in
            switch result {
            case .success: promise.resolve(nil)
            case .failure(let error): rejectDeviceTransport(promise, error)
            }
          }
        }
      } catch { rejectDeviceTransport(promise, error) }
    }

    AsyncFunction("writePairingFrame") { (id: String, key: String, envelope: String, fields: String, promise: Promise) in
      do {
        var message = try deviceJSONObject(Data(envelope.utf8))
        message["wifi"] = try sealDevicePayload(Data(fields.utf8), key: key)
        var data = try deviceJSONData(message)
        data.append(10)
        guard data.count <= 2500 else {
          throw DeviceTransportError("invalid_payload", "The Bluetooth setup message is too large.")
        }
        DispatchQueue.main.async {
          self.bluetooth.sessionIO(id, write: data) { result in
            switch result {
            case .success: promise.resolve(nil)
            case .failure(let error): rejectDeviceTransport(promise, error)
            }
          }
        }
      } catch { rejectDeviceTransport(promise, error) }
    }

    AsyncFunction("readPairingFrame") { (id: String, key: String, promise: Promise) in
      DispatchQueue.main.async {
        self.bluetooth.sessionIO(id, write: nil) { result in
          do {
            let packet = try deviceJSONObject(result.get())
            if packet["iv"] != nil {
              let clear = try openDevicePayload(packet, key: key)
              promise.resolve(String(decoding: clear, as: UTF8.self))
            } else if packet["state"] as? String == "error" {
              let error = try deviceJSONData(["state": "error", "code": packet["code"] as? String ?? ""])
              promise.resolve(String(decoding: error, as: UTF8.self))
            } else { promise.resolve("null") }
          } catch { rejectDeviceTransport(promise, error) }
        }
      }
    }

    Function("cancel") { DispatchQueue.main.async { self.bluetooth.cancel() } }
    OnDestroy { DispatchQueue.main.async { self.bluetooth.cancel() } }
    AsyncFunction("connectedSsid") { () -> String? in nil }

    AsyncFunction("ownedStatus") { (deviceId: String, epoch: Int, key: String, promise: Promise) in
      DispatchQueue.main.async {
        self.localNetwork.readStatus(deviceId, epoch: epoch, key: key) { result in
          switch result {
          case .success(let status): promise.resolve(status)
          case .failure(let error): rejectDeviceTransport(promise, error)
          }
        }
      }
    }

    AsyncFunction("revealWifiPassword") { (deviceId: String, epoch: Int, key: String, adminPassword: String, promise: Promise) in
      DispatchQueue.main.async {
        self.localNetwork.revealWifiPassword(deviceId, epoch: epoch, key: key, adminPassword: adminPassword) { result in
          switch result {
          case .success(let status): promise.resolve(status)
          case .failure(let error): rejectDeviceTransport(promise, error)
          }
        }
      }
    }

    AsyncFunction("setPairingMode") { (deviceId: String, epoch: Int, key: String, password: String, enabled: Bool, promise: Promise) in
      DispatchQueue.main.async {
        self.localNetwork.setPairingMode(deviceId, epoch: epoch, key: key, password: password, enabled: enabled) { result in
          switch result {
          case .success(let status): promise.resolve(status)
          case .failure(let error): rejectDeviceTransport(promise, error)
          }
        }
      }
    }

    AsyncFunction("ownedDoctorUrl") { (deviceId: String, epoch: Int, key: String, promise: Promise) in
      DispatchQueue.main.async {
        self.localNetwork.readDoctorUrl(deviceId, epoch: epoch, key: key) { result in
          switch result {
          case .success(let url): promise.resolve(url)
          case .failure(let error): rejectDeviceTransport(promise, error)
          }
        }
      }
    }

    AsyncFunction("storeDeviceKey") { (owner: String, device: String, epoch: Int, secret: String?, promise: Promise) in
      do {
        try LocalDeviceKeys.store(owner, device: device, epoch: epoch, secret: secret)
        promise.resolve(nil)
      } catch { rejectDeviceTransport(promise, error) }
    }

    AsyncFunction("loadDeviceKey") { (owner: String, device: String, epoch: Int, promise: Promise) in
      do { promise.resolve(try LocalDeviceKeys.load(owner, device: device, epoch: epoch)) }
      catch { rejectDeviceTransport(promise, error) }
    }
  }

  private func startScan(_ promise: Promise, scanId: Int? = nil) {
    DispatchQueue.main.async {
      let onFound: (([String: String]) -> Void)? = scanId.map { id in
        { device in self.sendEvent("onPairingDeviceFound", ["scanId": id, "device": device]) }
      }
      self.bluetooth.scan(onFound: onFound) { result in
        switch result {
        case .success(let boards): promise.resolve(boards)
        case .failure(let error): rejectDeviceTransport(promise, error)
        }
      }
    }
  }
}

private final class BoardBluetooth: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate {
  static let service = CBUUID(string: "3cee0001-4819-4b53-83bd-3ba4284b1fb5")
  static let info = CBUUID(string: "3cee0002-4819-4b53-83bd-3ba4284b1fb5")
  static let write = CBUUID(string: "3cee0003-4819-4b53-83bd-3ba4284b1fb5")
  static let reply = CBUUID(string: "3cee0004-4819-4b53-83bd-3ba4284b1fb5")
  static let wifi = CBUUID(string: "3cee0005-4819-4b53-83bd-3ba4284b1fb5")

  static func characteristic(for kind: String) -> CBUUID? {
    switch kind {
    case "info": return info
    case "wifi": return wifi
    default: return nil
    }
  }

  typealias IO = (Result<Data, DeviceTransportError>) -> Void
  typealias Completion = (Result<Void, DeviceTransportError>) -> Void

  private lazy var central = CBCentralManager(delegate: self, queue: .main)
  private var boards: [UUID: (CBPeripheral, String)] = [:]
  private var scanCallback: ((Result<[[String: String]], DeviceTransportError>) -> Void)?
  private var scanUpdate: (([String: String]) -> Void)?
  private var scanToken = UUID()
  private var scanStarted = false
  private var selected: CBPeripheral?
  private var characteristics: [CBUUID: CBCharacteristic] = [:]
  private var connectCallback: Completion?
  private var connectToken = UUID()
  private var ioCallback: IO?
  private var ioToken = UUID()
  private var ioCharacteristic: CBUUID?
  private var isWriting = false
  private var configurationActive = false
  private let busy = DeviceTransportError("bluetooth_busy", "The board is already processing a setup request.")
  private let disconnected = DeviceTransportError("connection_lost", "Connection to the board was lost.")
  private let timeout = DeviceTransportError("bluetooth_timeout", "The board did not respond to Bluetooth. Try again nearby.")

  func scan(onFound: (([String: String]) -> Void)?,
    _ callback: @escaping (Result<[[String: String]], DeviceTransportError>) -> Void) {
    guard scanCallback == nil, connectCallback == nil, ioCallback == nil, !configurationActive else {
      return callback(.failure(busy))
    }
    closeConnection()
    boards.removeAll(keepingCapacity: true)
    scanCallback = callback
    scanUpdate = onFound
    scanStarted = false
    scanToken = UUID()
    let token = scanToken
    resumeScan()
    DispatchQueue.main.asyncAfter(deadline: .now() + 7) { [weak self] in
      guard let self, self.scanToken == token, self.scanCallback != nil, !self.scanStarted else { return }
      self.completeScan(.failure(self.timeout))
    }
  }

  private func resumeScan() {
    guard scanCallback != nil, !scanStarted else { return }
    switch central.state {
    case .poweredOn:
      scanStarted = true
      central.scanForPeripherals(withServices: [Self.service])
      let token = scanToken
      DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
        guard let self, self.scanToken == token, self.scanCallback != nil else { return }
        let results = self.boards.map { ["id": $0.key.uuidString, "name": $0.value.1] }
          .sorted { ($0["name"] ?? "") < ($1["name"] ?? "") }
        self.completeScan(.success(results))
      }
    case .unauthorized:
      completeScan(.failure(DeviceTransportError("bluetooth_denied", "Allow Bluetooth in iPhone Settings to pair HyGrow boards.")))
    case .poweredOff:
      completeScan(.failure(DeviceTransportError("bluetooth_disabled", "Turn on Bluetooth to find nearby HyGrow devices.")))
    case .unsupported:
      completeScan(.failure(DeviceTransportError("bluetooth_unavailable", "Bluetooth is unavailable on this phone.")))
    default: break
    }
  }

  private func completeScan(_ result: Result<[[String: String]], DeviceTransportError>) {
    if scanStarted { central.stopScan() }
    scanStarted = false
    let callback = scanCallback
    scanCallback = nil
    scanUpdate = nil
    callback?(result)
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    if central.state == .poweredOff || central.state == .unauthorized || central.state == .resetting {
      closeConnection()
    }
    resumeScan()
  }

  func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
    advertisementData: [String: Any], rssi RSSI: NSNumber) {
    guard scanStarted,
      let name = (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? peripheral.name,
      name.lowercased().hasPrefix("hygrow-"),
      boards.count < 50 || boards[peripheral.identifier] != nil else { return }
    let previous = boards.updateValue((peripheral, name), forKey: peripheral.identifier)
    if previous == nil { scanUpdate?(["id": peripheral.identifier.uuidString, "name": name]) }
  }

  private func connected(_ id: String, _ callback: @escaping Completion) {
    guard scanCallback == nil, connectCallback == nil, ioCallback == nil else { return callback(.failure(busy)) }
    guard let uuid = UUID(uuidString: id), let board = boards[uuid]?.0 else {
      return callback(.failure(DeviceTransportError("unknown_device", "Scan again and select a nearby HyGrow device.")))
    }
    guard central.state == .poweredOn else { return callback(.failure(disconnected)) }
    if selected === board, board.state == .connected, characteristics[Self.info] != nil {
      return callback(.success(()))
    }
    closeConnection()
    selected = board
    board.delegate = self
    connectCallback = callback
    connectToken = UUID()
    let token = connectToken
    if board.state == .connected { board.discoverServices([Self.service]) }
    else { central.connect(board) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in
      guard let self, self.connectToken == token, let callback = self.connectCallback else { return }
      self.connectCallback = nil
      self.closeConnection()
      callback(.failure(self.timeout))
    }
  }

  func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
    guard selected === peripheral else { return }
    peripheral.discoverServices([Self.service])
  }

  func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
    if selected === peripheral { closeConnection() }
  }

  func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
    if selected === peripheral { closeConnection() }
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
    guard selected === peripheral else { return }
    guard error == nil, let service = peripheral.services?.first(where: { $0.uuid == Self.service }) else {
      return closeConnection()
    }
    peripheral.discoverCharacteristics([Self.info, Self.write, Self.reply, Self.wifi], for: service)
  }

  func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
    guard selected === peripheral else { return }
    guard error == nil, let values = service.characteristics else { return closeConnection() }
    characteristics = Dictionary(uniqueKeysWithValues: values.map { ($0.uuid, $0) })
    guard characteristics[Self.info] != nil, characteristics[Self.write] != nil, characteristics[Self.reply] != nil else {
      return closeConnection()
    }
    let callback = connectCallback
    connectCallback = nil
    callback?(.success(()))
  }

  func read(_ id: String, _ characteristic: CBUUID, _ callback: @escaping IO) {
    guard !configurationActive else { return callback(.failure(busy)) }
    connected(id) { result in
      switch result {
      case .success: self.performIO(characteristic, write: nil, callback)
      case .failure(let error): callback(.failure(error))
      }
    }
  }

  func send(_ id: String, _ data: Data, _ callback: @escaping Completion) {
    guard !configurationActive else { return callback(.failure(busy)) }
    connected(id) { result in
      switch result {
      case .success: self.sendChunks(data, offset: 0, callback)
      case .failure: callback(result)
      }
    }
  }

  // Never silently reconnect a verified session on a different GATT connection.
  func sessionIO(_ id: String, write: Data?, _ callback: @escaping IO) {
    guard !configurationActive else { return callback(.failure(busy)) }
    guard let board = selected, board.identifier.uuidString == id, board.state == .connected else {
      return callback(.failure(disconnected))
    }
    if let write {
      sendChunks(write, offset: 0) { result in callback(result.map { _ in Data() }) }
    } else { performIO(Self.reply, write: nil, callback) }
  }

  func configure(_ id: String, _ data: Data, _ callback: @escaping Completion) {
    guard !configurationActive else { return callback(.failure(busy)) }
    configurationActive = true
    func finish(_ result: Result<Void, DeviceTransportError>) {
      configurationActive = false
      closeConnection()
      callback(result)
    }
    connected(id) { result in
      switch result {
      case .success:
        self.sendChunks(data, offset: 0) { sent in
          switch sent {
          case .success: self.pollStatus(deadline: .now() + 65, finish)
          case .failure: finish(sent)
          }
        }
      case .failure: finish(result)
      }
    }
  }

  private func pollStatus(deadline: DispatchTime, _ callback: @escaping Completion) {
    guard selected != nil, configurationActive else { return callback(.failure(disconnected)) }
    guard DispatchTime.now() < deadline else {
      return callback(.failure(DeviceTransportError("pairing_timeout", "The board did not finish Wi-Fi setup in time.")))
    }
    performIO(Self.reply, write: nil) { result in
      if case .success(let data) = result, let reply = try? deviceJSONObject(data) {
        switch reply["state"] as? String {
        case "paired": return callback(.success(()))
        case "error":
          let code = reply["code"] as? String
          switch code {
            case "access_cooldown":
              return callback(.failure(DeviceTransportError.accessCooldown))
          case "admin_password":
            return callback(.failure(DeviceTransportError("admin_password", "The device access password is incorrect.")))
          case "admin_new_password":
            return callback(.failure(DeviceTransportError("admin_new_password", "Use a device access password between 8 and 64 bytes.")))
          case "saved_wifi_unavailable":
            return callback(.failure(DeviceTransportError("saved_wifi_unavailable", "This device has no saved Wi-Fi. Choose a new network.")))
          case "invalid_wifi", "wifi_connection", "wifi_invalid", "wifi_auth", "wifi_failed", "wifi_join_failed":
            return callback(.failure(DeviceTransportError("wifi_join_failed", "The board could not join Wi-Fi. Check the name and password.")))
          case "claim_expired", "invalid_claim", "claim_invalid":
            return callback(.failure(DeviceTransportError("claim_expired", "This pairing attempt expired. Scan for the board and try again.")))
          case "cloud_failed", "claim_failed":
            return callback(.failure(DeviceTransportError("claim_failed", "The board joined Wi-Fi but could not finish online setup.")))
          default: return callback(.failure(DeviceTransportError("pairing_failed", "The board could not finish setup. Try pairing again.")))
          }
        default: break
        }
      }
      DispatchQueue.main.asyncAfter(deadline: .now() + 0.65) { self.pollStatus(deadline: deadline, callback) }
    }
  }

  private func sendChunks(_ data: Data, offset: Int, _ callback: @escaping Completion) {
    guard let board = selected else { return callback(.failure(disconnected)) }
    guard offset < data.count else { return callback(.success(())) }
    let count = min(max(20, board.maximumWriteValueLength(for: .withResponse)), 244)
    let next = min(offset + count, data.count)
    performIO(Self.write, write: data.subdata(in: offset..<next)) { result in
      switch result {
      case .success: self.sendChunks(data, offset: next, callback)
      case .failure(let error): callback(.failure(error))
      }
    }
  }

  private func performIO(_ uuid: CBUUID, write: Data?, _ callback: @escaping IO) {
    guard ioCallback == nil else { return callback(.failure(busy)) }
    guard let board = selected else { return callback(.failure(disconnected)) }
    guard let characteristic = characteristics[uuid] else {
      return callback(.failure(DeviceTransportError("unsupported_board", "This board does not support the requested Bluetooth feature.")))
    }
    ioCallback = callback
    ioCharacteristic = uuid
    isWriting = write != nil
    ioToken = UUID()
    let token = ioToken
    if let write { board.writeValue(write, for: characteristic, type: .withResponse) }
    else { board.readValue(for: characteristic) }
    DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
      guard let self, self.ioToken == token, let pending = self.ioCallback else { return }
      self.ioCallback = nil
      self.closeConnection()
      pending(.failure(self.timeout))
    }
  }

  func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
    guard selected === peripheral, !isWriting, characteristic.uuid == ioCharacteristic else { return }
    if error == nil, let data = characteristic.value { finishIO(.success(data)) }
    else { finishIO(.failure(disconnected)) }
  }

  func peripheral(_ peripheral: CBPeripheral, didWriteValueFor characteristic: CBCharacteristic, error: Error?) {
    guard selected === peripheral, isWriting, characteristic.uuid == ioCharacteristic else { return }
    finishIO(error == nil ? .success(Data()) : .failure(disconnected))
  }

  private func finishIO(_ result: Result<Data, DeviceTransportError>) {
    let callback = ioCallback
    ioCallback = nil
    ioCharacteristic = nil
    callback?(result)
  }

  func cancel() {
    if scanCallback != nil { completeScan(.failure(DeviceTransportError("cancelled", "Device setup was cancelled."))) }
    closeConnection()
  }

  private func closeConnection() {
    let board = selected
    selected = nil
    characteristics.removeAll()
    if let board { central.cancelPeripheralConnection(board) }
    let callback = connectCallback
    connectCallback = nil
    callback?(.failure(disconnected))
    finishIO(.failure(disconnected))
  }
}
