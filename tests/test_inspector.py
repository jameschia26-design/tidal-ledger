import io
import random
import struct
import unittest
import zipfile
from unittest.mock import patch

import inspector


def archive(entries, compression=zipfile.ZIP_STORED):
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", compression=compression) as z:
        for name, content in entries:
            z.writestr(name, content)
    return data.getvalue()


class InspectorTests(unittest.TestCase):
    def test_evidence_and_categories_no_records(self):
        result = inspector.inspect(
            archive(
                [
                    ("Details.ini", b"DDFVersion=17.0.00.0724\n"),
                    ("secret.dat", b"private record"),
                    ("FILE.DDF", b"schema"),
                ]
            )
        )
        self.assertEqual(result["version"], "17.0.00.0724")
        self.assertEqual(
            result["categories"], {"Backup metadata": 1, "Data files": 1, "Schema files": 1}
        )
        self.assertNotIn("private", str(result))
        self.assertNotIn("secret", str(result))

    def test_paths_and_duplicates(self):
        for names in [("../x",), ("/x",), ("C:/x",), ("a\\b",), ("a//b",), ("A.dat", "a.DAT")]:
            with self.subTest(names=names), self.assertRaises(ValueError):
                inspector.inspect(archive([(n, b"x") for n in names]))

    def test_encrypted(self):
        data = bytearray(archive([("x", b"a")]))
        central = data.index(b"PK\x01\x02")
        struct.pack_into("<H", data, central + 8, 1)
        with self.assertRaisesRegex(ValueError, "Encrypted"):
            inspector.inspect(data)

    def test_limits_and_invalid(self):
        with patch.object(inspector, "MAX_UPLOAD", 2), self.assertRaises(ValueError):
            inspector.inspect(b"123")
        with patch.object(inspector, "MAX_MEMBERS", 0), self.assertRaises(ValueError):
            inspector.inspect(archive([("x", b"a")]))
        with patch.object(inspector, "MAX_TOTAL", 1), self.assertRaises(ValueError):
            inspector.inspect(archive([("x", b"aa")]))
        with patch.object(inspector, "MAX_RATIO", 2), self.assertRaises(ValueError):
            inspector.inspect(archive([("x", b"0" * 100000)], zipfile.ZIP_DEFLATED))
        with self.assertRaises(ValueError):
            inspector.inspect(b"not a zip")

    def test_directory_checked_before_zipfile(self):
        data = bytearray(archive([(str(i), b"") for i in range(8)]))
        eocd = data.rindex(b"PK\x05\x06")
        # A forged low count must not hide actual central directory records.
        struct.pack_into("<HH", data, eocd + 8, 1, 1)
        with (
            patch.object(inspector, "MAX_MEMBERS", 7),
            patch.object(inspector.zipfile, "ZipFile", side_effect=AssertionError("constructed")),
        ):
            with self.assertRaisesRegex(ValueError, "Too many"):
                inspector.inspect(data)
        with (
            patch.object(inspector, "MAX_DIRECTORY", 20),
            patch.object(inspector.zipfile, "ZipFile", side_effect=AssertionError("constructed")),
        ):
            with self.assertRaisesRegex(ValueError, "directory exceeds"):
                inspector.inspect(data)
        # A variable-length field cannot extend beyond the declared directory.
        bad = bytearray(data)
        central = bad.index(b"PK\x01\x02")
        struct.pack_into("<H", bad, central + 28, 65535)
        with patch.object(inspector.zipfile, "ZipFile", side_effect=AssertionError("constructed")):
            with self.assertRaises(ValueError):
                inspector.inspect(bad)

    def test_zip64_forged_count(self):
        data = bytearray(archive([(str(i), b"") for i in range(8)]))
        eocd = data.rindex(b"PK\x05\x06")
        size, offset = struct.unpack_from("<II", data, eocd + 12)
        record = struct.pack("<4sQHHIIQQQQ", b"PK\x06\x06", 44, 45, 45, 0, 0, 1, 1, size, offset)
        locator = struct.pack("<4sIQI", b"PK\x06\x07", 0, eocd, 1)
        data[eocd:eocd] = record + locator
        with (
            patch.object(inspector, "MAX_MEMBERS", 7),
            patch.object(inspector.zipfile, "ZipFile", side_effect=AssertionError("constructed")),
        ):
            with self.assertRaisesRegex(ValueError, "Too many"):
                inspector.inspect(data)
        self.assertEqual(inspector.inspect(data)["memberCount"], 8)

    def test_prepended_standard_and_zip64_directories(self):
        data = archive([("secret.dat", b"private record"), ("FILE.DDF", b"schema")])
        eocd = data.rindex(b"PK\x05\x06")
        size, offset = struct.unpack_from("<II", data, eocd + 12)
        record = struct.pack("<4sQHHIIQQQQ", b"PK\x06\x06", 44, 45, 45, 0, 0, 2, 2, size, offset)
        locator = struct.pack("<4sIQI", b"PK\x06\x07", 0, eocd, 1)
        zip64 = data[:eocd] + record + locator + data[eocd:]
        for candidate in (data, zip64):
            with self.subTest(zip64=candidate is zip64):
                result = inspector.inspect(b"prepended data" + candidate)
                self.assertEqual(result["memberCount"], 2)
                self.assertEqual(result["categories"], {"Data files": 1, "Schema files": 1})
                self.assertNotIn("secret", str(result))
                self.assertNotIn("private", str(result))
                with (
                    patch.object(inspector, "MAX_MEMBERS", 1),
                    patch.object(
                        inspector.zipfile, "ZipFile", side_effect=AssertionError("constructed")
                    ),
                ):
                    with self.assertRaisesRegex(ValueError, "Too many"):
                        inspector.inspect(b"prepended data" + candidate)

    def test_malformed_directory_preflight(self):
        data = archive([("secret.dat", b"private record")])
        eocd = data.rindex(b"PK\x05\x06")
        central = data.index(b"PK\x01\x02")
        cases: list[bytes | bytearray] = [b"", data[: eocd + 10], data + b"PK\x05\x06"]
        # A second EOCD signature inside a comment is ambiguous to zipfile.
        cases.append(data[:-2] + struct.pack("<H", 8) + b"PK\x05\x06xxxx")
        for offset, value in ((eocd + 12, 0xFFFFFFFF), (central, 0)):
            bad = bytearray(data)
            struct.pack_into("<I", bad, offset, value)
            cases.append(bad)
        bad = bytearray(data)
        struct.pack_into("<H", bad, central + 30, 65535)  # Extra field exceeds directory.
        cases.append(bad)
        for candidate in cases:
            with self.subTest(candidate=bytes(candidate)[-30:]):
                with patch.object(
                    inspector.zipfile, "ZipFile", side_effect=AssertionError("constructed")
                ):
                    with self.assertRaises(ValueError) as caught:
                        inspector.inspect(candidate)
                self.assertNotIn("private record", str(caught.exception))
                self.assertNotIn("secret.dat", str(caught.exception))

    def test_mutated_zip_preflight(self):
        rng = random.Random(0x5A17)
        data = archive([("a.dat", b"abc"), ("b.ddf", b"def")])
        eocd = data.rindex(b"PK\x05\x06")
        size, offset = struct.unpack_from("<II", data, eocd + 12)
        record = struct.pack("<4sQHHIIQQQQ", b"PK\x06\x06", 44, 45, 45, 0, 0, 2, 2, size, offset)
        locator = struct.pack("<4sIQI", b"PK\x06\x07", 0, eocd, 1)
        seeds = (data, data[:eocd] + record + locator + data[eocd:])
        for i in range(1000):
            candidate = bytearray(rng.choice(seeds))
            for _ in range(rng.randint(1, 5)):
                pos = rng.randrange(len(candidate))
                candidate[pos] = rng.randrange(256)
            if rng.randrange(4) == 0:
                del candidate[rng.randrange(len(candidate)) :]
            with self.subTest(case=i):
                try:
                    result = inspector.inspect(candidate)
                except ValueError:
                    continue
                self.assertIsInstance(result, dict)

    def test_ambiguous_metadata_and_corruption(self):
        with self.assertRaises(ValueError):
            inspector.inspect(archive([("a/Details.ini", b""), ("b/Details.ini", b"")]))
        data = bytearray(archive([("x", b"abc")]))
        offset = data.index(b"abc")
        data[offset] ^= 1
        with self.assertRaises(ValueError):
            inspector.inspect(data)
        result = inspector.inspect(archive([("Details.ini", b"DDFVersion=1.2\nDDFVersion=3.4\n")]))
        self.assertIsNone(result["version"])


class HttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import threading

        cls.server = inspector.InspectorServer(("127.0.0.1", 0), inspector.Handler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def request(self, body):
        import http.client

        host = f"127.0.0.1:{self.server.server_port}"
        conn = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        try:
            conn.request(
                "POST",
                "/inspect",
                body,
                {
                    "Host": host,
                    "Origin": f"http://{host}",
                    "Content-Type": "application/octet-stream",
                },
            )
            response = conn.getresponse()
            return response.status, response.read()
        finally:
            conn.close()

    def test_host_origin_and_malformed_get(self):
        import http.client

        host = f"127.0.0.1:{self.server.server_port}"
        for method, target, headers, expected in [
            ("GET", "/", {"Host": "evil.example"}, 403),
            ("GET", "http://[invalid/", {"Host": host}, 400),
            (
                "POST",
                "/inspect",
                {
                    "Host": host,
                    "Origin": "http://evil.example",
                    "Content-Type": "application/octet-stream",
                },
                403,
            ),
        ]:
            with self.subTest(target=target):
                conn = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
                try:
                    conn.request(method, target, headers=headers)
                    response = conn.getresponse()
                    self.assertEqual(response.status, expected)
                    response.read()
                finally:
                    conn.close()

    def test_slow_headers_and_upload_expire(self):
        import socket
        import time

        host = f"127.0.0.1:{self.server.server_port}"
        for upload in (False, True):
            with (
                self.subTest(upload=upload),
                patch.object(inspector, "HEADER_DEADLINE", 0.3),
                patch.object(inspector, "UPLOAD_DEADLINE", 0.3),
            ):
                with socket.create_connection(
                    ("127.0.0.1", self.server.server_port), timeout=2
                ) as conn:
                    conn.settimeout(2)
                    if upload:
                        conn.sendall(
                            (
                                f"POST /inspect HTTP/1.1\r\nHost: {host}\r\n"
                                f"Origin: http://{host}\r\nContent-Type: application/octet-stream\r\n"
                                "Content-Length: 100\r\n\r\n"
                            ).encode()
                        )
                    else:
                        conn.sendall(b"GET / HTTP/1.1\r\nHost: ")
                    # Keep sending faster than deadline: idle timeout alone cannot pass.
                    end = time.monotonic() + 0.7
                    while time.monotonic() < end:
                        try:
                            conn.sendall(b"x")
                        except OSError:
                            break
                        time.sleep(0.04)
                    try:
                        self.assertEqual(conn.recv(1024), b"")
                    except ConnectionResetError:
                        pass

    def test_connection_limit_before_handler_spawn(self):
        import socket
        import threading

        entered, release = threading.Event(), threading.Event()
        original = inspector.Handler.handle

        def blocked(handler):
            entered.set()
            release.wait(3)
            original(handler)

        with (
            patch.object(inspector, "MAX_CONNECTIONS", 1),
            patch.object(inspector.Handler, "handle", blocked),
        ):
            server = inspector.InspectorServer(("127.0.0.1", 0), inspector.Handler)
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with socket.create_connection(server.server_address, timeout=2) as first:
                    self.assertTrue(entered.wait(2))
                    with socket.create_connection(server.server_address, timeout=2) as second:
                        second.settimeout(2)
                        self.assertEqual(second.recv(1), b"")
                    release.set()
            finally:
                release.set()
                server.shutdown()
                server.server_close()
                thread.join()

    def test_corrupt_deflate_and_directories(self):
        data = bytearray(archive([("x", b"hello")], zipfile.ZIP_DEFLATED))
        data[31] = 0xFF  # Invalid deflate block type.
        self.assertEqual(self.request(data)[0], 400)
        self.assertEqual(self.request(archive([("dir/", b"data")]))[0], 400)
        self.assertEqual(self.request(archive([("dir/", b"")], zipfile.ZIP_DEFLATED))[0], 400)
        data = bytearray(archive([("dir/", b"")]))
        central = data.index(b"PK\x01\x02")
        struct.pack_into("<I", data, central + 16, 1)  # Bad directory CRC.
        self.assertEqual(self.request(data)[0], 400)
        self.assertEqual(self.request(archive([("dir/", b"")]))[0], 200)

    def test_bad_directory_response_does_not_leak_or_hold_slot(self):
        data = archive([("secret.dat", b"private record")])
        malformed = data[:-2] + struct.pack("<H", 8) + b"PK\x05\x06xxxx"
        status, body = self.request(malformed)
        self.assertEqual(status, 400)
        self.assertNotIn(b"secret.dat", body)
        self.assertNotIn(b"private record", body)
        status, body = self.request(b"prefix" + data)
        self.assertEqual(status, 200)
        self.assertNotIn(b"secret.dat", body)
        self.assertNotIn(b"private record", body)

    def test_busy_before_upload_read_and_releases_slot(self):
        import http.client
        import threading

        entered, release = threading.Event(), threading.Event()
        original = inspector.inspect

        def slow(data):
            entered.set()
            if not release.wait(3):
                raise AssertionError("inspection not released")
            return original(data)

        results = []
        with patch.object(inspector, "inspect", side_effect=slow):
            thread = threading.Thread(
                target=lambda: results.append(self.request(archive([("x", b"")])))
            )
            thread.start()
            try:
                self.assertTrue(entered.wait(3))
                host = f"127.0.0.1:{self.server.server_port}"
                conn = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
                try:
                    conn.putrequest("POST", "/inspect", skip_host=True)
                    for key, value in {
                        "Host": host,
                        "Origin": f"http://{host}",
                        "Content-Type": "application/octet-stream",
                        "Content-Length": "1000000",
                    }.items():
                        conn.putheader(key, value)
                    conn.endheaders()  # Deliberately send no body.
                    response = conn.getresponse()
                    self.assertEqual(response.status, 503)
                    response.read()
                finally:
                    conn.close()
            finally:
                release.set()
                thread.join(3)
        self.assertEqual(results[0][0], 200)
        self.assertEqual(self.request(archive([("x", b"")]))[0], 200)


if __name__ == "__main__":
    unittest.main()
