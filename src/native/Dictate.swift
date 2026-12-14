import Foundation
import AVFoundation
import Speech

// Single utterance. Input is mono PCM16 at 16 kHz, never written to disk.
@available(macOS 26, *)
func dictate(_ data: Data, locale: Locale) async throws -> String {
    let module: any SpeechModule
    let text: Task<String, Error>
    if let language = await SpeechTranscriber.supportedLocale(equivalentTo: locale),
       await SpeechTranscriber.installedLocales.contains(language) {
        let transcriber = SpeechTranscriber(locale: language, preset: .transcription)
        module = transcriber
        text = Task {
            var result = ""
            for try await part in transcriber.results { result += String(part.text.characters) }
            return result
        }
    } else if let language = await DictationTranscriber.supportedLocale(equivalentTo: locale),
              await DictationTranscriber.installedLocales.contains(language) {
        let transcriber = DictationTranscriber(locale: language, preset: .longDictation)
        module = transcriber
        text = Task {
            var result = ""
            for try await part in transcriber.results { result += String(part.text.characters) }
            return result
        }
    } else {
        exit(3)
    }
    let format = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16000, channels: 1, interleaved: false)!
    let stream = AsyncStream<AnalyzerInput> { continuation in
        for offset in stride(from: 0, to: data.count, by: 32000) {
            let bytes = min(32000, data.count - offset)
            let frames = AVAudioFrameCount(bytes / 2)
            let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames)!
            buffer.frameLength = frames
            data.copyBytes(to: UnsafeMutableRawBufferPointer(start: buffer.int16ChannelData![0], count: bytes),
                           from: offset..<(offset + bytes))
            continuation.yield(AnalyzerInput(buffer: buffer))
        }
        continuation.finish()
    }
    let analyzer = SpeechAnalyzer(modules: [module])
    _ = try await analyzer.analyzeSequence(stream)
    try await analyzer.finalizeAndFinishThroughEndOfInput()
    return try await text.value
}

if #available(macOS 26, *), CommandLine.arguments.count == 2 {
    let data = FileHandle.standardInput.readDataToEndOfFile()
    guard !data.isEmpty, data.count % 2 == 0, data.count <= 32000 * 125 else { exit(2) }
    do {
        print(try await dictate(data, locale: Locale(identifier: CommandLine.arguments[1])))
    } catch { exit(4) }
} else { exit(3) }
