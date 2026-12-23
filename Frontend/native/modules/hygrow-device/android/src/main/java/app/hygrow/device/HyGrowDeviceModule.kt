package app.hygrow.device

import android.annotation.SuppressLint
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.net.wifi.WifiManager
import android.os.Build
import android.os.ParcelUuid
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicReference

private fun characteristic(number: String) = UUID.fromString("3cee$number-4819-4b53-83bd-3ba4284b1fb5")
private val serviceId = characteristic("0001")
private val infoId = characteristic("0002")
private val writeId = characteristic("0003")
private val replyId = characteristic("0004")
private val wifiId = characteristic("0005")

internal class TransportError(val code: String, val reason: String) : Exception(reason)
internal fun transportError(code: String, message: String): Nothing = throw TransportError(code, message)
internal fun accessCooldownError() = TransportError("access_cooldown",
  "Too many attempts. Wait 30 seconds before trying the device access password again.")

private fun pairingFailure(code: String): TransportError = when (code) {
  "access_cooldown" -> accessCooldownError()
  "admin_password" -> TransportError(code, "The device access password is incorrect.")
  "admin_new_password" -> TransportError(code, "Use a device access password between 8 and 64 bytes.")
  "saved_wifi_unavailable" -> TransportError(code, "This device has no saved Wi-Fi. Choose a new network.")
  "invalid_wifi", "wifi_connection", "wifi_invalid", "wifi_auth", "wifi_failed", "wifi_join_failed" ->
    TransportError("wifi_join_failed", "The board could not join Wi-Fi. Check the name and password.")
  "claim_expired", "invalid_claim", "claim_invalid" ->
    TransportError("claim_expired", "This pairing attempt expired. Scan for the board and try again.")
  "cloud_failed", "claim_failed" ->
    TransportError("claim_failed", "The board joined Wi-Fi but could not finish online setup.")
  else -> TransportError("pairing_failed", "The board could not finish setup. Try pairing again.")
}

class HyGrowDeviceModule : Module() {
  private val bluetoothWorker = Executors.newSingleThreadExecutor()
  private val lanWorker = Executors.newFixedThreadPool(2)
  private val finder by lazy { LanFinder(context()) }
  private val keyVault by lazy { LocalDeviceKeys(context()) }
  private val activeSession = AtomicReference<GattSession?>()
  private val discovered = ConcurrentHashMap<String, BluetoothDevice>()
  private val scanResult = AtomicReference<CompletableFuture<List<Map<String, String>>>?>()

  override fun definition() = ModuleDefinition {
    Name("HyGrowDevice")
    Events("onPairingDeviceFound")
    Function("signingCertificateSha256") { signingCertificateSha256() }
    AsyncFunction("scan") { promise: Promise -> startScan(promise) }
    AsyncFunction("scanWithUpdates") { scanId: Int, promise: Promise ->
      startScan(promise) { device -> sendEvent("onPairingDeviceFound", mapOf("scanId" to scanId, "device" to device)) }
    }
    AsyncFunction("read") { id: String, kind: String, promise: Promise ->
      perform(bluetoothWorker, promise) {
        val target = when (kind) {
          "info" -> infoId
          "wifi" -> wifiId
          else -> transportError("invalid_characteristic", "Unknown Bluetooth setup request.")
        }
        session(id).read(target).toString(Charsets.UTF_8)
      }
    }
    AsyncFunction("identify") { id: String, promise: Promise ->
      perform(bluetoothWorker, promise) {
        session(id).write("{\"action\":\"identify\"}\n".toByteArray(Charsets.UTF_8))
        null
      }
    }
    AsyncFunction("configure") { id: String, pairingKey: String, envelope: String, credentials: String, promise: Promise ->
      perform(bluetoothWorker, promise) {
        val data = JSONObject(envelope).put("wifi", seal(credentials, pairingKey))
        finishPairing(id, data.toString() + "\n")
        null
      }
    }
    AsyncFunction("writePairingFrame") { id: String, key: String, envelope: String, fields: String, promise: Promise ->
      perform(bluetoothWorker, promise) {
        val packet = JSONObject(envelope).put("wifi", seal(fields, key))
        val bytes = (packet.toString() + "\n").toByteArray(Charsets.UTF_8)
        if (bytes.size > 2500) transportError("invalid_payload", "The Bluetooth setup message is too large.")
        connectedSession(id).write(bytes)
        null
      }
    }
    AsyncFunction("readPairingFrame") { id: String, key: String, promise: Promise ->
      perform(bluetoothWorker, promise) {
        val packet = JSONObject(connectedSession(id).read(replyId).toString(Charsets.UTF_8))
        when {
          packet.has("iv") -> unseal(packet, key).toString()
          packet.optString("state") == "error" ->
            JSONObject().put("state", "error").put("code", packet.optString("code")).toString()
          else -> "null"
        }
      }
    }
    Function("cancel") { cancel() }
    AsyncFunction("connectedSsid") { connectedSsid() }
    AsyncFunction("ownedStatus") { deviceId: String, epoch: Int, lanKey: String, promise: Promise ->
      perform(lanWorker, promise) { finder.readStatus(deviceId, epoch, lanKey) }
    }
    AsyncFunction("revealWifiPassword") { deviceId: String, epoch: Int, lanKey: String, adminPassword: String, promise: Promise ->
      perform(lanWorker, promise) { finder.revealWifiPassword(deviceId, epoch, lanKey, adminPassword) }
    }
    AsyncFunction("setPairingMode") { deviceId: String, epoch: Int, lanKey: String, password: String, enabled: Boolean, promise: Promise ->
      perform(lanWorker, promise) { finder.setPairingMode(deviceId, epoch, lanKey, password, enabled) }
    }
    AsyncFunction("ownedDoctorUrl") { deviceId: String, epoch: Int, lanKey: String, promise: Promise ->
      perform(lanWorker, promise) { finder.readDoctorUrl(deviceId, epoch, lanKey) }
    }
    AsyncFunction("ownedDoctorUrlAtAddress") { deviceId: String, epoch: Int, lanKey: String, address: String, promise: Promise ->
      perform(lanWorker, promise) { finder.readDoctorUrlAtAddress(deviceId, epoch, lanKey, address) }
    }
    AsyncFunction("storeDeviceKey") { owner: String, device: String, epoch: Int, secret: String?, promise: Promise ->
      perform(lanWorker, promise) { keyVault.store(owner, device, epoch, secret); null }
    }
    AsyncFunction("loadDeviceKey") { owner: String, device: String, epoch: Int, promise: Promise ->
      perform(lanWorker, promise) { keyVault.load(owner, device, epoch) }
    }
    OnDestroy {
      cancel()
      bluetoothWorker.shutdownNow()
      lanWorker.shutdownNow()
    }
  }

  @Suppress("DEPRECATION")
  private fun signingCertificateSha256(): String? {
    val context = context()
    val packageManager = context.packageManager
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNING_CERTIFICATES)
        .signingInfo?.apkContentsSigners
    } else {
      packageManager.getPackageInfo(context.packageName, PackageManager.GET_SIGNATURES).signatures
    }
    val signature = signatures?.singleOrNull() ?: return null
    return MessageDigest.getInstance("SHA-256").digest(signature.toByteArray())
      .joinToString("") { "%02x".format(it) }
  }

  private fun context(): Context = appContext.reactContext
    ?: transportError("unavailable", "The device transport is unavailable.")

  private fun perform(worker: ExecutorService, promise: Promise, operation: () -> Any?) {
    worker.execute {
      try {
        promise.resolve(operation())
      } catch (error: Exception) {
        val cause = if (error is ExecutionException) error.cause else error
        val problem = cause as? TransportError
        promise.reject(problem?.code ?: "transport_failed",
          problem?.reason ?: "Could not communicate with the HyGrow device. Try again.", null)
      }
    }
  }

  private fun cancel() {
    scanResult.getAndSet(null)?.completeExceptionally(TransportError("cancelled", "Device setup was cancelled."))
    activeSession.getAndSet(null)?.close()
  }

  private fun startScan(promise: Promise, onFound: (Map<String, String>) -> Unit = {}) {
    val pending = CompletableFuture<List<Map<String, String>>>()
    if (!scanResult.compareAndSet(null, pending)) {
      promise.reject("bluetooth_busy", "Bluetooth is already searching for HyGrow devices.", null)
      return
    }
    perform(bluetoothWorker, promise) {
      try {
        if (pending.isDone) pending.get() else scan(pending, onFound)
      } finally {
        scanResult.compareAndSet(pending, null)
      }
    }
  }

  @SuppressLint("MissingPermission")
  private fun scan(pending: CompletableFuture<List<Map<String, String>>>,
    onFound: (Map<String, String>) -> Unit): List<Map<String, String>> {
    val adapter = context().getSystemService(BluetoothManager::class.java)?.adapter
      ?: transportError("bluetooth_unavailable", "Bluetooth is unavailable on this phone.")
    if (!adapter.isEnabled) transportError("bluetooth_disabled", "Turn on Bluetooth to find nearby HyGrow devices.")
    val scanner = adapter.bluetoothLeScanner
      ?: transportError("bluetooth_unavailable", "Bluetooth is unavailable on this phone.")
    val available = ConcurrentHashMap<String, Map<String, String>>()
    discovered.clear()
    val callback = object : ScanCallback() {
      override fun onScanResult(callbackType: Int, result: ScanResult) {
        if (scanResult.get() !== pending) return
        val name = result.scanRecord?.deviceName ?: result.device.name ?: return
        if (!name.startsWith("HyGrow-", ignoreCase = true)) return
        val id = result.device.address
        if (available.size >= 50 && !available.containsKey(id)) return
        discovered[id] = result.device
        val device = mapOf("id" to id, "name" to name)
        if (available.put(id, device) == null) onFound(device)
      }
      override fun onScanFailed(errorCode: Int) {
        pending.completeExceptionally(TransportError("scan_failed", "Could not scan for nearby HyGrow devices. Try again."))
      }
    }
    try {
      scanner.startScan(listOf(ScanFilter.Builder().setServiceUuid(ParcelUuid(serviceId)).build()),
        ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), callback)
      return try { pending.get(15, TimeUnit.SECONDS) }
      catch (_: TimeoutException) { available.values.sortedBy { it["name"] } }
    } catch (_: SecurityException) {
      transportError("bluetooth_denied", "Allow Nearby devices in Android Settings to pair HyGrow devices.")
    } finally {
      runCatching { scanner.stopScan(callback) }
    }
  }

  // A verified session is bound to its original GATT connection and challenge.
  private fun connectedSession(id: String): GattSession =
    activeSession.get()?.takeIf { it.id == id && !it.closed.get() }
      ?: transportError("connection_lost", "Bluetooth disconnected. Stay near the board and select it again.")

  private fun session(id: String): GattSession {
    val existing = activeSession.get()
    if (existing?.id == id && !existing.closed.get()) return existing
    activeSession.getAndSet(null)?.close()
    val device = discovered[id] ?: transportError("unknown_device", "Scan again and select a nearby HyGrow device.")
    val session = GattSession(id)
    activeSession.set(session)
    try {
      session.connect(context(), device)
      return session
    } catch (error: Exception) {
      activeSession.compareAndSet(session, null)
      session.close()
      throw error
    }
  }

  private fun finishPairing(id: String, payload: String) {
    val connection = session(id)
    try {
      connection.write(payload.toByteArray(Charsets.UTF_8))
      val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(65)
      while (System.nanoTime() < deadline && !connection.closed.get()) {
        val update = runCatching { JSONObject(connection.read(replyId).toString(Charsets.UTF_8)) }.getOrNull()
        when (update?.optString("state")) {
          "paired" -> return
          "error" -> throw pairingFailure(update.optString("code"))
        }
        Thread.sleep(650)
      }
      if (connection.closed.get()) transportError("connection_lost", "Connection to the board was lost during setup.")
      transportError("pairing_timeout", "The board did not finish Wi-Fi setup in time.")
    } finally {
      activeSession.compareAndSet(connection, null)
      connection.close()
    }
  }

  @Suppress("DEPRECATION")
  private fun connectedSsid(): String? = runCatching {
    context().applicationContext.getSystemService(WifiManager::class.java)
      ?.connectionInfo?.ssid?.removeSurrounding("\"")?.takeIf { it.isNotBlank() && it != WifiManager.UNKNOWN_SSID }
  }.getOrNull()
}

@SuppressLint("MissingPermission")
private class GattSession(val id: String) {
  val closed = AtomicBoolean(false)
  @Volatile private var gatt: BluetoothGatt? = null
  @Volatile private var mtu = 23
  private val ready = CompletableFuture<Unit>()
  @Volatile private var pendingRead: Pair<UUID, CompletableFuture<ByteArray>>? = null
  @Volatile private var pendingWrite: CompletableFuture<Unit>? = null

  private val callback = object : BluetoothGattCallback() {
    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
      if (closed.get()) return
      if (status == BluetoothGatt.GATT_SUCCESS && newState == BluetoothProfile.STATE_CONNECTED) {
        if (!gatt.discoverServices()) fail()
      } else if (status != BluetoothGatt.GATT_SUCCESS || newState == BluetoothProfile.STATE_DISCONNECTED) fail()
    }
    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
      if (status != BluetoothGatt.GATT_SUCCESS || gatt.getService(serviceId) == null) fail()
      else if (!gatt.requestMtu(247)) ready.complete(Unit)
    }
    override fun onMtuChanged(gatt: BluetoothGatt, newMtu: Int, status: Int) {
      if (status == BluetoothGatt.GATT_SUCCESS) mtu = newMtu
      ready.complete(Unit)
    }
    @Deprecated("Android below API 33")
    @Suppress("DEPRECATION")
    override fun onCharacteristicRead(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
      deliverRead(characteristic, characteristic.value ?: byteArrayOf(), status)
    }
    override fun onCharacteristicRead(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
      deliverRead(characteristic, value, status)
    }
    override fun onCharacteristicWrite(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic, status: Int) {
      if (characteristic.uuid != writeId) return
      if (status == BluetoothGatt.GATT_SUCCESS) pendingWrite?.complete(Unit)
      else pendingWrite?.completeExceptionally(operationError())
    }
  }

  private fun operationError() = TransportError("bluetooth_io", "Could not communicate with the board over Bluetooth.")

  private fun deliverRead(characteristic: BluetoothGattCharacteristic, value: ByteArray, status: Int) {
    val (uuid, future) = pendingRead ?: return
    if (characteristic.uuid != uuid) return
    if (status == BluetoothGatt.GATT_SUCCESS) future.complete(value)
    else future.completeExceptionally(operationError())
  }

  private fun fail() {
    ready.completeExceptionally(operationError())
    close()
  }

  fun connect(context: Context, device: BluetoothDevice) {
    val connected = device.connectGatt(context, false, callback, BluetoothDevice.TRANSPORT_LE)
      ?: transportError("connection_failed", "Could not connect to the selected board.")
    gatt = connected
    if (closed.get()) connected.close()
    try { ready.get(10, TimeUnit.SECONDS) }
    catch (_: TimeoutException) {
      transportError("connection_timeout", "The board did not respond to Bluetooth. Try again near the device.")
    }
  }

  private fun requireGatt(): BluetoothGatt {
    if (closed.get()) transportError("connection_lost", "Connection to the board was lost.")
    return gatt ?: transportError("connection_lost", "Connection to the board was lost.")
  }

  private fun requireCharacteristic(connection: BluetoothGatt, uuid: UUID): BluetoothGattCharacteristic =
    connection.getService(serviceId)?.getCharacteristic(uuid)
      ?: transportError("unsupported_board", "This board does not support the requested Bluetooth feature.")

  fun read(uuid: UUID): ByteArray {
    val connection = requireGatt()
    val characteristic = requireCharacteristic(connection, uuid)
    val future = CompletableFuture<ByteArray>()
    pendingRead = uuid to future
    try {
      if (!connection.readCharacteristic(characteristic)) throw operationError()
      return future.get(5, TimeUnit.SECONDS)
    } finally {
      pendingRead = null
    }
  }

  @Suppress("DEPRECATION")
  fun write(bytes: ByteArray) {
    val connection = requireGatt()
    val characteristic = requireCharacteristic(connection, writeId)
    val chunkSize = (mtu - 3).coerceIn(20, 244)
    var offset = 0
    while (offset < bytes.size) {
      requireGatt()
      val end = minOf(offset + chunkSize, bytes.size)
      val chunk = bytes.copyOfRange(offset, end)
      val future = CompletableFuture<Unit>()
      pendingWrite = future
      try {
        val started = if (Build.VERSION.SDK_INT >= 33) {
          connection.writeCharacteristic(characteristic, chunk, BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT) == BluetoothStatusCodes.SUCCESS
        } else {
          characteristic.writeType = BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
          characteristic.value = chunk
          connection.writeCharacteristic(characteristic)
        }
        if (!started) throw operationError()
        future.get(5, TimeUnit.SECONDS)
      } finally {
        pendingWrite = null
      }
      offset = end
    }
  }

  fun close() {
    if (!closed.compareAndSet(false, true)) return
    val error = TransportError("connection_lost", "Connection to the board was lost.")
    ready.completeExceptionally(error)
    pendingRead?.second?.completeExceptionally(error)
    pendingWrite?.completeExceptionally(error)
    gatt?.let {
      runCatching { it.disconnect() }
      runCatching { it.close() }
    }
  }
}
