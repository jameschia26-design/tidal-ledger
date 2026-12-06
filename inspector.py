"""Local-only PTB inspector. Never extracts archive members to disk."""
import collections
import io
import json
import re
import socket
import stat
import struct
import threading
import zipfile
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

MAX_UPLOAD = 100 * 1024 * 1024
MAX_MEMBERS = 2000
MAX_DIRECTORY = 16 * 1024 * 1024
MAX_MEMBER = 100 * 1024 * 1024
MAX_TOTAL = 500 * 1024 * 1024
# Small, sparse legacy DAT files can exceed 200:1; absolute size limits still apply.
MAX_RATIO = 1000
MAX_DETAILS = 64 * 1024
MAX_CONNECTIONS = 8
HEADER_DEADLINE = 15
UPLOAD_DEADLINE = 15
# Limit simultaneous upload buffers and decompression work.
INSPECTION_SLOTS = threading.BoundedSemaphore(1)


def _check_directory(data):
    # Use the same EOCD/ZIP64 interpretation as ZipFile, but count actual records
    # before it allocates ZipInfo objects. Never trust the declared entry count.
    end = zipfile._EndRecData(io.BytesIO(data))
    if not end:
        raise ValueError('Invalid or unsupported ZIP archive')
    size = end[zipfile._ECD_SIZE]
    start = end[zipfile._ECD_LOCATION] - size
    if size > MAX_DIRECTORY:
        raise ValueError('Archive directory exceeds limit')
    if start < 0 or start + size > len(data):
        raise ValueError('Invalid archive directory')
    pos, count, finish = start, 0, start + size
    while pos < finish:
        if finish - pos < zipfile.sizeCentralDir:
            raise ValueError('Invalid archive directory')
        entry = struct.unpack_from(zipfile.structCentralDir, data, pos)
        if entry[zipfile._CD_SIGNATURE] != zipfile.stringCentralDir:
            raise ValueError('Invalid archive directory')
        pos += (zipfile.sizeCentralDir + entry[zipfile._CD_FILENAME_LENGTH] +
                entry[zipfile._CD_EXTRA_FIELD_LENGTH] + entry[zipfile._CD_COMMENT_LENGTH])
        if pos > finish:
            raise ValueError('Invalid archive directory')
        count += 1
        if count > MAX_MEMBERS:
            raise ValueError('Too many archive members')


def inspect(data):
    if len(data) > MAX_UPLOAD:
        raise ValueError('Backup exceeds upload limit')
    data = bytes(data)  # Keep validation and ZipFile on the same immutable bytes.
    try:
        _check_directory(data)
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            members = archive.infolist()
            if len(members) > MAX_MEMBERS:
                raise ValueError('Too many archive members')
            seen, categories, total, details = set(), collections.Counter(), 0, None
            for item in members:
                name = item.filename
                parts = name.rstrip('/').split('/')
                if (not name or '\\' in name or name.startswith('/') or
                    any(p in ('', '.', '..') for p in parts) or
                    any(ord(c) < 32 or ord(c) == 127 for c in name) or
                    ':' in name or '\x00' in item.orig_filename):
                    raise ValueError('Unsafe archive path')
                key = name.rstrip('/').casefold()
                if key in seen:
                    raise ValueError('Duplicate archive path')
                seen.add(key)
                mode = item.external_attr >> 16
                if item.create_system == 3 and stat.S_IFMT(mode) not in (0, stat.S_IFREG, stat.S_IFDIR):
                    raise ValueError('Unsupported archive member type')
                if item.flag_bits & 0x41:
                    raise ValueError('Encrypted archive members are not supported')
                if item.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
                    raise ValueError('Unsupported compression method')
                total += item.file_size
                if (item.file_size > MAX_MEMBER or total > MAX_TOTAL or
                    item.file_size > MAX_RATIO * max(item.compress_size, 1)):
                    raise ValueError('Archive expansion limit exceeded')
                if item.is_dir():
                    # ZIP readers may hide payload when the declared size is zero.
                    if item.file_size or item.compress_size:
                        raise ValueError('Directory entry contains data or compressed bytes')
                    categories['Directories'] += 1
                    continue
                base = parts[-1].lower()
                category = ('Data files' if base.endswith('.dat') else
                            'Schema files' if base.endswith('.ddf') else
                            'Backup metadata' if base == 'details.ini' else 'Other files')
                categories[category] += 1
                if base == 'details.ini':
                    if details is not None or item.file_size > MAX_DETAILS:
                        raise ValueError('Ambiguous or oversized backup metadata')
                    details = item
            # Stream every member to enforce actual expansion and CRC without retaining records.
            actual_total = 0
            version = None
            for item in members:
                actual = 0
                metadata = bytearray()
                with archive.open(item) as stream:
                    while chunk := stream.read(65536):
                        actual += len(chunk)
                        actual_total += len(chunk)
                        if actual > MAX_MEMBER or actual_total > MAX_TOTAL or actual > item.file_size:
                            raise ValueError('Archive expansion limit exceeded')
                        if item is details:
                            metadata.extend(chunk)
                if actual != item.file_size:
                    raise ValueError('Archive member size mismatch')
                if item is details:
                    text = metadata.decode('utf-8-sig', errors='replace')
                    matches = re.findall(r'(?im)^\s*DDFVersion\s*=\s*([0-9]+(?:\.[0-9]+){1,5})\s*$', text)
                    if len(matches) == 1:
                        version = matches[0]
            return {'memberCount': len(members), 'categories': dict(categories),
                    'version': version, 'versionEvidence': 'Details.ini: DDFVersion' if version else None}
    except (zipfile.BadZipFile, zipfile.LargeZipFile, EOFError, RuntimeError, NotImplementedError, OSError, UnicodeError, zlib.error) as exc:
        raise ValueError('Invalid or unsupported ZIP archive') from exc


class InspectorServer(ThreadingHTTPServer):
    def __init__(self, *args, **kwargs):
        self.connection_slots = threading.BoundedSemaphore(MAX_CONNECTIONS)
        super().__init__(*args, **kwargs)

    def process_request(self, request, client_address):
        if not self.connection_slots.acquire(blocking=False):
            self.shutdown_request(request)
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.connection_slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.connection_slots.release()


def _expire(connection):
    try:
        connection.shutdown(socket.SHUT_RDWR)
    except OSError:
        pass


class Handler(BaseHTTPRequestHandler):
    def handle_one_request(self):
        # A timer, rather than a socket idle timeout, also stops byte trickles.
        self.header_timer = threading.Timer(HEADER_DEADLINE, _expire, (self.connection,))
        self.header_timer.daemon = True
        self.header_timer.start()
        try:
            super().handle_one_request()
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        finally:
            self.header_timer.cancel()

    def parse_request(self):
        try:
            return super().parse_request()
        finally:
            self.header_timer.cancel()

    def do_POST(self):
        host = self.headers.get('Host', '')
        if (host != f'127.0.0.1:{self.server.server_port}' or
            self.headers.get('Origin') != f'http://{host}' or self.path != '/inspect' or
            self.headers.get('Content-Type') != 'application/octet-stream' or
            self.headers.get('Transfer-Encoding')):
            self.send_error(403)
            return
        try:
            lengths = self.headers.get_all('Content-Length', [])
            if len(lengths) != 1 or not lengths[0].isdigit():
                raise ValueError('Invalid upload length')
            length = int(lengths[0])
            if length > MAX_UPLOAD:
                raise ValueError('Backup exceeds upload limit')
            if not INSPECTION_SLOTS.acquire(blocking=False):
                self.close_connection = True
                self.send_error(503, 'Inspector busy')
                return
            try:
                timer = threading.Timer(UPLOAD_DEADLINE, _expire, (self.connection,))
                timer.daemon = True
                timer.start()
                try:
                    data = self.rfile.read(length)
                finally:
                    timer.cancel()
                if len(data) != length:
                    raise ValueError('Incomplete upload')
                result = inspect(data)
                status = 200
            finally:
                INSPECTION_SLOTS.release()
        except (ValueError, TimeoutError) as exc:
            result, status = {'error': str(exc)}, 400
        body = json.dumps(result).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        host = self.headers.get('Host', '')
        if host != f'127.0.0.1:{self.server.server_port}':
            self.send_error(403)
            return
        try:
            path = urlsplit(self.path).path
            if '\x00' in path:
                raise ValueError('Invalid path')
        except ValueError:
            self.send_error(400)
            return
        root = Path(__file__).resolve().parent / 'dist'
        target = (root / path.lstrip('/')).resolve() if path != '/' else root / 'index.html'
        if not target.is_relative_to(root) or not target.is_file():
            self.send_error(404)
            return
        body = target.read_bytes()
        self.send_response(200)
        self.send_header('Content-Type', {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css'}.get(target.suffix, 'application/octet-stream'))
        self.send_header('Content-Length', str(len(body)))
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


if __name__ == '__main__':
    server = InspectorServer(('127.0.0.1', 8765), Handler)
    print('Inspector: http://127.0.0.1:8765', flush=True)
    server.serve_forever()
