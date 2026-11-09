import AppKit
import CoreGraphics
import Foundation

private let soundUp = 0
private let soundDown = 1
private let mute = 7
private let auxControl = 8
private let systemDefinedRaw: UInt32 = 14
private let keyDown = CGEventType.keyDown.rawValue

final class HookState {
    var menuOpen = false
    var paused = false
    var captureClosed = false
    var lastFront = ""
    let lock = NSLock()

    func holdingRotate() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return !paused && (menuOpen || captureClosed)
    }

    func isPaused() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return paused
    }

    func escapeOpen() -> Bool {
        lock.lock()
        defer { lock.unlock() }
        return menuOpen && !paused
    }
}

let state = HookState()
var tapPort: CFMachPort?

func emit(_ event: String, extra: [String: Any] = [:]) {
    var payload: [String: Any] = ["event": event]
    for (key, value) in extra {
        payload[key] = value
    }
    guard let data = try? JSONSerialization.data(withJSONObject: payload),
          let line = String(data: data, encoding: .utf8) else { return }
    print(line)
    fflush(stdout)
}

func mediaKey(_ event: CGEvent) -> (Int, Bool)? {
    guard let nsEvent = NSEvent(cgEvent: event),
          nsEvent.type == .systemDefined,
          nsEvent.subtype.rawValue == auxControl else { return nil }
    let keyCode = Int((nsEvent.data1 & 0xFFFF0000) >> 16)
    let flags = nsEvent.data1 & 0x0000FFFF
    let pressed = ((flags & 0xFF00) >> 8) == 0x0A
    return (keyCode, pressed)
}

func handleMedia(_ event: CGEvent) -> Unmanaged<CGEvent>? {
    guard let (code, pressed) = mediaKey(event), pressed else {
        return Unmanaged.passUnretained(event)
    }
    if state.isPaused() {
        return Unmanaged.passUnretained(event)
    }
    let name: String
    switch code {
    case soundUp: name = "volume-up"
    case soundDown: name = "volume-down"
    case mute: name = "volume-mute"
    default: return Unmanaged.passUnretained(event)
    }
    let swallow = name == "volume-mute" || state.holdingRotate()
    if !swallow {
        return Unmanaged.passUnretained(event)
    }
    emit(name)
    return nil
}

func handleEscape(_ event: CGEvent) -> Unmanaged<CGEvent>? {
    guard event.getIntegerValueField(.keyboardEventKeycode) == 53, state.escapeOpen() else {
        return Unmanaged.passUnretained(event)
    }
    emit("escape")
    return nil
}

func tapCallback(
    proxy: CGEventTapProxy,
    type: CGEventType,
    event: CGEvent,
    userInfo: UnsafeMutableRawPointer?
) -> Unmanaged<CGEvent>? {
    if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
        if let port = tapPort {
            CGEvent.tapEnable(tap: port, enable: true)
        }
        return Unmanaged.passUnretained(event)
    }
    if type.rawValue == systemDefinedRaw {
        return handleMedia(event)
    }
    if type == .keyDown {
        return handleEscape(event)
    }
    return Unmanaged.passUnretained(event)
}

func readCommands() {
    while let line = readLine() {
        guard let data = line.data(using: .utf8),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let cmd = json["cmd"] as? String else { continue }
        state.lock.lock()
        switch cmd {
        case "menu":
            state.menuOpen = (json["open"] as? Bool) ?? false
        case "pause":
            state.paused = true
            state.menuOpen = false
        case "resume":
            state.paused = false
            state.menuOpen = false
        case "capture":
            state.captureClosed = (json["on"] as? Bool) ?? false
        case "quit":
            state.lock.unlock()
            CFRunLoopStop(CFRunLoopGetMain())
            return
        default:
            break
        }
        state.lock.unlock()
    }
}

func watchFront() {
    let name = NSWorkspace.shared.frontmostApplication?.executableURL?.lastPathComponent ?? ""
    if name.isEmpty || name == state.lastFront { return }
    state.lastFront = name
    emit("front", extra: ["name": name, "left": 0, "top": 0, "right": 0, "bottom": 0])
}

let trusted = AXIsProcessTrustedWithOptions([kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary)
if !trusted {
    emit("error", extra: ["message": "Allow Knob mod in System Settings, Privacy & Security, Accessibility, then start it again."])
    exit(1)
}

let mask = CGEventMask((1 << systemDefinedRaw) | (1 << keyDown))
guard let tap = CGEvent.tapCreate(
    tap: .cgSessionEventTap,
    place: .headInsertEventTap,
    options: .defaultTap,
    eventsOfInterest: mask,
    callback: tapCallback,
    userInfo: nil
) else {
    emit("error", extra: ["message": "Could not install the keyboard hook. The knob is still a normal volume dial."])
    exit(1)
}

tapPort = tap
let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, tap, 0)
CFRunLoopAddSource(CFRunLoopGetMain(), source, .commonModes)
CGEvent.tapEnable(tap: tap, enable: true)
DispatchQueue.global(qos: .userInitiated).async(execute: readCommands)
Timer.scheduledTimer(withTimeInterval: 0.8, repeats: true) { _ in watchFront() }
emit("ready")
CFRunLoopRun()
CGEvent.tapEnable(tap: tap, enable: false)
