import json
import os
from contextlib import ExitStack, closing
from pathlib import Path
from select import select


def emit(event, **details):
    print(json.dumps({"event": event, **details}), flush=True)


def device_paths():
    configured = os.environ.get("KNOB_MOD_DEVICES")
    if configured:
        return list(dict.fromkeys(Path(name).resolve(strict=True) for name in configured.split(os.pathsep)))

    directory = Path("/dev/input/by-id")
    paths = [
        directory / f"usb-Tecware_Alloy_75_Kreo_Hive_75-{suffix}"
        for suffix in ("event-kbd", "event-if01")
    ]
    return [path for path in paths if path.exists()]


def run():
    try:
        from evdev import InputDevice, UInput, ecodes as codes
    except ImportError:
        raise RuntimeError("Install python3-evdev to enable the Linux knob hook.") from None

    media = {
        codes.KEY_MUTE: "volume-mute",
        codes.KEY_VOLUMEUP: "volume-up",
        codes.KEY_VOLUMEDOWN: "volume-down",
    }
    devices = device_paths()
    if not devices:
        raise RuntimeError("No Kreo Hive 75 found. For other keyboards, set KNOB_MOD_DEVICES to the knob's evdev paths.")

    with ExitStack() as resources:
        inputs = {}
        outputs = {}
        available = set()
        switch_output = None
        switch_device = None
        switch_keys = {codes.KEY_LEFTALT, codes.KEY_LEFTSHIFT, codes.KEY_TAB, codes.KEY_ESC}
        for path in devices:
            if not os.access(path, os.R_OK | os.W_OK):
                raise RuntimeError(f"Cannot read and write {path}. Install the input permissions in README.md.")
            device = resources.enter_context(closing(InputDevice(str(path))))
            keys = set(device.capabilities().get(codes.EV_KEY, []))
            if not keys.intersection(media):
                raise RuntimeError(f"{path} does not advertise any volume keys.")
            available.update(keys)
            inputs[device.fd] = device
            if switch_device is None and switch_keys.issubset(keys):
                switch_device = device

        if not available.issuperset(media):
            raise RuntimeError("The chosen input devices must provide volume up, volume down, and mute.")
        if not os.access("/dev/uinput", os.R_OK | os.W_OK):
            raise RuntimeError("Cannot read and write /dev/uinput. Install the input permissions in README.md.")

        for device in inputs.values():
            info = device.info
            output = resources.enter_context(UInput.from_device(
                device, name=f"Knob Mod: {device.name}", vendor=info.vendor,
                product=info.product, version=info.version, bustype=info.bustype,
                input_props=device.input_props(),
            ))
            outputs[output.fd] = (device, output)
            if device is switch_device:
                switch_output = output

        # Only take exclusive control after every virtual replacement exists.
        for device in inputs.values():
            resources.enter_context(device.grab_context())
            # GNOME already received the events queued before the grab.
            try:
                while True:
                    for _ in device.read():
                        pass
            except BlockingIOError:
                pass
            if device.active_keys():
                raise RuntimeError("Release all keys on the knob keyboard and restart Knob Mod.")

        emit("log", message="Linux knob devices: " + ", ".join(map(str, devices)))
        if switch_output is None:
            emit("log", message="Ctrl+knob needs the keyboard interface that provides Alt, Shift, Tab and Escape.")
        emit("ready")
        switcher = Switcher({device.fd: output for device, output in outputs.values()}, switch_output, codes)
        resources.callback(switcher.finish, True)
        relay(inputs, outputs, media, codes, switcher)


class Switcher:
    def __init__(self, virtual, output, codes):
        self.virtual = virtual
        self.output = output
        self.codes = codes
        self.held_ctrl = set()
        self.held_other = set()
        self.ctrl = {codes.KEY_LEFTCTRL, codes.KEY_RIGHTCTRL}
        self.other = {
            codes.KEY_LEFTALT, codes.KEY_RIGHTALT, codes.KEY_LEFTSHIFT, codes.KEY_RIGHTSHIFT,
            codes.KEY_LEFTMETA, codes.KEY_RIGHTMETA,
        }
        self.active = False

    def send(self, output, key, value):
        output.write(self.codes.EV_KEY, key, value)
        output.syn()

    def tap(self, key):
        self.send(self.output, key, 1)
        self.send(self.output, key, 0)

    def modifier(self, key, value):
        _, code = key
        if code not in self.ctrl and code not in self.other:
            return False
        held = self.held_ctrl if code in self.ctrl else self.held_other
        if value == 1:
            held.add(key)
        elif value == 0:
            held.discard(key)
        if not self.active:
            return False
        if code in self.other:
            self.finish(True)
            return False
        if not self.held_ctrl:
            self.finish(False)
        return True

    def turn(self, backward):
        if self.output is None or not self.held_ctrl or self.held_other:
            return False
        if not self.active:
            self.active = True
            emit("switch-start")
            # GNOME must see Alt+Tab without Ctrl still held.
            for fd, key in self.held_ctrl:
                self.send(self.virtual[fd], key, 0)
            self.send(self.output, self.codes.KEY_LEFTALT, 1)
        if backward:
            self.send(self.output, self.codes.KEY_LEFTSHIFT, 1)
        self.tap(self.codes.KEY_TAB)
        if backward:
            self.send(self.output, self.codes.KEY_LEFTSHIFT, 0)
        return True

    def finish(self, cancel):
        if not self.active:
            return
        self.active = False
        if cancel:
            self.tap(self.codes.KEY_ESC)
        self.send(self.output, self.codes.KEY_LEFTALT, 0)
        for fd, key in self.held_ctrl:
            self.send(self.virtual[fd], key, 1)


def relay(inputs, outputs, media, codes, switcher):
    virtual = {device.fd: output for device, output in outputs.values()}
    swallowed = set()
    paused = False
    menu_open = False
    bindings = {}
    pending = b""

    while True:
        readable, _, _ = select([0, *inputs, *outputs], [], [])
        if 0 in readable:
            readable.remove(0)
            chunk = os.read(0, 4096)
            if not chunk:
                return
            pending += chunk
            while b"\n" in pending:
                line, pending = pending.split(b"\n", 1)
                command = json.loads(line)
                match command["cmd"]:
                    case "menu":
                        menu_open = command["open"]
                    case "capture":
                        bindings = command.get("bindings", {})
                    case "pause":
                        paused = True
                        switcher.finish(True)
                    case "resume":
                        paused = False

        for fd in readable:
            if fd in outputs:
                device, output = outputs[fd]
                for event in output.read():
                    if event.type == codes.EV_LED:
                        device.set_led(event.code, event.value)
                continue

            for event in inputs[fd].read():
                if event.type == codes.EV_SYN and event.code == codes.SYN_DROPPED:
                    raise RuntimeError("Linux input events were lost. Restart Knob Mod to reconnect.")
                if event.type == codes.EV_KEY:
                    key = (fd, event.code)
                    if switcher.modifier(key, event.value):
                        continue
                    if key in swallowed:
                        if event.value == 0:
                            swallowed.remove(key)
                        continue
                    action = media.get(event.code)
                    if event.value == 1 and not paused:
                        if action in ("volume-up", "volume-down") and switcher.turn(action == "volume-down"):
                            swallowed.add(key)
                            continue
                        if switcher.active and event.code == codes.KEY_ESC:
                            switcher.finish(True)
                            swallowed.add(key)
                            continue
                    escape = event.code == codes.KEY_ESC and menu_open
                    mode = "open" if menu_open else "closed"
                    if event.value == 1 and not paused and (escape or action in bindings.get(mode, [])):
                        swallowed.add(key)
                        emit("escape" if escape else action)
                        continue
                virtual[fd].write_event(event)


if __name__ == "__main__":
    try:
        run()
    except Exception as error:
        emit("error", message=f"Linux knob hook: {error}")
        raise SystemExit(1) from None
