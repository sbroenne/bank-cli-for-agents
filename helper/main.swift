// Holds the Enable Banking key on a Mac. The Secure Enclave cannot store this kind of key (RSA), so the key is saved
// locked by a second key that never leaves the enclave. Request: JSON on stdin. Reply: JSON on stdout.
import CryptoKit
import Foundation
import Security

struct Failure: Error {
  let code: String
}

#if SOFTWARE_KEY_FOR_TESTS
  // Only for test machines without a Secure Enclave. Never compiled into the published helper.
  typealias ChipKey = P256.KeyAgreement.PrivateKey
  func newChipKey() throws -> ChipKey { ChipKey() }
  func openChipKey(_ saved: Data) throws -> ChipKey { try ChipKey(rawRepresentation: saved) }
  func save(_ key: ChipKey) -> Data { key.rawRepresentation }
#else
  typealias ChipKey = SecureEnclave.P256.KeyAgreement.PrivateKey
  func newChipKey() throws -> ChipKey {
    guard SecureEnclave.isAvailable else { throw Failure(code: "failed") }
    // Usable after the first login since start-up, so scheduled jobs work while the screen is locked.
    guard let access = SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, .privateKeyUsage, nil) else {
      throw Failure(code: "failed")
    }
    return try ChipKey(accessControl: access)
  }
  func openChipKey(_ saved: Data) throws -> ChipKey {
    guard SecureEnclave.isAvailable else { throw Failure(code: "failed") }
    do { return try ChipKey(dataRepresentation: saved) } catch { throw Failure(code: "key_missing") }
  }
  func save(_ key: ChipKey) -> Data { key.dataRepresentation }
#endif

// The purpose is part of the lock, so the bank key can never be handed out through "unlock".
let bankKeyPurpose = Data("bank-cli-for-agents bank key v1".utf8)
let dataPurpose = Data("bank-cli-for-agents saved data v1".utf8)
let ephemeralSize = 65

func lock(_ secret: Data, for chipKey: ChipKey, purpose: Data) throws -> Data {
  let once = P256.KeyAgreement.PrivateKey()
  let ephemeral = once.publicKey.x963Representation
  let shared = try once.sharedSecretFromKeyAgreement(with: chipKey.publicKey)
  let key = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: ephemeral, sharedInfo: purpose, outputByteCount: 32)
  guard let box = try AES.GCM.seal(secret, using: key, authenticating: purpose).combined else { throw Failure(code: "failed") }
  return ephemeral + box
}

func unlock(_ locked: Data, with chipKey: ChipKey, purpose: Data) throws -> Data {
  guard locked.count > ephemeralSize else { throw Failure(code: "key_missing") }
  let ephemeral = Data(locked.prefix(ephemeralSize))
  do {
    let shared = try chipKey.sharedSecretFromKeyAgreement(with: P256.KeyAgreement.PublicKey(x963Representation: ephemeral))
    let key = shared.hkdfDerivedSymmetricKey(using: SHA256.self, salt: ephemeral, sharedInfo: purpose, outputByteCount: 32)
    return try AES.GCM.open(AES.GCM.SealedBox(combined: Data(locked.dropFirst(ephemeralSize))), using: key, authenticating: purpose)
  } catch {
    throw Failure(code: "key_missing")
  }
}

func wipe(_ data: inout Data) {
  data.resetBytes(in: 0..<data.count)
}

func create() throws -> [String: String] {
  let attributes: [CFString: Any] = [
    kSecAttrKeyType: kSecAttrKeyTypeRSA,
    kSecAttrKeySizeInBits: 2048,
    kSecPrivateKeyAttrs: [kSecAttrIsPermanent: false],
  ]
  guard let key = SecKeyCreateRandomKey(attributes as CFDictionary, nil),
    let publicKey = SecKeyCopyPublicKey(key),
    let publicData = SecKeyCopyExternalRepresentation(publicKey, nil) as Data?,
    var secret = SecKeyCopyExternalRepresentation(key, nil) as Data?
  else { throw Failure(code: "failed") }
  defer { wipe(&secret) }
  let chipKey = try newChipKey()
  let locked = try lock(secret, for: chipKey, purpose: bankKeyPurpose)
  return [
    "publicKey": publicData.base64EncodedString(),
    "chipKey": save(chipKey).base64EncodedString(),
    "lockedKey": locked.base64EncodedString(),
  ]
}

func sign(_ message: Data, lockedKey: Data, chipKey: ChipKey) throws -> Data {
  var secret = try unlock(lockedKey, with: chipKey, purpose: bankKeyPurpose)
  defer { wipe(&secret) }
  let attributes: [CFString: Any] = [kSecAttrKeyType: kSecAttrKeyTypeRSA, kSecAttrKeyClass: kSecAttrKeyClassPrivate]
  guard let key = SecKeyCreateWithData(secret as CFData, attributes as CFDictionary, nil),
    let signature = SecKeyCreateSignature(key, .rsaSignatureMessagePKCS1v15SHA256, message as CFData, nil) as Data?
  else { throw Failure(code: "failed") }
  return signature
}

func handle(_ request: [String: String]) throws -> [String: String] {
  func part(_ name: String) throws -> Data {
    guard let text = request[name], let data = Data(base64Encoded: text) else { throw Failure(code: "failed") }
    return data
  }
  switch request["op"] {
  case "create":
    return try create()
  case "sign":
    return ["data": try sign(part("data"), lockedKey: part("lockedKey"), chipKey: openChipKey(part("chipKey"))).base64EncodedString()]
  case "lock":
    return ["data": try lock(part("data"), for: openChipKey(part("chipKey")), purpose: dataPurpose).base64EncodedString()]
  case "unlock":
    return ["data": try unlock(part("data"), with: openChipKey(part("chipKey")), purpose: dataPurpose).base64EncodedString()]
  default:
    throw Failure(code: "failed")
  }
}

func reply(_ message: [String: String]) {
  if let data = try? JSONSerialization.data(withJSONObject: message) { FileHandle.standardOutput.write(data) }
}

do {
  let input = FileHandle.standardInput.readDataToEndOfFile()
  guard let request = try JSONSerialization.jsonObject(with: input) as? [String: String] else { throw Failure(code: "failed") }
  reply(try handle(request))
} catch {
  reply(["error": (error as? Failure)?.code ?? "failed"])
  exit(1)
}
