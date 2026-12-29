// Only display sleep and the internal battery percentage leave this process.
// The browser owns the sleep assertion and closes stdin when monitoring ends.
import AppKit
import IOKit.ps

func batteryLevel() -> Int {
    guard let info = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(),
          let sources = IOPSCopyPowerSourcesList(info)?.takeRetainedValue() as? [CFTypeRef] else { return -1 }
    for source in sources {
        guard let item = IOPSGetPowerSourceDescription(info, source)?.takeUnretainedValue() as? [String:Any],
              item[kIOPSTypeKey] as? String == kIOPSInternalBatteryType,
              let current = item[kIOPSCurrentCapacityKey] as? Int,
              let max = item[kIOPSMaxCapacityKey] as? Int, max > 0 else { continue }
        return current * 100 / max
    }
    return -1
}

var asleep = CGDisplayIsAsleep(CGMainDisplayID()) != 0
func report() {
    print("\(asleep ? 1 : 0) \(batteryLevel())")
    fflush(stdout)
}
let center = NSWorkspace.shared.notificationCenter
let sleepObserver = center.addObserver(forName: NSWorkspace.screensDidSleepNotification, object: nil, queue: .main) { _ in
    asleep = true
    report()
}
let wakeObserver = center.addObserver(forName: NSWorkspace.screensDidWakeNotification, object: nil, queue: .main) { _ in
    asleep = false
    report()
}
let source = IOPSNotificationCreateRunLoopSource({ _ in report() }, nil)?.takeRetainedValue()
if let source = source { CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes) }
FileHandle.standardInput.readabilityHandler = { handle in
    if handle.availableData.isEmpty { exit(0) }
}
report()
RunLoop.main.run()
