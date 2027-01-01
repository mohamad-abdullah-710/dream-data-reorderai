"""Bad requests must get a clear error answer, not a dropped connection. Runs offline."""

import http.client
import json
import threading
from http.server import ThreadingHTTPServer

import pytest

import app


@pytest.fixture
def connection():
    server = ThreadingHTTPServer(("127.0.0.1", 0), app.Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    conn = http.client.HTTPConnection("127.0.0.1", server.server_port, timeout=10)
    yield conn
    conn.close()
    server.shutdown()
    server.server_close()


def post(conn, body, headers=None):
    conn.request("POST", "/api/storm", body, headers or {})
    response = conn.getresponse()
    return response.status, json.loads(response.read())


@pytest.mark.parametrize("body", ["[1, 2]", '"text"', "null", "not json"])
def test_body_that_is_not_a_json_object(connection, body):
    assert post(connection, body) == (400, {"error": "bad input"})
    # The same connection still works for the next request.
    assert post(connection, '{"city": "Nowhere"}') == (400, {"error": "bad input"})


@pytest.mark.parametrize("length", ["abc", "-5"])
def test_bad_content_length(connection, length):
    assert post(connection, "", {"Content-Length": length}) == (400, {"error": "bad input"})


def test_too_big_body_gets_an_answer(connection):
    body = json.dumps({"csv": "x" * app.MAX_BODY_BYTES})
    assert post(connection, body) == (413, {"error": "empty_or_too_big"})


def test_empty_body_still_works(connection):
    assert post(connection, "") == (400, {"error": "bad input"})  # reached the city check
