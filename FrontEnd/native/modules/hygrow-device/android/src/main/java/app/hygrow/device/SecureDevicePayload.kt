package app.hygrow.device

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

private val secureRandom = SecureRandom()

internal fun randomHex(bytes: Int): String = ByteArray(bytes).also(secureRandom::nextBytes).hex()

private fun ByteArray.hex(): String = joinToString("") { "%02x".format(it.toInt() and 255) }

private fun decodeHex(value: String): ByteArray {
  if (value.isEmpty() || value.length % 2 != 0 || !value.all { it in '0'..'9' || it in 'a'..'f' }) {
    transportError("invalid_payload", "The device returned an invalid secure message.")
  }
  return ByteArray(value.length / 2) { i -> value.substring(i * 2, i * 2 + 2).toInt(16).toByte() }
}

internal fun keyBytes(value: String): ByteArray {
  if (value.length != 64) transportError("invalid_key", "This device does not have a valid access key.")
  return decodeHex(value)
}

internal fun seal(text: String, keyHex: String): JSONObject {
  val iv = ByteArray(12).also(secureRandom::nextBytes)
  val cipher = Cipher.getInstance("AES/GCM/NoPadding")
  cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(keyBytes(keyHex), "AES"), GCMParameterSpec(128, iv))
  val result = cipher.doFinal(text.toByteArray(Charsets.UTF_8))
  return JSONObject()
    .put("iv", iv.hex())
    .put("ciphertext", result.copyOfRange(0, result.size - 16).hex())
    .put("tag", result.copyOfRange(result.size - 16, result.size).hex())
}

internal fun unseal(envelope: JSONObject, keyHex: String): JSONObject {
  val iv = decodeHex(envelope.getString("iv"))
  val tag = decodeHex(envelope.getString("tag"))
  val ciphertext = decodeHex(envelope.getString("ciphertext"))
  if (iv.size != 12 || tag.size != 16) transportError("invalid_payload", "The device returned an invalid secure message.")
  val cipher = Cipher.getInstance("AES/GCM/NoPadding")
  cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes(keyHex), "AES"), GCMParameterSpec(128, iv))
  return JSONObject(cipher.doFinal(ciphertext + tag).toString(Charsets.UTF_8))
}

internal fun sign(message: String, keyHex: String): String {
  val mac = Mac.getInstance("HmacSHA256")
  mac.init(SecretKeySpec(keyBytes(keyHex), "HmacSHA256"))
  return mac.doFinal(message.toByteArray(Charsets.UTF_8)).hex()
}

internal class LocalDeviceKeys(context: Context) {
  private val directory = File(context.noBackupFilesDir, "hygrow-device-keys")
  private val alias = "HyGrowDeviceLanKey.v1"
  private val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  private fun key(): SecretKey = (store.getKey(alias, null) as? SecretKey)
    ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build())
      generateKey()
    }

  private fun record(owner: String, device: String, epoch: Int): Pair<AtomicFile, ByteArray> {
    if (owner.isEmpty() || owner.length > 128 || epoch < 1 || !device.matches(Regex("[A-Za-z0-9_-]{1,128}"))) {
      transportError("invalid_device", "This device does not have a valid local access record.")
    }
    val identifier = "$owner\u0000$device\u0000$epoch".toByteArray(Charsets.UTF_8)
    val digest = MessageDigest.getInstance("SHA-256").digest(identifier)
    check(directory.isDirectory || directory.mkdirs())
    return AtomicFile(File(directory, digest.hex())) to identifier
  }

  @Synchronized
  fun store(owner: String, device: String, epoch: Int, secret: String?) {
    val (file, identifier) = record(owner, device, epoch)
    if (secret == null) {
      file.delete()
      return
    }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding")
    cipher.init(Cipher.ENCRYPT_MODE, key())
    cipher.updateAAD(identifier)
    val encrypted = cipher.iv + cipher.doFinal(keyBytes(secret))
    val output = file.startWrite()
    try {
      output.write(encrypted)
      file.finishWrite(output)
    } catch (error: Exception) {
      file.failWrite(output)
      throw error
    }
  }

  @Synchronized
  fun load(owner: String, device: String, epoch: Int): String? {
    val (file, identifier) = record(owner, device, epoch)
    if (!file.baseFile.exists()) return null
    val stored = file.readFully()
    if (stored.size != 60) return null
    val secretKey = store.getKey(alias, null) as? SecretKey ?: return null
    return runCatching {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, secretKey, GCMParameterSpec(128, stored.copyOfRange(0, 12)))
      cipher.updateAAD(identifier)
      cipher.doFinal(stored.copyOfRange(12, stored.size)).hex()
    }.getOrNull()
  }
}
