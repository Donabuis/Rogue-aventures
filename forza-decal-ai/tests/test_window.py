"""The window, driven the way a person clicks through it. Skipped where there is no screen."""
import time
import tkinter as tk
from types import SimpleNamespace

import pytest
from conftest import MASK, drawing, painted_by_ai

from decal_ai import gui
from decal_ai.studio import Studio, colors_of


@pytest.fixture
def app(studio):
    try:
        root = tk.Tk()
    except tk.TclError as exc:
        pytest.skip(f"no screen: {exc}")
    app = gui.App(root, studio)
    wait(app, lambda: app.canvas.winfo_width() > 50)
    yield app
    app.close()


def wait(app, reached, seconds=60):
    until = time.monotonic() + seconds
    while not reached():
        assert time.monotonic() < until, app.status["text"]
        app.root.update()
        time.sleep(0.01)


def settle(app):
    """Until the action that was started has ended and the window shows its result."""
    wait(app, lambda: not app.busy)
    app.refresh()


def click(app, x, y):
    """Click at canvas units of the first picture shown."""
    app.clicked(SimpleNamespace(x=app.corner[0] + x / app.unit, y=app.corner[1] + y / app.unit))


def usable(button):
    return str(button["state"]) == "normal"


def test_from_a_picture_to_layers(app, tmp_path, monkeypatch):
    assert "Describe a decal" in app.status["text"] and not usable(app.build_button)
    path = tmp_path / "logo.png"
    drawing().save(path)
    monkeypatch.setattr(gui.filedialog, "askopenfilename", lambda **_: str(path))
    app.file_button.invoke()
    settle(app)
    assert app.decal.id == "logo" and app.chooser.get() == "logo" and usable(app.build_button)
    assert len(app.swatches.winfo_children()) == 3

    app.detail.set("draft")
    app.build_button.invoke()
    wait(app, lambda: usable(app.stop_button))
    wait(app, lambda: usable(app.sharpen_button))
    assert "Import it yourself" in app.status["text"] and app.view.get() == "layers"
    app.build_button.invoke()
    settle(app)
    assert "These layers are finished" in app.status["text"]

    app.sharpen_button.invoke()
    assert app.aiming == "sharpen"
    click(app, 300, 350)
    settle(app)
    wait(app, lambda: not app.studio.jobs["logo"].is_alive())
    left, top, right, bottom = app.studio.jobs["logo"].area
    unit = max(app.decal.art().image.size) / 1000
    assert (left + right) / 2 / unit == pytest.approx(300, abs=4)
    assert (top + bottom) / 2 / unit == pytest.approx(350, abs=4)


def test_words_colors_and_undo(app, service, monkeypatch):
    app.create_button.invoke()
    settle(app)
    assert app.status["text"] == "Describe the decal first."
    service.answers = [painted_by_ai(drawing()), painted_by_ai(drawing(MASK.replace("#fcbf49", "#2a9d8f")))]
    app.prompt.insert("1.0", "an emblem")
    app.create_button.invoke()
    settle(app)
    assert app.decal.id == "an-emblem"
    app.change_text.insert(0, "make the yellow part green")
    app.change_button.invoke()
    settle(app)
    assert app.decal.number == 2 and "Changed: make the yellow part green" in app.title["text"]

    monkeypatch.setattr(gui.colorchooser, "askcolor", lambda *_, **__: ((0, 0, 255), "#0000ff"))
    app.recolor(colors_of(app.decal.art())[0][0])
    settle(app)
    assert app.decal.number == 3 and "#0000ff" in dict(colors_of(app.decal.art()))
    app.mirror_button.invoke()
    settle(app)
    app.undo_button.invoke()
    settle(app)
    assert app.decal.number == 3


def test_putting_a_decal_on_another(app, monkeypatch):
    app.studio.draw('<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" fill="#0000ff"/></svg>', "ball")
    app.studio.draw(MASK, "mask")
    wait(app, lambda: app.decal and app.decal.id == "mask")

    def press_ok(dialog):
        dialog.width.set(20)
        dialog.ok()

    real = gui.Picker.body
    monkeypatch.setattr(gui.Picker, "body", lambda self, frame: (real(self, frame), self.after(50, press_ok, self))[0])
    app.add_button.invoke()
    assert app.aiming == ("ball", 200)
    click(app, 250, 400)
    settle(app)
    assert app.decal.number == 2 and "#0000ff" in dict(colors_of(app.decal.art()))


def test_what_an_ai_does_shows_up(app):
    ai = Studio(app.studio.folder)
    ai.draw(MASK, "from-an-ai")
    wait(app, lambda: app.decal and app.decal.id == "from-an-ai")
    ai.adjust("latest", mirror=True)
    wait(app, lambda: app.decal.number == 2 and "Mirrored" in app.title["text"])


def test_the_key_is_saved(app, monkeypatch):
    saved = []
    monkeypatch.setattr(gui.config, "save_env", lambda *pair: saved.append(pair))
    monkeypatch.setattr(gui.simpledialog, "askstring", lambda *_, **__: " sk-1 ")
    app.enter_key()
    assert saved == [("OPENAI_API_KEY", "sk-1")]


def test_connecting(app, monkeypatch):
    asked = []
    monkeypatch.setattr(gui.connect, "find_apps", lambda: [gui.connect.App("Some app", [])])
    monkeypatch.setattr(gui.connect, "connect_all", lambda apps: f"OK  {apps[0].name}")
    monkeypatch.setattr(gui.messagebox, "askyesno", lambda title, text: asked.append(text) or True)
    app.connect_apps()
    settle(app)
    assert "Some app" in asked[0] and app.status["text"] == "OK  Some app"


def test_a_damaged_file_does_not_freeze_the_window(app):
    app.studio.draw(MASK, "good")
    app.studio.draw(MASK, "broken").path("art.png").write_bytes(b"not a picture")
    wait(app, lambda: "Could not show broken" in app.status["text"])
    app.choose("good")
    wait(app, lambda: app.chooser.get() == "good" and "Press Build" in app.status["text"])
