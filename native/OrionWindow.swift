// Read only the ordered addresses of the front browser window in the
// foremost running Orion instance. Never activate Orion or evaluate page code.
import AppKit
import Carbon

typealias D = NSAppleEventDescriptor
func code(_ s: String) -> UInt32 { s.utf8.reduce(UInt32(0)) { ($0 << 8) | UInt32($1) } }
func ref(_ want: String, _ container: D, _ form: String, _ data: D) -> D {
  let item = D.record()
  item.setDescriptor(D(typeCode: code(want)), forKeyword: code("want"))
  item.setDescriptor(container, forKeyword: code("from"))
  item.setDescriptor(D(enumCode: code(form)), forKeyword: code("form"))
  item.setDescriptor(data, forKeyword: code("seld"))
  return item.coerce(toDescriptorType: code("obj "))!
}
enum Failure: Error {
  case event(Int32)
  case noResult
}
func request(_ pid: pid_t, _ obj: D, count: String? = nil) throws -> D {
  let msg = D(
    eventClass: code("core"), eventID: code(count == nil ? "getd" : "cnte"),
    targetDescriptor: D(processIdentifier: pid), returnID: Int16(kAutoGenerateReturnID),
    transactionID: 0)
  msg.setParam(obj, forKeyword: code("----"))
  if let kind = count { msg.setParam(D(typeCode: code(kind)), forKeyword: code("kocl")) }
  let reply = try msg.sendEvent(options: [.waitForReply, .neverInteract], timeout: 12)
  if let n = reply.paramDescriptor(forKeyword: code("errn"))?.int32Value, n != 0 {
    throw Failure.event(n)
  }
  guard let result = reply.paramDescriptor(forKeyword: code("----")) else { throw Failure.noResult }
  return result
}

func finish(_ object: [String: Any]) -> Never {
  guard let data = try? JSONSerialization.data(withJSONObject: object) else { exit(1) }
  FileHandle.standardOutput.write(data)
  exit(0)
}
func frontOrion() -> (pid_t, Int)? {
  let rows =
    CGWindowListCopyWindowInfo([.optionAll, .excludeDesktopElements], kCGNullWindowID)
    as? [[String: Any]] ?? []
  var apps = [pid_t]()
  for row in rows {
    guard row[kCGWindowLayer as String] as? Int == 0,
      let pid = row[kCGWindowOwnerPID as String] as? pid_t, !apps.contains(pid),
      row[kCGWindowOwnerName as String] as? String == "Orion",
      let bounds = row[kCGWindowBounds as String] as? [String: Double],
      (bounds["Width"] ?? 0) > 300, (bounds["Height"] ?? 0) > 200,
      NSRunningApplication(processIdentifier: pid)?.bundleIdentifier == "com.kagi.kagimacOS"
    else { continue }
    apps.append(pid)
  }
  guard let first = apps.first else { return nil }
  return (first, apps.count)
}

guard let (pid, instances) = frontOrion() else { finish(["error": "closed"]) }
if CommandLine.arguments.contains("--check") { finish(["instances": instances]) }
let target = D(processIdentifier: pid)
guard
  AEDeterminePermissionToAutomateTarget(target.aeDesc, kAECoreSuite, typeWildCard, true) == noErr
else {
  finish(["error": "permission"])
}
guard frontOrion()?.0 == pid else { finish(["error": "changed"]) }
do {
  let win = ref("cwin", D.null(), "indx", D(int32: 1))
  let tabs = try request(pid, win, count: "bTab").int32Value
  guard tabs > 0 else { finish(["error": "empty"]) }
  guard tabs <= 500 else { finish(["error": "large"]) }
  let ordinal = D(descriptorType: code("abso"), data: D(enumCode: code("all ")).data)!
  let all = ref("bTab", win, "indx", ordinal)
  let urls = try request(pid, ref("prop", all, "prop", D(typeCode: code("pURL"))))
  var addresses = [String]()
  for j in 0..<urls.numberOfItems {
    let s = urls.atIndex(j + 1)?.stringValue ?? ""
    addresses.append(s.utf8.count <= 8192 ? s : "")
  }
  guard !addresses.isEmpty else { finish(["error": "empty"]) }
  finish(["instances": instances, "urls": addresses])
} catch Failure.event(let n) {
  finish(["error": n == -1743 ? "permission" : "unavailable"])
} catch { finish(["error": "unavailable"]) }
