"""superseo-watch and superseo-say with a journal, a Docker and a broker that are invented.

    python3 infra/metrics/tests/watch_test.py
"""

import http.server
import json
import os
import re
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

METRICS = Path(__file__).resolve().parent.parent
WATCH = METRICS / "host" / "superseo-watch"
SAY = METRICS / "host" / "superseo-say"
SHAPES = METRICS.parent / "logs" / "shapes.json"

# Stands for journalctl and for docker: it answers from the file `answers.json`, and writes down how it was asked.
STAND_IN = f"""#!{sys.executable}
import json, os, sys
from pathlib import Path
here = Path(os.environ["ANSWERS"])
name = Path(sys.argv[0]).name
answers = json.loads(here.read_text())
with open(str(here) + ".asked", "a") as asked:
    asked.write(json.dumps([name, *sys.argv[1:]]) + "\\n")
key = name if name == "journalctl" else f"docker {{sys.argv[1]}}"
answer = answers.get(key, "")
if answer is None:
    sys.stderr.write("It is broken")
    sys.exit(1)
sys.stdout.write(answer)
"""

BROKER = """# HELP superseo_broker_info The release that runs.
superseo_broker_info{release="abc"} 1
superseo_broker_sessions 2
superseo_broker_sessions_failed_total 3
superseo_broker_duration_seconds{kind="a",state="ok"} 1.2e-05
superseo_broker_duration_seconds{kind="b",state="ok"} 3.4E+02
superseo_broker_duration_seconds{kind="a",state="ok"} 99
superseo_worker_failed_jobs 0
superseo_broker_sessions 99
up{job="worker"} 1
superseo_broker_lies{text="a
b"} 1
"""


def entry(number, message, container="superseo-api-1", **more):
    said = message if isinstance(message, (str, list)) else json.dumps(message)
    return {"__CURSOR": f"c{number}", "CONTAINER_NAME": container, "MESSAGE": said, **more}


def container(service, restarts=0, health="healthy", policy="unless-stopped", identity=None):
    state = {"Running": True, "Health": {"Status": health}} if health else {"Running": True}
    return {
        "Id": identity or f"id-{service}",
        "RestartCount": restarts,
        "HostConfig": {"RestartPolicy": {"Name": policy}},
        "Config": {"Labels": {"com.docker.compose.service": service}},
        "State": state,
        "NetworkSettings": {"Networks": {}},
    }


class Watch(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.at = Path(folder.name)
        (self.at / "bin").mkdir()
        for name in ("journalctl", "docker"):
            path = self.at / "bin" / name
            path.write_text(STAND_IN)
            path.chmod(0o755)
        self.port = self.serve_certificate()
        self.env(ADMIN_CERTIFICATES="internal")
        self.journal = []
        self.docker = [container("api"), container("worker"), container("backup", policy="no")]
        self.events = []

    def env(self, **more):
        origin = lambda host: f"https://{host}:{self.port}"
        values = {
            "APP_ORIGIN": origin("app.example"),
            "API_ORIGIN": origin("api.example"),
            "RUNNER_ORIGIN": origin("runner.example"),
            "ADMIN_ORIGIN": origin("admin.example"),
            "ADMIN_API_ORIGIN": origin("admin-api.example"),
            "PUBLIC_ADDRESS": "127.0.0.1",
            "PRIVATE_ADDRESS": "127.0.0.1",
            **more,
        }
        (self.at / ".env").write_text("# a file\n" + "\n".join(f"{name}={value}" for name, value in values.items()))

    def serve_certificate(self):
        """A server with a certificate that ends in 30 days."""
        subject = ["-subj", "/CN=app.example", "-days", "30", "-nodes"]
        subprocess.run(
            ["openssl", "req", "-x509", "-newkey", "rsa:2048", "-keyout", self.at / "key", "-out", self.at / "crt", *subject],
            check=True,
            capture_output=True,
        )
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(self.at / "crt", self.at / "key")

        class Quiet(http.server.ThreadingHTTPServer):
            daemon_threads = True

            def handle_error(self, *_):
                pass

        server = Quiet(("127.0.0.1", 0), http.server.BaseHTTPRequestHandler)
        server.socket = context.wrap_socket(server.socket, server_side=True)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return server.server_address[1]

    def watch(self, fails=False, **broken):
        stats = [
            {"ID": one["Id"], "MemUsage": "512MiB / 1.25GiB"}
            for one in self.docker
            if one["HostConfig"]["RestartPolicy"]["Name"] != "no"
        ]
        lines = lambda list_: "".join(json.dumps(one) + "\n" for one in list_)
        answers = {
            "journalctl": lines(self.journal),
            "docker ps": "\n".join(one["Id"] for one in self.docker),
            "docker inspect": json.dumps(self.docker),
            "docker events": lines(self.events),
            "docker stats": lines(stats),
            **broken,
        }
        (self.at / "answers").write_text(json.dumps(answers))
        done = subprocess.run(
            [sys.executable, WATCH, "--env", self.at / ".env", "--shapes", SHAPES, "--out", self.at / "out",
             "--state", self.at / "state.json"],
            env={**os.environ, "PATH": f"{self.at / 'bin'}:{os.environ['PATH']}", "ANSWERS": str(self.at / "answers")},
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(done.returncode, 1 if fails else 0, done.stderr)
        self.said = done.stderr
        return (self.at / "out" / "watch.prom").read_text()

    def asked(self, name):
        lines = Path(f"{self.at / 'answers'}.asked").read_text().splitlines()
        return [line for line in map(json.loads, lines) if line[0] == name]

    def test_an_alarm_of_a_log(self):
        self.journal = [
            entry(1, {"level": "error", "alert": "stop_reached_nobody", "level_of_alert": "page", "org_id": "o-1",
                      "event": "mailbox.paused_itself", "organization": "A name of a customer"}, "superseo-worker-1"),
            entry(2, {"level": "error", "alert": "model_auth"}),
            entry(3, {"level": "info", "message": "A run"}),
            entry(4, "no JSON at all", "superseo-postgres-1"),
            entry(5, {"level": "error", "alert": "another"}, "somebody-else-1"),
        ]
        text = self.watch()
        self.assertRegex(text, r'superseo_log_alert_last_seconds\{service="worker", ?alert="stop_reached_nobody", ?'
                               r'level="page", ?organization="o-1", ?event="mailbox.paused_itself"\} \d+')
        self.assertRegex(text, r'\{service="api", ?alert="model_auth", ?level="warn"\} \d+')
        self.assertIn('superseo_log_lines_total{service="postgres",level="none"} 1', text)
        self.assertNotIn("another", text)
        self.assertNotIn("A name of a customer", text)

        # The next look goes on from the last entry, and a counter goes on from where it was.
        self.journal = [entry(6, {"level": "info"})]
        text = self.watch()
        self.assertIn("--after-cursor=c5", self.asked("journalctl")[-1])
        self.assertIn('superseo_log_lines_total{service="api",level="info"} 2', text)
        self.assertIn("stop_reached_nobody", text)

    def test_something_shaped_like_a_secret(self):
        secret = "ghp_" + "a1B2" * 9
        self.journal = [entry(1, {"level": "info", "message": f"The token is {secret}"})]
        text = self.watch()
        self.assertRegex(text, r'superseo_log_secret_last_seconds\{service="api",shape="GitHub token"\} \d+')
        self.assertNotIn(secret, text)
        self.assertNotIn(secret, (self.at / "state.json").read_text())

    def test_a_secret_on_the_seam_of_two_pieces(self):
        secret = "sk-ant-" + "x" * 40
        self.journal = [
            entry(1, "a word " + secret[:10], CONTAINER_PARTIAL_MESSAGE="true"),
            entry(2, "of another", "superseo-worker-1"),
            entry(3, list(secret[10:].encode())),
        ]
        self.assertIn('shape="model provider key"', self.watch())

    def test_the_shapes(self):
        shapes = {name: re.compile(text) for name, text in json.loads(SHAPES.read_text())["shapes"].items()}
        found = {
            "private key": "-----BEGIN EC PRIVATE KEY-----",
            "signed token": "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln",
            "model provider key": "sk-proj-" + "a" * 30,
            "Google API key": "AIza" + "b" * 35,
            "Google token": "ya29." + "c" * 40,
            "GitHub token": "github_pat_" + "d" * 40,
            "Slack token": "xoxb-1234567890-abc",
            "storage access key": "AKIA" + "ABCD" * 4,
            "webhook secret": "whsec_" + "e" * 32,
            "mail service key": "xkeysib-" + "f" * 24,
            "NimerPay key": "np_live_" + "n" * 24,
            "platform token": "sseo_at_" + "p" * 43,
            "LinkedIn token": "AQ" + "g" * 200,
            "authenticator secret": "otpauth://totp/a?secret=JBSWY3DP",
            "authorization header": "authorization: Bearer " + "h" * 30,
            "password in an address": "postgres://superseo_api:hunter22@postgres:5432/superseo",
            "named secret": '{"password":"correcthorse"}',
        }
        self.assertEqual(set(found), set(shapes))
        for name, text in found.items():
            self.assertTrue(shapes[name].search(text), name)
        self.assertTrue(shapes["Google API key"].search("AQ." + "b" * 35 + ".xyz"))
        self.assertTrue(shapes["mail service key"].search("xsmtpsib-" + "f" * 24))
        self.assertTrue(shapes["NimerPay key"].search("np_test_" + "n" * 24))
        self.assertTrue(shapes["platform token"].search("sseoadm_pat_" + "p" * 43))
        ordinary = [
            '{"at":"2027-01-12T09:00:00.000Z","level":"info","message":"Listening","port":8080,"release":"9f2c1ab"}',
            '{"message":"A sign-in link was sent","message_id":"4d0c1b52-5e0a-4c57-9a43-1f0f3a4d2c11"}',
            '{"level":"error","error":{"message":"401 for [hidden]"},"password":"[hidden]","token":null}',
            "2027-01-12 09:00:00.000 UTC [1] LOG:  database system is ready to accept connections",
            '{"level":"info","ts":1.7,"logger":"http.log.access","msg":"handled request","status":200}',
            "FATAL:  password authentication failed for user",
        ]
        for text in ordinary:
            self.assertEqual([name for name, shape in shapes.items() if shape.search(text)], [], text)

    def test_the_containers(self):
        self.docker[0] = container("api", health="unhealthy")
        text = self.watch()
        self.assertIn('superseo_container_healthy{service="api"} 0', text)
        self.assertIn('superseo_container_healthy{service="worker"} 1', text)
        self.assertNotIn('service="backup"', text)
        self.assertIn('superseo_container_memory_bytes{service="worker"} 536870912', text)
        self.assertIn('superseo_container_memory_limit_bytes{service="worker"} 1342177280', text)
        self.assertIn('superseo_container_restarts_total{service="worker"} 0', text)
        self.assertIn('superseo_container_out_of_memory_total{service="worker"} 0', text)

        self.docker[1] = container("worker", restarts=2)
        self.events = [{"Actor": {"Attributes": {"com.docker.compose.service": "worker"}}}]
        text = self.watch()
        self.assertIn('superseo_container_restarts_total{service="worker"} 2', text)
        self.assertIn('superseo_container_out_of_memory_total{service="worker"} 1', text)

        # A release makes a new container, whose own count begins again. Ours goes on.
        self.docker[1] = container("worker", restarts=1, identity="new")
        self.events = []
        text = self.watch()
        self.assertIn('superseo_container_restarts_total{service="worker"} 3', text)
        self.assertIn('superseo_container_out_of_memory_total{service="worker"} 1', text)

    def test_the_certificates(self):
        text = self.watch()
        for host, by in (("app.example", "outside"), ("api.example", "outside"), ("admin.example", "server")):
            ends = re.search(rf'superseo_certificate_ends_seconds\{{host="{host}",by="{by}"\}} (\d+)', text)
            self.assertAlmostEqual(int(ends[1]), time.time() + 30 * 86400, delta=120)
        # A name that does not answer keeps its last reading, and the rest is there.
        self.env(PUBLIC_ADDRESS="127.0.0.99")
        state = json.loads((self.at / "state.json").read_text())
        state["certificates"]["app.example"]["read_at"] = 0
        (self.at / "state.json").write_text(json.dumps(state))
        text = self.watch(fails=True)
        self.assertIn('host="app.example"', text)
        self.assertIn("the certificate of app.example", self.said)

    def test_the_certificates_from_base_domain(self):
        values = {
            "BASE_DOMAIN": f"derived.example:{self.port}",
            "API_ORIGIN": f"https://custom-api.example:{self.port}",
            "PUBLIC_ADDRESS": "127.0.0.1",
            "PRIVATE_ADDRESS": "127.0.0.1",
            "ADMIN_CERTIFICATES": "internal",
        }
        (self.at / ".env").write_text("\n".join(f"{name}={value}" for name, value in values.items()))
        text = self.watch()
        for host, by in (
            ("derived.example", "outside"),
            ("custom-api.example", "outside"),
            ("runner.derived.example", "outside"),
            ("admin.derived.example", "server"),
            ("admin-api.derived.example", "server"),
        ):
            ends = re.search(rf'superseo_certificate_ends_seconds\{{host="{host}",by="{by}"\}} (\d+)', text)
            self.assertIsNotNone(ends, f"missing cert metric for {host}")
            self.assertAlmostEqual(int(ends[1]), time.time() + 30 * 86400, delta=120)

    def test_the_numbers_of_the_broker(self):
        sys.dont_write_bytecode = True
        loader = SourceFileLoader("superseo_watch", str(WATCH))
        watch = module_from_spec(spec_from_loader(loader.name, loader))
        loader.exec_module(watch)

        class Answers(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                self.send_response(200)
                self.end_headers()
                self.wfile.write(BROKER.encode())

            def log_message(self, *_):
                pass

        server = http.server.HTTPServer(("127.0.0.1", 0), Answers)
        port = server.server_address[1]
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        broker = container("broker")
        broker["NetworkSettings"]["Networks"] = {
            "superseo_out": {"IPAddress": "192.0.2.1"},
            "superseo_browse": {"IPAddress": "127.0.0.1"},
        }
        # Its own numbers alone, each series once, and # TYPE once per metric: it opens pages that anyone wrote.
        self.assertEqual(
            watch.read_broker([broker], port=port),
            "# TYPE superseo_broker_info gauge\n"
            'superseo_broker_info{release="abc"} 1\n'
            "# TYPE superseo_broker_sessions gauge\nsuperseo_broker_sessions 2\n"
            "# TYPE superseo_broker_sessions_failed_total counter\nsuperseo_broker_sessions_failed_total 3\n"
            "# TYPE superseo_broker_duration_seconds gauge\n"
            'superseo_broker_duration_seconds{kind="a",state="ok"} 1.2e-05\n'
            'superseo_broker_duration_seconds{kind="b",state="ok"} 3.4E+02\n',
        )

    def test_one_part_that_is_broken_leaves_the_others(self):
        first = re.search(r"superseo_host_watch_last_seconds (\d+)", self.watch())[1]
        time.sleep(1.1)
        text = self.watch(fails=True, **{"docker ps": None})
        self.assertNotIn("superseo_container_healthy", text)
        self.assertGreater(int(re.search(r"superseo_host_watch_last_seconds (\d+)", text)[1]), int(first))

        # Without the logs no alarm is seen, so the moment stands still, and that pages.
        before = re.search(r"superseo_host_watch_last_seconds (\d+)", text)[1]
        time.sleep(1.1)
        text = self.watch(fails=True, journalctl=None)
        self.assertIn('superseo_container_healthy{service="api"} 1', text)
        self.assertIn(f"superseo_host_watch_last_seconds {before}\n", text)
        self.watch()
        self.assertIn("--since=-1h", self.asked("journalctl")[-1])

    def test_what_a_script_says(self):
        env = {**os.environ, "SUPERSEO_METRICS_DIR": str(self.at / "said")}
        for word, name in (("backup", "backup"), ("restore_drill", "restore_drill")):
            subprocess.run([SAY, word], env=env, check=True)
            path = self.at / "said" / f"{word}.prom"
            self.assertRegex(path.read_text(), rf"\nsuperseo_{name}_last_success_seconds \d{{10}}\n$")
            self.assertEqual(path.stat().st_mode & 0o777, 0o644)
        self.assertEqual(subprocess.run([SAY, "other"], env=env, check=False, capture_output=True).returncode, 2)


if __name__ == "__main__":
    unittest.main()
