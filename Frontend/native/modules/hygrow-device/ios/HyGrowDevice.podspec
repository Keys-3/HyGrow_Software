Pod::Spec.new do |s|
  s.name           = 'HyGrowDevice'
  s.version        = '1.0.0'
  s.summary        = 'Native Bluetooth provisioning and local discovery for HyGrow'
  s.description    = s.summary
  s.license        = 'MIT'
  s.author         = 'HyGrow'
  s.homepage       = 'https://github.com/Keys-3/HyGrow_Software'
  s.source         = { :git => s.homepage + '.git' }
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source_files   = '**/*.swift'
  s.static_framework = true
  s.frameworks     = 'CoreBluetooth', 'CryptoKit'
  s.dependency 'ExpoModulesCore'
end
