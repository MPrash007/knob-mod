import base64
import os
import sys

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("GdkPixbuf", "2.0")
from gi.repository import GdkPixbuf, GLib, Gtk


def load_icon(desktop_file):
    entry = GLib.KeyFile()
    entry.load_from_file(desktop_file, GLib.KeyFileFlags.NONE)
    icon = entry.get_string("Desktop Entry", "Icon")
    if os.path.isabs(icon):
        return GdkPixbuf.Pixbuf.new_from_file_at_scale(icon, 64, 64, True)
    if not icon or not Gtk.init_check()[0]:
        return None

    theme = Gtk.IconTheme.get_default()
    info = theme.lookup_icon(icon, 64, Gtk.IconLookupFlags.FORCE_SIZE)
    return info.load_icon() if info else None


if __name__ == "__main__":
    try:
        image = load_icon(sys.argv[1])
        if image is not None:
            ok, png = image.save_to_bufferv("png", [], [])
            if ok:
                sys.stdout.write(base64.b64encode(png).decode("ascii"))
    except GLib.Error:
        pass
