"""The tools as an AI app sees them."""
import asyncio
import base64
import io
import os
import re
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request

import pytest
from conftest import MASK, drawing, painted_by_ai
from mcp import Client, StdioServerParameters
from mcp.client.stdio import stdio_client
from PIL import Image

from decal_ai import config, server
from decal_ai.server import make_server

TOOLS = {"draw_decal", "create_decal", "import_file", "edit_decal", "paint_decal", "adjust_decal", "combine_decals",
         "undo_decal", "build_layers", "stop_build", "look_at_decal", "list_decals", "check_setup", "save_style_note"}


def talk(target, *calls):
    """Connect, call tools one after another, and return the results."""
    async def run():
        async with Client(target) as client:
            return [await client.call_tool(name, arguments) for name, arguments in calls]

    return asyncio.run(run())


def text_of(result):
    return "\n".join(part.text for part in result.content if part.type == "text")


def pictures_of(result):
    return [Image.open(io.BytesIO(base64.b64decode(part.data))) for part in result.content if part.type == "image"]


def test_an_ai_gets_everything_it_needs_to_know(studio):
    studio.add_style("Loves neon.")

    async def run():
        async with Client(make_server(studio)) as client:
            return client.instructions, (await client.list_tools()).tools

    instructions, tools = asyncio.run(run())
    assert {tool.name for tool in tools} == TOOLS
    assert all(tool.title and len(tool.description) > 20 and tool.annotations for tool in tools)
    assert {tool.name for tool in tools if tool.annotations.read_only_hint} == {
        "look_at_decal", "list_decals", "check_setup"}
    assert not any(tool.annotations.destructive_hint for tool in tools)
    assert "import it by hand" in instructions and "never touch the game" in instructions
    assert "What this user likes: Loves neon." in instructions
    for tool in tools:  # parameters are explained, except the ones that explain themselves
        for name, schema in tool.input_schema["properties"].items():
            assert schema.get("description") or name in ("y", "shape"), f"{tool.name}.{name}"


def test_from_drawing_to_finished_layers(studio, monkeypatch):
    monkeypatch.setattr(server, "PATIENCE", 600)  # a slow PC may need longer than an AI app waits
    drawn, changed, built, looked, listed = talk(
        make_server(studio),
        ("draw_decal", {"svg": MASK, "name": "Mask"}),
        ("adjust_decal", {"recolor": {"#d62828": "#00b4d8"}}),
        ("build_layers", {"detail": "draft"}),
        ("look_at_decal", {"view": "compare", "area": [100, 100, 300, 300], "grid": True}),
        ("list_decals", {}),
    )
    assert not [text_of(result) for result in (drawn, changed, built, looked, listed) if result.is_error]
    assert "Decal: mask, version 1" in text_of(drawn) and "call build_layers" in text_of(drawn)
    assert max(pictures_of(drawn)[0].size) == 1000
    assert "#00b4d8" in text_of(changed)
    path = re.search(r"Ready to import: (.+)", text_of(built))[1]
    assert os.path.isfile(path) and pictures_of(built)
    assert pictures_of(looked)[0].width == 2016
    assert re.search(r"mask: version 2, \d+ layers, 9\d% match", text_of(listed))


def test_problems_are_told_in_words(studio, monkeypatch):
    tools = make_server(studio)
    empty, wrong, bad = talk(tools, ("build_layers", {}), ("adjust_decal", {"rotate": "a lot"}),
                             ("draw_decal", {"svg": "a dragon"}))
    assert empty.is_error and "There are no decals yet" in text_of(empty)
    assert wrong.is_error and "rotate" in text_of(wrong)
    assert bad.is_error and "That is not SVG" in text_of(bad)
    monkeypatch.setattr(studio, "decals", lambda: 1 / 0)
    broken, = talk(tools, ("list_decals", {}))
    assert broken.is_error and "Unexpected ZeroDivisionError" in text_of(broken)
    assert "list_decals" in (studio.folder / "problems.log").read_text()


def test_ais_that_cannot_see_get_letters(studio):
    drawn, looked = talk(make_server(studio, pictures=False), ("draw_decal", {"svg": MASK}), ("look_at_decal", {}))
    for result in (drawn, looked):
        assert not pictures_of(result) and "A=#d62828" in text_of(result)


def test_an_impatient_app_never_pays_twice(studio, service, monkeypatch):
    monkeypatch.setattr(server, "PATIENCE", 0.5)
    service.answers = [lambda body: time.sleep(3) or painted_by_ai(drawing())]
    order = "create_decal", {"description": "an oni", "name": "oni"}

    async def run():
        async with Client(make_server(studio)) as client:
            for _ in range(60):
                result = await client.call_tool(*order)
                if "not ready yet" not in text_of(result):
                    return result

    result = asyncio.run(run())
    assert "Decal: oni, version 1" in text_of(result) and pictures_of(result)
    assert len(service.requests) == 1 and len(studio.decals()) == 1


def test_long_builds_report_progress_and_can_be_stopped(studio, monkeypatch):
    monkeypatch.setattr(server, "PATIENCE", 3)
    seen = []

    async def report(done, total, message):
        seen.append((done, total, message))

    async def run():
        async with Client(make_server(studio)) as client:
            await client.call_tool("draw_decal", {"svg": MASK, "name": "mask"})
            running = await client.call_tool("build_layers", {"detail": "max"}, progress_callback=report)
            return running, await client.call_tool("stop_build", {}), await client.call_tool("stop_build", {})

    running, stopped, again = asyncio.run(run())
    assert "Still running" in text_of(running) and "Layers: building" in text_of(running)
    assert seen and seen[-1][1:] == (2996, "Building layers")
    assert "ended early: Stopped." in text_of(stopped) and pictures_of(stopped)
    assert "Nothing is being built" in text_of(again)


# --- as real programs ----------------------------------------------------------------------

def test_started_by_an_app(fitter, tmp_path):
    start = StdioServerParameters(command=sys.executable, args=[str(config.ROOT / "mcp_server.py")],
                                  env=dict(os.environ), cwd=str(tmp_path))
    drawn, check = talk(stdio_client(start), ("draw_decal", {"svg": MASK, "name": "mask"}), ("check_setup", {}))
    assert "Decal: mask, version 1" in text_of(drawn) and pictures_of(drawn)
    assert (tmp_path / "out" / "mask" / "v1" / "art.png").is_file()
    assert "OK  Test build on" in text_of(check)


@pytest.fixture
def web_server(fitter, tmp_path):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    process = subprocess.Popen([sys.executable, "-m", "decal_ai", "serve", "--http", "--port", str(port)],
                               cwd=config.ROOT, stderr=subprocess.DEVNULL)
    for _ in range(200):
        with socket.socket() as probe:
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                break
        time.sleep(0.1)
    yield port
    process.terminate()
    process.wait(20)


def test_over_a_web_address(web_server):
    drawn, = talk(f"http://127.0.0.1:{web_server}/mcp", ("draw_decal", {"svg": MASK, "name": "mask"}))
    assert "Decal: mask, version 1" in text_of(drawn)


@pytest.mark.parametrize("header", [{"Origin": "https://evil.example"}, {"Host": "evil.example"}])
def test_web_pages_cannot_use_the_tools(web_server, header):
    request = urllib.request.Request(f"http://127.0.0.1:{web_server}/mcp", data=b"{}", headers={
        "Content-Type": "application/json", "Accept": "application/json, text/event-stream", **header})
    with pytest.raises(urllib.error.HTTPError) as refused:
        urllib.request.urlopen(request, timeout=10)
    assert refused.value.code in (403, 421)
