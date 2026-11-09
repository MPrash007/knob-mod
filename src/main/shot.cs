using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;

static class Shot {
    static int Main(string[] args) {
        if (args.Length < 4) return 2;
        var x = int.Parse(args[0]);
        var y = int.Parse(args[1]);
        var w = int.Parse(args[2]);
        var h = int.Parse(args[3]);
        if (w < 1 || h < 1 || w > 2000 || h > 2000) return 2;
        using (var bmp = new Bitmap(w, h)) {
            using (var g = Graphics.FromImage(bmp)) {
                g.CopyFromScreen(x, y, 0, 0, new Size(w, h), CopyPixelOperation.SourceCopy);
            }
            using (var ms = new MemoryStream()) {
                bmp.Save(ms, ImageFormat.Png);
                Console.Out.Write("data:image/png;base64," + Convert.ToBase64String(ms.ToArray()));
            }
        }
        return 0;
    }
}
