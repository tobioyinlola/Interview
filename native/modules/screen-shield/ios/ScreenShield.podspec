Pod::Spec.new do |s|
  s.name           = 'ScreenShield'
  s.version        = '1.0.0'
  s.summary        = 'Covers InterviewMeet while the screen is recorded, mirrored or in the app switcher'
  s.license        = 'UNLICENSED'
  s.author         = 'InterviewMeet'
  s.homepage       = 'https://github.com/tobioyinlola/Interview'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { :path => '.' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
