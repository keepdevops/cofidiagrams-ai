"""A state diagram becomes a clickable site, and /api/site serves it as a zip."""
from __future__ import annotations

import base64
import io
import json
import threading
import unittest
import urllib.error
import urllib.request
import zipfile
from http.server import ThreadingHTTPServer

from diagram_agent.server import Handler
from diagram_agent.corrector import Settings
from diagram_agent.website import build_site

DIAGRAM = """@startuml
[*] --> Home
Home --> About : about_us
About --> Home
About --> About : reload
Home --> Cart : buy [stock > 0]
Cart --> [*] : pay
@enduml"""


class BuildSiteTest(unittest.TestCase):
    def test_start_is_index_and_every_state_has_a_page(self) -> None:
        files = build_site(DIAGRAM).files
        self.assertEqual(sorted(files), ["about.html", "cart.html", "index.html", "style.css"])
        self.assertIn("<h1>Home</h1>", files["index.html"])

    def test_arrows_are_links_named_after_their_events(self) -> None:
        files = build_site(DIAGRAM).files
        self.assertIn('<a href="about.html">about us</a>', files["index.html"])
        self.assertIn('<a href="cart.html">buy</a> <small>if stock &gt; 0</small>', files["index.html"])
        self.assertIn('<a href="index.html">Go to Home</a>', files["about.html"])
        self.assertIn('<a href="about.html">reload</a>', files["about.html"])

    def test_an_ending_is_said_and_not_linked(self) -> None:
        cart = build_site(DIAGRAM).files["cart.html"]
        self.assertIn("End: pay", cart)
        self.assertNotIn("<a ", cart)

    def test_no_scripts_and_names_are_escaped(self) -> None:
        files = build_site('[*] --> A\nstate "<script>x</script>" as A\nstate Index\nA --> Index').files
        self.assertNotIn("<script", "".join(files.values()))
        self.assertIn("&lt;script&gt;", files["index.html"])
        self.assertIn("index_2.html", files)  # a state called Index must not replace the start page

    def test_mermaid_works_and_the_title_is_used(self) -> None:
        files = build_site("---\ntitle: Shop\n---\nstateDiagram-v2\n  [*] --> Home\n  Home --> Help : ask").files
        self.assertIn("<title>Home · Shop</title>", files["index.html"])
        self.assertIn('<a href="help.html">ask</a>', files["index.html"])

    def test_a_flowchart_is_refused(self) -> None:
        with self.assertRaisesRegex(ValueError, "state diagram"):
            build_site("flowchart TD\n  A --> B")


class SiteRouteTest(unittest.TestCase):
    def setUp(self) -> None:
        handler = type("H", (Handler,), {"settings": Settings()})
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), handler)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.url = f"http://127.0.0.1:{self.httpd.server_port}/api/site"

    def tearDown(self) -> None:
        self.httpd.shutdown()
        self.httpd.server_close()

    def post(self, body: dict) -> tuple[int, dict]:
        req = urllib.request.Request(self.url, json.dumps(body).encode(), {"Content-Type": "application/json"})
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        try:
            with opener.open(req, timeout=10) as resp:
                return resp.status, json.load(resp)
        except urllib.error.HTTPError as exc:
            with exc:
                return exc.code, json.load(exc)

    def test_returns_a_zip_of_the_site(self) -> None:
        status, data = self.post({"text": DIAGRAM})
        self.assertEqual(status, 200)
        self.assertEqual(data["pages"], 3)
        with zipfile.ZipFile(io.BytesIO(base64.b64decode(data["zip"]))) as archive:
            self.assertIn("index.html", archive.namelist())

    def test_bad_input_is_a_400_with_the_reason(self) -> None:
        self.assertEqual(self.post({})[0], 400)
        status, data = self.post({"text": "A --> B"})
        self.assertEqual(status, 400)
        self.assertIn("initial state", data["error"])


if __name__ == "__main__":
    unittest.main()
