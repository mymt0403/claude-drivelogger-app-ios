Pod::Spec.new do |s|
  s.name           = 'SegmentedControl'
  s.version        = '1.0.0'
  s.summary        = 'iOS 標準の、横に並べて1つを選ぶ部品'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
