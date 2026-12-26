// Puts the pictures and caption strips together as an H.264 film that plays in every browser.
import AVFoundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

struct Item: Decodable { let at: Double; let file: String }
struct Plan: Decodable { let width, height, picture, seconds: Double; let shots, captions: [Item]; let video, poster: String; let posterAt: Double }
let plan = try JSONDecoder().decode(Plan.self, from: Data(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1])))
let w = Int(plan.width), h = Int(plan.height), fps = 30
func image(_ f: String) -> CGImage { CGImageSourceCreateImageAtIndex(CGImageSourceCreateWithURL(URL(fileURLWithPath: f) as CFURL, nil)!, 0, nil)! }

let url = URL(fileURLWithPath: plan.video)
try? FileManager.default.removeItem(at: url)
let writer = try AVAssetWriter(outputURL: url, fileType: .mp4)
writer.shouldOptimizeForNetworkUse = true
let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
  AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 900_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoMaxKeyFrameIntervalKey: 120, AVVideoExpectedSourceFrameRateKey: fps],
])
input.expectsMediaDataInRealTime = false
let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h])
writer.add(input); writer.startWriting(); writer.startSession(atSourceTime: .zero)

let strips = plan.captions.map { image($0.file) }, space = CGColorSpace(name: CGColorSpace.sRGB)!
var shot = -1, picture: CGImage?
let total = Int(plan.seconds * Double(fps)), posterFrame = Int(plan.posterAt * Double(fps))
for n in 0..<total {
  try autoreleasepool {
    let t = Double(n) / Double(fps), was = shot
    while shot + 1 < plan.shots.count && (plan.shots[shot + 1].at <= t || shot < 0) { shot += 1 }
    if shot != was { picture = image(plan.shots[shot].file) }
    let strip = strips[max(0, plan.captions.lastIndex { $0.at <= t } ?? 0)]
    var made: CVPixelBuffer?
    CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &made)
    let buffer = made!
    CVPixelBufferLockBaseAddress(buffer, [])
    let c = CGContext(data: CVPixelBufferGetBaseAddress(buffer), width: w, height: h, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buffer), space: space, bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
    c.interpolationQuality = .high
    let below = plan.height - plan.picture
    c.draw(picture!, in: CGRect(x: 0, y: below, width: plan.width, height: plan.picture))
    c.draw(strip, in: CGRect(x: 0, y: 0, width: plan.width, height: below))
    if n == posterFrame, let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: plan.poster) as CFURL, UTType.jpeg.identifier as CFString, 1, nil) { CGImageDestinationAddImage(d, c.makeImage()!, [kCGImageDestinationLossyCompressionQuality: 0.72] as CFDictionary); CGImageDestinationFinalize(d) }
    CVPixelBufferUnlockBaseAddress(buffer, [])
    while !input.isReadyForMoreMediaData { usleep(2000) }
    if !adaptor.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: CMTimeScale(fps))) { throw writer.error! }
  }
}
input.markAsFinished()
let done = DispatchSemaphore(value: 0)
writer.finishWriting { done.signal() }
done.wait()
if writer.status != .completed { throw writer.error! }
