Pod::Spec.new do |s|
  s.name           = 'DriveRecorder'
  s.version        = '1.0.0'
  s.summary        = '走行中の位置情報を受信し、端末内に一時保管する'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreLocation'
  s.libraries  = 'sqlite3'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
