import CryptoKit
import Foundation
import Security

private extension Data {
  var lowercaseHex: String { map { String(format: "%02x", $0) }.joined() }

  init(hex: String) throws {
    let bytes = Array(hex.utf8)
    guard !bytes.isEmpty, bytes.count.isMultiple(of: 2) else {
      throw DeviceTransportError("invalid_payload", "The device returned an invalid secure message.")
    }
    func value(_ byte: UInt8) -> UInt8? {
      switch byte {
      case 48...57: return byte - 48
      case 97...102: return byte - 87
      default: return nil
      }
    }
    self.init()
    reserveCapacity(bytes.count / 2)
    for index in stride(from: 0, to: bytes.count, by: 2) {
      guard let high = value(bytes[index]), let low = value(bytes[index + 1]) else {
        throw DeviceTransportError("invalid_payload", "The device returned an invalid secure message.")
      }
      append((high << 4) | low)
    }
  }
}

func deviceJSONData(_ value: [String: Any]) throws -> Data {
  try JSONSerialization.data(withJSONObject: value)
}

func deviceJSONObject(_ bytes: Data) throws -> [String: Any] {
  guard let value = try JSONSerialization.jsonObject(with: bytes) as? [String: Any] else {
    throw DeviceTransportError("invalid_payload", "The board returned invalid data.")
  }
  return value
}

private func keyData(_ hex: String) throws -> Data {
  guard hex.utf8.count == 64 else {
    throw DeviceTransportError("invalid_key", "This device does not have a valid access key.")
  }
  return try Data(hex: hex)
}

func sealDevicePayload(_ cleartext: Data, key: String) throws -> [String: String] {
  let sealed = try AES.GCM.seal(cleartext, using: SymmetricKey(data: keyData(key)))
  return ["iv": Data(sealed.nonce).lowercaseHex, "ciphertext": sealed.ciphertext.lowercaseHex, "tag": sealed.tag.lowercaseHex]
}

func openDevicePayload(_ envelope: [String: Any], key: String) throws -> Data {
  guard let iv = envelope["iv"] as? String, let ciphertext = envelope["ciphertext"] as? String,
    let tag = envelope["tag"] as? String, iv.count == 24, tag.count == 32 else {
    throw DeviceTransportError("invalid_payload", "The device returned an invalid secure message.")
  }
  let nonce = try AES.GCM.Nonce(data: Data(hex: iv))
  let sealed = try AES.GCM.SealedBox(nonce: nonce, ciphertext: Data(hex: ciphertext), tag: Data(hex: tag))
  return try AES.GCM.open(sealed, using: SymmetricKey(data: keyData(key)))
}

func deviceProof(_ message: String, key: String) throws -> String {
  let proof = try HMAC<SHA256>.authenticationCode(for: Data(message.utf8), using: SymmetricKey(data: keyData(key)))
  return Data(proof).lowercaseHex
}

func deviceNonce() throws -> String {
  var bytes = [UInt8](repeating: 0, count: 16)
  let status = bytes.withUnsafeMutableBytes { SecRandomCopyBytes(kSecRandomDefault, $0.count, $0.baseAddress!) }
  guard status == errSecSuccess else {
    throw DeviceTransportError("secure_random_unavailable", "Could not start a secure local connection.")
  }
  return Data(bytes).lowercaseHex
}

enum LocalDeviceKeys {
  private static func query(_ owner: String, device: String, epoch: Int) throws -> [String: Any] {
    guard !owner.isEmpty, owner.utf8.count <= 128, epoch >= 1,
      device.range(of: "^[A-Za-z0-9_-]{1,128}$", options: .regularExpression) != nil else {
      throw DeviceTransportError("invalid_device", "This device does not have a valid local access record.")
    }
    let identifier = Data("\(owner)\u{0}\(device)\u{0}\(epoch)".utf8)
    return [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: "HyGrow.Device.LAN.v1",
      kSecAttrAccount as String: Data(SHA256.hash(data: identifier)).lowercaseHex,
    ]
  }

  private static var storageError: DeviceTransportError {
    DeviceTransportError("key_storage_unavailable", "Could not access this device's secure local access record.")
  }

  static func store(_ owner: String, device: String, epoch: Int, secret: String?) throws {
    let identification = try query(owner, device: device, epoch: epoch)
    guard let secret else {
      let status = SecItemDelete(identification as CFDictionary)
      if status != errSecSuccess && status != errSecItemNotFound { throw storageError }
      return
    }
    let value = try keyData(secret)
    let result = SecItemUpdate(identification as CFDictionary, [kSecValueData as String: value] as CFDictionary)
    if result == errSecItemNotFound {
      var entry = identification
      entry[kSecValueData as String] = value
      entry[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
      guard SecItemAdd(entry as CFDictionary, nil) == errSecSuccess else { throw storageError }
    } else if result != errSecSuccess {
      throw storageError
    }
  }

  static func load(_ owner: String, device: String, epoch: Int) throws -> String? {
    var identification = try query(owner, device: device, epoch: epoch)
    identification[kSecReturnData as String] = true
    identification[kSecMatchLimit as String] = kSecMatchLimitOne
    var result: CFTypeRef?
    let status = SecItemCopyMatching(identification as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let key = result as? Data, key.count == 32 else { throw storageError }
    return key.lowercaseHex
  }
}
