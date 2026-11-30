package app.hygrow.device

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.Socket
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

private const val ownedStatusPath = "/api/owned-status"
private const val maxLanResponseBytes = 32768
private data class Endpoint(val address: InetAddress, val port: Int, val network: Network?,
  val discoveredAt: Long = System.nanoTime()) {
  fun authority(): String {
    val host = address.hostAddress.orEmpty().substringBefore('%')
    return if (host.contains(':')) "[$host]:$port" else "$host:$port"
  }
}

internal class LanFinder(private val context: Context) {
  private val networkLock = Any()
  private val cache = ConcurrentHashMap<String, Endpoint>()

  fun readStatus(deviceId: String, epoch: Int, lanKey: String): String =
    verifyEndpoint(deviceId, epoch, lanKey).second

  fun readDoctorUrl(deviceId: String, epoch: Int, lanKey: String): String =
    "http://${verifyEndpoint(deviceId, epoch, lanKey).first.authority()}/"

  private fun verifyEndpoint(deviceId: String, epoch: Int, lanKey: String): Pair<Endpoint, String> {
    if (epoch < 1 || !deviceId.matches(Regex("[a-zA-Z0-9_-]{1,128}"))) {
      transportError("invalid_device", "This device does not have a valid local access record.")
    }
    keyBytes(lanKey)
    val cached = cache[deviceId]?.takeIf { System.nanoTime() - it.discoveredAt < TimeUnit.SECONDS.toNanos(30) }
    if (cached != null) {
      try {
        return cached to exchange(cached, deviceId, epoch, lanKey)
      } catch (_: Exception) {
        cache.remove(deviceId, cached)
      }
    }
    val endpoint = synchronized(networkLock) { discover(deviceId) }
    val response = exchange(endpoint, deviceId, epoch, lanKey)
    if (cache.size > 50) cache.clear()
    cache[deviceId] = endpoint
    return endpoint to response
  }

  @Suppress("DEPRECATION")
  private fun discover(deviceId: String): Endpoint {
    val manager = context.getSystemService(NsdManager::class.java)
      ?: transportError("lan_unavailable", "Local discovery is unavailable on this phone.")
    val connectivity = context.getSystemService(ConnectivityManager::class.java)
    val wifiNetwork = connectivity?.allNetworks?.firstOrNull { network ->
      connectivity.getNetworkCapabilities(network)?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true
    } ?: transportError("wifi_unavailable", "Join the device's Wi-Fi network to read it locally.")
    val found = CompletableFuture<Endpoint>()
    val names = HashSet<String>()
    val queue = ArrayDeque<NsdServiceInfo>()
    var resolving = false
    val lock = Any()
    fun resolveNext() {
      if (found.isDone || resolving || queue.isEmpty()) return
      resolving = true
      val candidate = queue.removeFirst()
      val listener = object : NsdManager.ResolveListener {
        override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
          synchronized(lock) { resolving = false; resolveNext() }
        }
        override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
          synchronized(lock) {
            resolving = false
            val attrs = serviceInfo.attributes
            val declaredId = attrs["deviceId"]?.toString(Charsets.UTF_8)
            val path = attrs["path"]?.toString(Charsets.UTF_8)
            val addresses = if (Build.VERSION.SDK_INT >= 34) serviceInfo.hostAddresses else listOfNotNull(serviceInfo.host)
            val address = addresses.sortedBy { it.address.size }.firstOrNull(::allowedAddress)
            if (address != null && declaredId == deviceId && path == ownedStatusPath && serviceInfo.port in 1..65535) {
              found.complete(Endpoint(address, serviceInfo.port, wifiNetwork))
            }
            resolveNext()
          }
        }
      }
      try { manager.resolveService(candidate, listener) }
      catch (_: RuntimeException) {
        resolving = false
        if (!found.isDone && queue.isNotEmpty()) resolveNext()
      }
    }
    val listener = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(serviceType: String) {}
      override fun onDiscoveryStopped(serviceType: String) {}
      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
        found.completeExceptionally(TransportError("lan_unavailable", "Could not search the local network. Check Wi-Fi and local network permissions."))
      }
      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
      override fun onServiceLost(serviceInfo: NsdServiceInfo) {}
      override fun onServiceFound(serviceInfo: NsdServiceInfo) {
        synchronized(lock) {
          if (names.size < 50 && names.add(serviceInfo.serviceName)) queue.addLast(serviceInfo)
          resolveNext()
        }
      }
    }
    val wifi = context.applicationContext.getSystemService(WifiManager::class.java)
    val multicast = if (Build.VERSION.SDK_INT < 34) runCatching {
      wifi?.createMulticastLock("HyGrow device discovery")?.apply {
        setReferenceCounted(false)
        acquire()
      }
    }.getOrNull() else null
    try {
      if (Build.VERSION.SDK_INT >= 33) {
        manager.discoverServices("_hygrow._tcp", NsdManager.PROTOCOL_DNS_SD, wifiNetwork, context.mainExecutor, listener)
      } else {
        manager.discoverServices("_hygrow._tcp", NsdManager.PROTOCOL_DNS_SD, listener)
      }
      return found.get(5200, TimeUnit.MILLISECONDS)
    } catch (_: TimeoutException) {
      transportError("device_not_found", "HyGrow could not find this board on the current Wi-Fi network.")
    } catch (_: SecurityException) {
      transportError("lan_denied", "Allow local network access in Android Settings to find HyGrow devices.")
    } finally {
      found.cancel(true)
      runCatching { manager.stopServiceDiscovery(listener) }
      runCatching { if (multicast?.isHeld == true) multicast.release() }
    }
  }

  private fun allowedAddress(address: InetAddress): Boolean {
    if (address.isLoopbackAddress || address.isAnyLocalAddress || address.isMulticastAddress) return false
    val bytes = address.address
    return address.isSiteLocalAddress || address.isLinkLocalAddress ||
      (bytes.size == 16 && (bytes[0].toInt() and 0xfe) == 0xfc)
  }

  private fun exchange(endpoint: Endpoint, deviceId: String, epoch: Int, lanKey: String): String {
    val nonce = randomHex(16)
    val proof = sign("lan-v1\n$deviceId\n$epoch\n$nonce", lanKey)
    val body = JSONObject().put("nonce", nonce).put("ownershipEpoch", epoch).put("proof", proof).toString().toByteArray(Charsets.UTF_8)
    // The socket carries an authenticated encrypted payload. Ordinary HTTP keeps the app's cleartext policy.
    val request = "POST $ownedStatusPath HTTP/1.1\r\nHost: ${endpoint.authority()}\r\n" +
      "Connection: close\r\nContent-Type: application/json\r\nContent-Length: " + body.size + "\r\n\r\n"
    val reply = (endpoint.network?.socketFactory?.createSocket() ?: Socket()).use { socket ->
      socket.connect(InetSocketAddress(endpoint.address, endpoint.port), 2000)
      socket.soTimeout = 2500
      socket.getOutputStream().apply {
        write(request.toByteArray(Charsets.US_ASCII))
        write(body)
        flush()
      }
      readResponse(BufferedInputStream(socket.getInputStream()))
    }
    val clear = unseal(JSONObject(reply), lanKey)
    if (clear.optString("requestNonce") != nonce || clear.optInt("ownershipEpoch") != epoch) {
      transportError("invalid_device", "The board could not be verified on this network.")
    }
    val status = clear.optJSONObject("status") ?: transportError("invalid_payload", "The board did not return sensor readings.")
    if (status.optString("deviceId") != deviceId) transportError("invalid_device", "The board could not be verified on this network.")
    return status.toString()
  }

  private fun readResponse(stream: InputStream): String {
    val status = readLine(stream).split(' ').getOrNull(1)?.toIntOrNull()
    if (status != 200) transportError("lan_request_failed", "The board did not accept the local connection.")
    var length: Int? = null
    repeat(40) {
      val line = readLine(stream)
      if (line.isEmpty()) {
        val count = length?.takeIf { it in 1..maxLanResponseBytes }
          ?: transportError("invalid_payload", "The board returned an invalid response length.")
        val bytes = ByteArray(count)
        var offset = 0
        while (offset < count) {
          val read = stream.read(bytes, offset, count - offset)
          if (read < 0) transportError("invalid_payload", "The board did not return a complete response.")
          offset += read
        }
        return bytes.toString(Charsets.UTF_8)
      }
      if (line.substringBefore(':').equals("content-length", ignoreCase = true)) length = line.substringAfter(':').trim().toIntOrNull()
    }
    transportError("invalid_payload", "The board returned invalid response headers.")
  }

  private fun readLine(stream: InputStream): String {
    val bytes = ByteArrayOutputStream()
    while (bytes.size() < 2048) {
      val value = stream.read()
      if (value == 10) return bytes.toString("US-ASCII").trimEnd('\r')
      if (value < 0) break
      bytes.write(value)
    }
    transportError("invalid_payload", "The board returned invalid response headers.")
  }
}
