// The newest job that Bambu Studio shows for Carl, read from its window. No clicks, no printer or account access.
// Run: swift tools/studio-job.swift
import AppKit
import CoreGraphics
import Vision

func stop(_ why: String) -> Never { print("{\"error\":\"\(why)\"}"); exit(1) }
let all = CGWindowListCopyWindowInfo([.optionAll], kCGNullWindowID) as! [[String: Any]]
// The main window carries the project name. Studio also keeps many small hidden windows.
let main = all.filter {
  let size = $0["kCGWindowBounds"] as? [String: Double] ?? [:]
  let name = $0["kCGWindowName"] as? String ?? ""
  return ($0["kCGWindowOwnerName"] as? String ?? "").contains("Bambu") && size["Width"] ?? 0 >= 1000
    && size["Height"] ?? 0 >= 600 && !name.isEmpty && !name.contains("Settings")
}.first
guard let id = main?["kCGWindowNumber"] as? Int else { stop("Bambu Studio has no window") }
let file = NSTemporaryDirectory() + "studio-job.png"
let shot = Process()
shot.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
shot.arguments = ["-x", "-o", "-l\(id)", file]
try shot.run()
shot.waitUntilExit()
defer { try? FileManager.default.removeItem(atPath: file) }
guard let image = NSImage(contentsOfFile: file)?.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
  stop("The window could not be captured")
}
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
try VNImageRequestHandler(cgImage: image).perform([request])
let lines = (request.results ?? []).compactMap { r in r.topCandidates(1).first.map { ($0.string, r.boundingBox) } }
guard let head = lines.first(where: { $0.0.contains("Printing Progress") })?.1 else {
  stop("Studio is not on Device > Status")
}
// Everything below the heading and in its column, from top to bottom.
let below = lines.filter { $0.1.maxY < head.minY && $0.1.minX >= head.minX - 0.01 && $0.1.minX < 0.66 }
  .sorted { $0.1.midY > $1.1.midY }.map { $0.0 }
let state = ["Finished", "Printing", "Paused", "Failed", "Canceled", "Idle"].first { word in below.contains { $0.contains(word) } }
// The time and weight of the job stand on the same row as its title.
let figure = #"^[-–\d.,\s]*(\d+h)?\s*(\d+min)?\s*(\d+s)?$|^[\d.,]+\s*g$|min$|^Layer"#
let title = below.first {
  $0.count > 3 && $0.rangeOfCharacter(from: .letters) != nil && $0.range(of: figure, options: .regularExpression) == nil
}
let data = try JSONSerialization.data(
  withJSONObject: ["title": title ?? "", "state": state ?? "", "lines": Array(below.prefix(8))], options: [.sortedKeys])
print(String(data: data, encoding: .utf8)!)
