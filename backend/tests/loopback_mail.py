"""Synthetic IMAP and SMTP on loopback only. No external delivery path."""

import shutil
import socketserver
import ssl
import subprocess
import threading
from contextlib import contextmanager


class MailServer(socketserver.ThreadingTCPServer):
    daemon_threads = True

    def __init__(self, tls, handler):
        self.tls = tls
        self.commands = []
        self.received = []
        self.messages = {}
        self.after_data = lambda _: None
        self.mode = "normal"
        super().__init__(("127.0.0.1", 0), handler)

    def get_request(self):
        conn, address = super().get_request()
        conn.settimeout(5)
        return self.tls.wrap_socket(conn, server_side=True), address


class Peer(socketserver.StreamRequestHandler):
    def answer(self, message: str):
        self.wfile.write(message.encode() + b"\r\n")

    def command(self):
        line = self.rfile.readline().decode().rstrip()
        self.server.commands.append(line)
        return line


class Inbound(Peer):
    def handle(self):
        self.answer("* OK mock IMAP server")
        while cmd := self.command():
            tag, verb, *args = cmd.split()
            if verb == "CAPABILITY":
                self.answer("* CAPABILITY IMAP4rev1")
            elif verb == "LOGIN":
                if self.server.mode == "refuse-login":
                    self.answer(
                        f"{tag} NO [AUTHENTICATIONFAILED] private login details"
                    )
                    continue
                if self.server.mode == "drop-login":
                    return
            elif verb == "EXAMINE":
                if self.server.mode == "refuse-inbox":
                    self.answer(f"{tag} NO private folder details")
                    continue
                self.answer(f"* {len(self.server.messages)} EXISTS")
                self.answer("* OK [UIDVALIDITY 7] OK")
                self.answer(
                    f"* OK [UIDNEXT {max(self.server.messages, default=0) + 1}] OK"
                )
            elif verb == "UID" and args[0] == "SEARCH":
                start, end = map(int, args[-1].split(":"))
                self.answer(
                    "* SEARCH "
                    + " ".join(
                        str(n) for n in self.server.messages if start <= n <= end
                    )
                )
            elif verb == "UID" and args[0] == "FETCH":
                uid = int(args[1])
                if uid not in self.server.messages:
                    self.answer(f"{tag} OK no match")
                    continue
                reply = self.server.messages[uid]
                # Limit each simulated interruption to one item. Next UIDs
                # can contain valid revisions or requests to stop.
                problem = self.server.mode if uid == 42 else None
                if "RFC822.SIZE" in cmd:
                    if problem == "no-size":
                        self.answer(f"{tag} NO no size")
                        continue
                    size = len(reply) if reply is not None else 11_000_000
                    if problem == "bad-size":
                        size += 37
                    if problem == "short-size":
                        size -= 10
                    self.answer(f"* 1 FETCH (UID {uid} RFC822.SIZE {size})")
                elif (
                    "BODY.PEEK[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID)]<0.8193>"
                    in cmd
                ):
                    if (
                        problem == "no-body-or-headers"
                        or reply is None
                        or self.server.mode == "no-headers"
                    ):
                        self.answer(f"{tag} NO no header")
                        continue
                    lines = reply.partition(b"\r\n\r\n")[0].split(b"\r\n")
                    header = b"\r\n".join(
                        line
                        for line in lines
                        if line.lower().startswith(
                            (b"from:", b"date:", b"subject:", b"message-id:")
                        )
                    )
                    data = (header + b"\r\n\r\n")[:8193]
                    actual = 19 if self.server.mode == "different" else uid
                    self.answer(
                        f"* 1 FETCH (BODY[HEADER.FIELDS (FROM SUBJECT DATE MESSAGE-ID)]<0> {{{len(data)}}}"
                    )
                    self.wfile.write(data + f" UID {actual})\r\n".encode())
                elif "BODY.PEEK[]" in cmd:
                    if problem in ("no-body", "no-body-or-headers"):
                        self.answer(f"{tag} NO private reason for refusal")
                        continue
                    if problem == "interrupted":
                        return
                    if problem == "truncated":
                        reply = reply[:-10]
                    # This server sends at most the partial length requested.
                    if problem == "short-size":
                        reply = reply[: int(cmd.split("<0.")[1].split(">")[0])]
                    actual = 19 if self.server.mode == "different" else uid
                    self.answer(f"* 1 FETCH (UID {actual} BODY[]<0> {{{len(reply)}}}")
                    self.wfile.write(reply + b")\r\n")
                else:
                    self.answer(f"{tag} BAD must use PEEK")
                    continue
            elif verb == "LOGOUT":
                self.answer("* BYE ending")
                self.answer(f"{tag} OK done")
                return
            else:
                self.answer(f"{tag} BAD unexpected request")
                continue
            self.answer(f"{tag} OK done")


class Outbound(Peer):
    def handle(self):
        self.answer("220 mock ESMTP")
        while cmd := self.command():
            verb = cmd.partition(" ")[0].upper()
            if verb == "EHLO":
                self.answer("250-mail.shop.example")
                self.answer("250 AUTH PLAIN")
            elif verb == "AUTH":
                self.answer("235 go ahead")
            elif verb == "RCPT" and self.server.mode == "reject":
                self.answer("550 no such mailbox")
            elif verb == "DATA":
                self.answer("354 send message")
                lines = []
                while chunk := self.rfile.readline():
                    if chunk == b".\r\n":
                        break
                    lines.append(chunk[1:] if chunk.startswith(b"..") else chunk)
                if self.server.mode == "data_reject":
                    self.answer("554 rejected")
                    continue
                self.server.received.append(b"".join(lines))
                self.server.after_data(self.server.received[-1])
                if self.server.mode == "lost":
                    return
                self.answer("250 queued")
            elif verb == "QUIT":
                self.answer("221 bye")
                return
            else:
                self.answer("250 OK")


@contextmanager
def mail_peers(path):
    openssl = shutil.which("openssl")
    if not openssl:
        raise RuntimeError("The local TLS test requires the OpenSSL CLI.")
    key, cert = path / "local.key", path / "local.pem"
    subprocess.run(
        [
            openssl,
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "1",
            "-keyout",
            str(key),
            "-out",
            str(cert),
            "-subj",
            "/CN=localhost",
            "-addext",
            "subjectAltName=IP:127.0.0.1",
        ],
        check=True,
        capture_output=True,
        timeout=15,
    )
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)
    with MailServer(tls, Inbound) as imap, MailServer(tls, Outbound) as smtp:
        for server in (imap, smtp):
            threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            yield imap, smtp, cert
        finally:
            imap.shutdown()
            smtp.shutdown()
