package app.hygrow.device

import android.content.Context
import android.net.ConnectivityManager
import android.net.IpPrefix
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
import java.io.IOException
import java.net.Inet4Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

private const val ownedStatusPath = "/api/owned-status"
private const val maxLanResponseBytes = 32768
private val endpointCacheTimeout = TimeUnit.MINUTES.toNanos(5)
private data class Endpoint(val address: InetAddress, val port: Int, val network: Network,
  val verifiedAt: Long = System.nanoTime()) {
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

  fun revealWifiPassword(deviceId: String, epoch: Int, lanKey: String, adminPassword: String): String =
    exchange(verifyEndpoint(deviceId, epoch, lanKey).first, deviceId, epoch, lanKey, adminPassword)

  fun setPairingMode(deviceId: String, epoch: Int, lanKey: String, password: String, enabled: Boolean): String {
    val (endpoint, status) = verifyEndpoint(deviceId, epoch, lanKey)
    val challenge = JSONObject(status).optString("pairingChallenge")
    if (!challenge.matches(Regex("[0-9a-f]{32}"))) {
      transportError("unsupported_board", "Update the board firmware to control pairing from the app.")
    }
    return exchange(endpoint, deviceId, epoch, lanKey, password, enabled, challenge)
  }

  fun readDoctorUrl(deviceId: String, epoch: Int, lanKey: String): String =
    doctorUrl(verifyEndpoint(deviceId, epoch, lanKey).first)

  fun readDoctorUrlAtAddress(deviceId: String, epoch: Int, lanKey: String, input: String): String {
    validateAccess(deviceId, epoch, lanKey)
    val octets = input.trim().split('.').map { part -> part.takeIf { it.matches(Regex("[0-9]{1,3}")) }?.toIntOrNull() ?: -1 }
    if (octets.size != 4 || octets.any { it !in 0..255 }) {
      transportError("invalid_address", "Enter the board's IPv4 address from your router.")
    }
    val address = InetAddress.getByAddress(octets.map { it.toByte() }.toByteArray())
    val network = wifiNetwork()
    val link = context.getSystemService(ConnectivityManager::class.java)?.getLinkProperties(network)
    val onWifiSubnet = link?.linkAddresses?.any {
      it.address is Inet4Address && it.address != address && it.prefixLength > 0 && IpPrefix(it.address, it.prefixLength).contains(address)
    } == true
    if (!onWifiSubnet || !allowedAddress(address)) {
      transportError("invalid_address", "The address must be on your phone's current Wi-Fi network.")
    }
    val endpoint = Endpoint(address, 80, network)
    try {
      exchange(endpoint, deviceId, epoch, lanKey)
    } catch (_: IOException) {
      transportError("lan_unreachable", "The board did not respond at this address. Check its current IP and Wi-Fi network.")
    }
    rememberEndpoint(deviceId, endpoint)
    return doctorUrl(endpoint)
  }

  private fun doctorUrl(endpoint: Endpoint): String {
    val authority = endpoint.authority()
    val path = try {
      if (doctorStatus(endpoint, "/") == 200) "/"
      else if (doctorStatus(endpoint, "/index.html") == 200) "/index.html"
      else transportError("doctor_unavailable", "The board responded, but its Web Doctor page is missing. Reinstall the dashboard files on the board.")
    } catch (_: IOException) {
      transportError("doctor_unreachable", "The board replied to telemetry, but its Web Doctor page did not respond.")
    }
    return "http://$authority$path"
  }

  private fun doctorStatus(endpoint: Endpoint, path: String): Int? = endpoint.network.socketFactory.createSocket().use { socket ->
    socket.connect(InetSocketAddress(endpoint.address, endpoint.port), 1500)
    socket.soTimeout = 1500
    val request = "GET $path HTTP/1.1\r\nHost: ${endpoint.authority()}\r\nConnection: close\r\n\r\n"
    socket.getOutputStream().apply { write(request.toByteArray(Charsets.US_ASCII)); flush() }
    readLine(BufferedInputStream(socket.getInputStream())).split(' ').getOrNull(1)?.toIntOrNull()
  }

  private fun validateAccess(deviceId: String, epoch: Int, lanKey: String) {
    if (epoch < 1 || !deviceId.matches(Regex("[a-zA-Z0-9_-]{1,128}"))) {
      transportError("invalid_device", "This device does not have a valid local access record.")
    }
    keyBytes(lanKey)
  }

  private fun verifyEndpoint(deviceId: String, epoch: Int, lanKey: String): Pair<Endpoint, String> {
    validateAccess(deviceId, epoch, lanKey)
    val network = wifiNetwork()
    val cached = cache[deviceId]?.takeIf { it.network == network && System.nanoTime() - it.verifiedAt < endpointCacheTimeout }
    if (cached != null) {
      try {
        val response = exchange(cached, deviceId, epoch, lanKey)
        cache.replace(deviceId, cached, cached.copy(verifiedAt = System.nanoTime()))
        return cached to response
      } catch (error: Exception) {
        // A cooldown is a board response. Rediscovery cannot shorten it.
        if (error is TransportError && error.code == "access_cooldown") throw error
        cache.remove(deviceId, cached)
      }
    }
    val endpoint = synchronized(networkLock) { discover(deviceId, wifiNetwork()) }
    val response = exchange(endpoint, deviceId, epoch, lanKey)
    rememberEndpoint(deviceId, endpoint)
    return endpoint to response
  }

  private fun rememberEndpoint(deviceId: String, endpoint: Endpoint) {
    if (cache.size > 50) cache.clear()
    cache[deviceId] = endpoint.copy(verifiedAt = System.nanoTime())
  }

  private fun wifiNetwork(): Network {
    val connectivity = context.getSystemService(ConnectivityManager::class.java)
      ?: transportError("wifi_unavailable", "Wi-Fi is unavailable on this phone.")
    fun isWifi(network: Network): Boolean {
      val capabilities = connectivity.getNetworkCapabilities(network) ?: return false
      return capabilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) && !capabilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN)
    }
    return connectivity.activeNetwork?.takeIf(::isWifi) ?: connectivity.allNetworks.firstOrNull(::isWifi)
      ?: transportError("wifi_unavailable", "Join the device's Wi-Fi network to connect locally.")
  }

  @Suppress("DEPRECATION")
  private fun discover(deviceId: String, wifiNetwork: Network): Endpoint {
    val manager = context.getSystemService(NsdManager::class.java)
      ?: transportError("lan_unavailable", "Local discovery is unavailable on this phone.")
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

  private fun exchange(endpoint: Endpoint, deviceId: String, epoch: Int, lanKey: String, adminPassword: String? = null,
    pairing: Boolean? = null, challenge: String? = null): String {
    val nonce = randomHex(16)
    val purpose = if (pairing != null) "lan-pairing-v1" else if (adminPassword == null) "lan-v1" else "lan-wifi-v1"
    val proof = sign("$purpose\n$deviceId\n$epoch\n$nonce", lanKey)
    val requestBody = JSONObject().put("nonce", nonce).put("ownershipEpoch", epoch).put("proof", proof)
    if (adminPassword != null) {
      val action = when (pairing) { true -> "start_pairing"; false -> "stop_pairing"; null -> "reveal_wifi" }
      val access = JSONObject().put("nonce", nonce).put("action", action).put("adminPassword", adminPassword)
      if (challenge != null) access.put("challenge", challenge)
      requestBody.put(if (pairing != null) "pairingAccess" else "wifiAccess", seal(access.toString(), lanKey))
    }
    val body = requestBody.toString().toByteArray(Charsets.UTF_8)
    // The socket carries an authenticated encrypted payload. Ordinary HTTP keeps the app's cleartext policy.
    val request = "POST $ownedStatusPath HTTP/1.1\r\nHost: ${endpoint.authority()}\r\n" +
      "Connection: close\r\nContent-Type: application/json\r\nContent-Length: " + body.size + "\r\n\r\n"
    val reply = endpoint.network.socketFactory.createSocket().use { socket ->
      socket.connect(InetSocketAddress(endpoint.address, endpoint.port), 2000)
      socket.soTimeout = 2500
      socket.getOutputStream().apply {
        write(request.toByteArray(Charsets.US_ASCII))
        write(body)
        flush()
      }
      readResponse(BufferedInputStream(socket.getInputStream()), pairing != null)
    }
    val clear = unseal(JSONObject(reply), lanKey)
    if (clear.optString("requestNonce") != nonce || clear.optInt("ownershipEpoch") != epoch) {
      transportError("invalid_device", "The board could not be verified on this network.")
    }
    val status = clear.optJSONObject("status") ?: transportError("invalid_payload", "The board did not return sensor readings.")
    if (status.optString("deviceId") != deviceId) transportError("invalid_device", "The board could not be verified on this network.")
    return status.toString()
  }

  private fun readResponse(stream: InputStream, pairing: Boolean): String {
    val status = readLine(stream).split(' ').getOrNull(1)?.toIntOrNull()
    if (status == 429) throw accessCooldownError()
    if (status == 403 && pairing) transportError("pairing_denied", "Check the device access password and try again.")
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
