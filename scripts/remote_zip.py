"""List / extract selected entries from a remote zip via HTTP Range requests (no full download)."""
import sys, io, zipfile, urllib.request, re, os

URL = "https://github.com/BeyondMissing/hua-server/releases/download/Release_20261021/hua_resources.zip"


class HttpRangeFile(io.RawIOBase):
    def __init__(self, url):
        self.orig = url
        self._resolve()
        self.pos = 0

    def _resolve(self):
        req = urllib.request.Request(self.orig, method="HEAD")
        with urllib.request.urlopen(req, timeout=30) as r:
            self.url = r.geturl()  # follow redirect (signed URL)
            self.size = int(r.headers["Content-Length"])

    def seekable(self):
        return True

    def readable(self):
        return True

    def tell(self):
        return self.pos

    def seek(self, off, whence=0):
        if whence == 0:
            self.pos = off
        elif whence == 1:
            self.pos += off
        else:
            self.pos = self.size + off
        return self.pos

    def read(self, n=-1):
        if n is None or n < 0:
            n = self.size - self.pos
        if n == 0 or self.pos >= self.size:
            return b""
        end = min(self.size, self.pos + n) - 1
        import time
        for attempt in range(8):
            try:
                req = urllib.request.Request(self.url, headers={"Range": f"bytes={self.pos}-{end}"})
                with urllib.request.urlopen(req, timeout=60) as r:
                    data = r.read()
                if len(data) == end - self.pos + 1:
                    break
            except Exception as e:  # noqa: BLE001
                print("retry", attempt, e, file=sys.stderr)
            time.sleep(1 + attempt)
            try:
                self._resolve()
            except Exception:  # noqa: BLE001
                pass
        else:
            raise IOError("range read failed")
        self.pos += len(data)
        return data

    def readinto(self, b):
        data = self.read(len(b))
        b[: len(data)] = data
        return len(data)


def main():
    mode = sys.argv[1]
    f = io.BufferedReader(HttpRangeFile(URL), buffer_size=1 << 20)
    z = zipfile.ZipFile(f)
    names = z.namelist()
    if mode == "list":
        out = sys.argv[2]
        with open(out, "w", encoding="utf-8") as fh:
            for info in z.infolist():
                fh.write(f"{info.file_size}\t{info.filename}\n")
        print("entries:", len(names))
    elif mode == "extract":
        pattern = re.compile(sys.argv[2], re.I)
        dest = sys.argv[3]
        n = 0
        for name in names:
            if pattern.search(name) and not name.endswith("/"):
                target = os.path.join(dest, name)
                if os.path.exists(target) and os.path.getsize(target) == z.getinfo(name).file_size:
                    continue
                os.makedirs(os.path.dirname(target), exist_ok=True)
                with z.open(name) as src, open(target, "wb") as dst:
                    dst.write(src.read())
                n += 1
                print("extracted", name)
        print("total", n)


if __name__ == "__main__":
    main()
