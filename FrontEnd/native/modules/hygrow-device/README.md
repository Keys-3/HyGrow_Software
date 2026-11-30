# HyGrow device module

This Expo module contains the Android and iOS implementations of Bluetooth setup,
local network discovery, and secure device credentials. Both use the same
JavaScript interface in [deviceTransport.native.ts](../../../src/services/deviceTransport.native.ts).

Expo links the module automatically. Release builds regenerate the app-level
Android and iOS projects with `expo prebuild --clean`, so keep native device
source in this module. Gradle's `build` directory and `.class` files are generated.
