"""The window: create a decal, change it, build its layers, and watch what your AIs do."""
import os
import queue
import subprocess
import sys
import threading
import tkinter as tk
from tkinter import colorchooser, filedialog, messagebox, simpledialog, ttk

from PIL import Image, ImageTk

from . import build, config, connect
from .errors import DecalError
from .look import BACKDROP, LOW, LOW_ADVICE, progress
from .providers import QUALITIES, SIZES
from .studio import UNITS, Studio, colors_of

SPOT = 220  # width of the area that one click sharpens, in canvas units
HELP = ("Describe a decal and press Create, or use a picture of your own. "
        "AIs you connect work on the same decals, and this window shows what they do.")


class App:
    def __init__(self, root, studio=None):
        self.root = root
        self.events = queue.Queue()
        self.studio = studio or Studio()
        self.studio.log = lambda text: self.events.put(("say", text))
        self.decal, self.newest, self.shown, self.message = None, None, None, HELP
        self.busy = self.aiming = False
        root.title("Forza Decal AI")
        root.geometry("1120x760")
        root.minsize(900, 680)

        body = ttk.Frame(root, padding=12)
        body.pack(fill="both", expand=True)
        body.columnconfigure(1, weight=1)
        body.rowconfigure(1, weight=1)
        self._new_decal(body).grid(row=0, column=0, columnspan=2, sticky="ew", pady=(0, 8))
        self._tools(body).grid(row=1, column=0, sticky="ns", padx=(0, 10))
        self._pictures(body).grid(row=1, column=1, sticky="nsew")
        self.status = ttk.Label(body, wraplength=1080, justify="left")
        self.status.grid(row=2, column=0, columnspan=2, sticky="ew", pady=(8, 0))
        root.protocol("WM_DELETE_WINDOW", self.close)
        self.poll()

    # --- layout ---------------------------------------------------------------

    def _new_decal(self, parent):
        frame = ttk.LabelFrame(parent, text="New decal", padding=8)
        self.prompt = tk.Text(frame, height=2, wrap="word")
        self.prompt.pack(fill="x")
        row = ttk.Frame(frame)
        row.pack(fill="x", pady=(8, 0))
        self.create_button = self._button(row, "Create", self.create)
        self.file_button = self._button(row, "Use my own picture or file...", self.bring_in)
        self.shape = self._choice(row, "Shape", SIZES, "square")
        self.quality = self._choice(row, "Picture quality", QUALITIES, "medium")
        self._button(row, "Picture service...", self.enter_key)
        self._button(row, "Connect my AI apps...", self.connect_apps)
        return frame

    def _tools(self, parent):
        side = ttk.Frame(parent)
        self.chooser = ttk.Combobox(side, state="readonly", width=34)
        self.chooser.pack(fill="x", pady=(6, 10))
        self.chooser.bind("<<ComboboxSelected>>", lambda _: self.choose(self.chooser.get()))

        change = ttk.LabelFrame(side, text="Change it", padding=8)
        change.pack(fill="x")
        self.change_text = ttk.Entry(change)
        self.change_text.pack(fill="x")
        self.change_text.bind("<Return>", lambda _: self.change())
        row = ttk.Frame(change)
        row.pack(fill="x", pady=(6, 8))
        self.change_button = self._button(row, "Change", self.change)
        self.undo_button = self._button(row, "Undo", lambda: self.work("Going back", self.studio.undo, self.decal))
        row = ttk.Frame(change)
        row.pack(fill="x")
        self.mirror_button = self._button(
            row, "Mirror", lambda: self.work("Mirroring", self.studio.adjust, self.decal, mirror=True))
        self.turn_button = self._button(
            row, "Turn", lambda: self.work("Turning", self.studio.adjust, self.decal, rotate=90))
        self.add_button = self._button(row, "Add a decal...", self.add_decal)
        ttk.Label(change, text="Colors (click one to change it)").pack(anchor="w", pady=(8, 2))
        self.swatches = ttk.Frame(change)
        self.swatches.pack(fill="x")

        layers = ttk.LabelFrame(side, text="Layers for the game", padding=8)
        layers.pack(fill="x", pady=(10, 0))
        row = ttk.Frame(layers)
        row.pack(fill="x")
        self.build_button = self._button(row, "Build", self.build)
        self.stop_button = self._button(row, "Stop", lambda: self.studio.stop(self.decal))
        self.detail = self._choice(row, "Detail", build.DETAILS, "auto")
        self.bar = ttk.Progressbar(layers)
        self.bar.pack(fill="x", pady=8)
        row = ttk.Frame(layers)
        row.pack(fill="x")
        self.sharpen_button = self._button(row, "Sharpen a spot", self.aim)
        self.open_button = self._button(row, "Open import folder", self.open_folder)
        return side

    def _pictures(self, parent):
        frame = ttk.Frame(parent)
        row = ttk.Frame(frame)
        row.pack(fill="x")
        self.title = ttk.Label(row)
        self.title.pack(side="left")
        self.view = tk.StringVar(value="art")
        for value, text in (("compare", "Side by side"), ("layers", "Layers"), ("art", "Artwork")):
            ttk.Radiobutton(row, text=text, value=value, variable=self.view).pack(side="right", padx=(10, 0))
        self.canvas = tk.Canvas(frame, background="#%02x%02x%02x" % BACKDROP, highlightthickness=0)
        self.canvas.pack(fill="both", expand=True, pady=(6, 0))
        self.canvas.bind("<Button-1>", self.clicked)
        return frame

    def _button(self, parent, text, action):
        button = ttk.Button(parent, text=text, command=action)
        button.pack(side="left", padx=(0, 6))
        return button

    def _choice(self, parent, label, values, default):
        ttk.Label(parent, text=label).pack(side="left", padx=(8, 4))
        variable = tk.StringVar(value=default)
        box = ttk.Combobox(parent, textvariable=variable, values=list(values), state="readonly", width=8)
        box.pack(side="left", padx=(0, 10))
        return variable

    # --- actions ----------------------------------------------------------------

    def work(self, doing, function, *args, **options):
        """Run something slow without freezing the window."""
        if self.busy:
            return
        self.busy, self.message = True, doing + "..."

        def run():
            try:
                self.events.put(("done", function(*args, **options)))
            except DecalError as exc:
                self.events.put(("failed", str(exc)))
            except Exception as exc:  # keep the window alive and say what broke
                self.events.put(("failed", f"Unexpected {type(exc).__name__}: {exc}"))

        threading.Thread(target=run, daemon=True).start()

    def create(self):
        self.work("Creating", self.studio.create, self.prompt.get("1.0", "end"), self.shape.get(), self.quality.get())

    def bring_in(self):
        path = filedialog.askopenfilename(filetypes=[
            ("Pictures and layer files", "*.png *.jpg *.jpeg *.webp *.bmp *.svg *.json"), ("All files", "*.*")])
        if path:
            self.work("Reading the file", self.studio.bring_in, path)

    def change(self):
        self.work("Changing", self.studio.change, self.decal, self.change_text.get(), self.quality.get())

    def recolor(self, old):
        new = colorchooser.askcolor(old, title="New color")[1]
        if new:
            self.work("Recoloring", self.studio.adjust, self.decal, recolor=[(old, new)])

    def add_decal(self):
        others = [name for name in self.chooser["values"] if name != self.decal.id]
        if not others:
            self.message = "Make a second decal first. Then you can put it on this one."
            return
        self.aiming = Picker(self.root, others).result or False
        if self.aiming:
            self.view.set("art")
            self.message = f"Click where the middle of {self.aiming[0]} should go."

    def build(self):
        if self.studio.is_finished(self.decal, self.detail.get()):
            self.message = "These layers are finished. Choose more detail to add some, or sharpen a spot."
        else:
            self.work("Starting", self.studio.build, self.decal, self.detail.get())

    def aim(self):
        self.aiming = "sharpen"
        self.view.set("layers")
        self.message = "Click the spot that should get more detail."

    def clicked(self, event):
        """Finish an action that needs a place in the picture."""
        aiming, self.aiming = self.aiming, False
        if not aiming or not self.shown:
            return
        x, y = (event.x - self.corner[0]) * self.unit, (event.y - self.corner[1]) * self.unit
        if aiming == "sharpen":
            area = x - SPOT / 2, y - SPOT / 2, SPOT, SPOT
            self.work("Starting", self.studio.build, self.decal, self.detail.get(), area)
        else:
            other, width = aiming
            self.work("Combining", self.studio.combine, self.decal, other, x, y, width)

    def choose(self, name):
        self.decal, self.message = self.studio.find(name), None

    def enter_key(self):
        key = simpledialog.askstring(
            "Picture service", "Pictures from words need a picture service.\n\nPaste your OpenAI API key here. Each "
            "picture is billed to that account.\nOr leave this empty and start Stable Diffusion WebUI with --api.",
            show="*", parent=self.root)
        if key and key.strip():
            config.save_env("OPENAI_API_KEY", key.strip())
            self.message = "The key is saved in the file .env on this PC."

    def connect_apps(self):
        apps = connect.find_apps()
        if not apps:
            messagebox.showinfo("Connect AI apps", "None of the AI apps this can set up were found.\n\n"
                                + connect.by_hand())
            return
        names = "\n".join(f"  {app.name}" for app in apps)
        if messagebox.askyesno("Connect AI apps", f"Add the decal tools to these apps?\n\n{names}"):
            self.work("Connecting", connect.connect_all, apps)

    def open_folder(self):
        folder = self.studio.folder / "ready"
        folder.mkdir(parents=True, exist_ok=True)
        if os.name == "nt":
            os.startfile(folder)
        else:
            subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(folder)])

    # --- keeping the window up to date ----------------------------------------------

    def poll(self):
        while not self.events.empty():
            kind, value = self.events.get()
            if kind == "say" and not self.busy:
                continue  # news about a build; the status line shows that anyway
            self.busy = self.busy and kind == "say"
            self.message = value if isinstance(value, str) else None
        try:
            self.refresh()
        except Exception as exc:  # a missing, damaged or busy file must not freeze the window
            self.status.configure(text=f"Could not show {self.decal.id if self.decal else 'the decals'}: {exc}")
        self.root.after(300, self.poll)

    def refresh(self):
        decals = {decal.id: decal for decal in self.studio.decals()}
        newest = next(iter(decals.values()), None)
        if newest and newest.record["changed"] != self.newest:  # made or changed here or by an AI: show it
            self.decal, self.newest = newest, newest.record["changed"]
            self.view.set("layers" if newest.version["built"] else "art")
        self.decal = decals.get(self.decal.id) if self.decal else None
        if tuple(decals) != tuple(self.chooser["values"]):
            self.chooser["values"] = tuple(decals)
        status = self.studio.status(self.decal) if self.decal else {"state": "none"}
        building, built = status["state"] == "building", status["state"] == "built"

        for button, usable in (
            (self.create_button, True), (self.file_button, True), (self.change_button, self.decal),
            (self.undo_button, self.decal and self.decal.version["from"]), (self.mirror_button, self.decal),
            (self.turn_button, self.decal), (self.add_button, self.decal),
            (self.build_button, self.decal and not building), (self.sharpen_button, built),
        ):
            button.configure(state="normal" if usable and not self.busy else "disabled")
        self.stop_button.configure(state="normal" if building else "disabled")
        self.canvas.configure(cursor="crosshair" if self.aiming else "")
        self.bar.configure(maximum=status.get("limit") or 1, value=status.get("layers", 0) if building else 0)
        self.status.configure(text=self.message or self._explain(status))
        if self.decal:
            if built and self.shown and self.shown[:3] == (self.decal.id, self.decal.number, "building"):
                self.view.set("layers")
            size = self.canvas.winfo_width(), self.canvas.winfo_height()
            now = self.decal.id, self.decal.number, status["state"], self.view.get(), size
            if now != self.shown and min(size) > 50:
                self.show(status)
                self.shown = now

    def _explain(self, status):
        if status["state"] == "none":
            return HELP
        if status["state"] == "building":
            return f"Building: {progress(status)}. {status.get('message', '')}"
        notes = " ".join(self.decal.version["notes"])
        if status["state"] == "not built":
            failed = f"The last build failed: {status['error']}\n" if "error" in status else ""
            return f"{failed}{notes} Press Build when the artwork is right.".strip()
        ready = self.studio.ready_file(self.decal)
        early = f"The build ended early: {status['ended_early']} Press Build to continue.\n" if status["ended_early"] else ""
        rough = LOW_ADVICE if status["match"] < LOW else ""
        text = f"{early}{status['layers']} layers, {status['match']:.1f}% match with the artwork. {rough} {notes}\n"
        if not ready:
            return text + "The match is too low to offer it for import."
        return text + (f"Ready: {ready}\nImport it yourself in forza-painter-fh6, on an ungrouped template of at least "
                       f"{status['template_layers']} layers.")

    def show(self, status):
        """Draw the picture and the colors of the current version."""
        self.chooser.set(self.decal.id)
        self.title.configure(text=f"Version {self.decal.number}: {self.decal.version['what']}"[:90])
        with Image.open(self.decal.path("art.png")) as art:
            pictures = [art.convert("RGBA")] if self.view.get() != "layers" or status["state"] != "built" else []
            size = art.size
        if self.view.get() != "art" and status["state"] == "built":
            with Image.open(self.decal.path("preview.png")) as layers:
                pictures.append(layers.convert("RGBA"))
        width, height, gap = self.canvas.winfo_width(), self.canvas.winfo_height(), 12
        scale = min((width - gap * (len(pictures) + 1)) / len(pictures) / size[0], (height - 2 * gap) / size[1])
        small = max(1, round(size[0] * scale)), max(1, round(size[1] * scale))
        left, top = (width - small[0] * len(pictures) - gap * (len(pictures) - 1)) // 2, (height - small[1]) // 2
        self.corner, self.unit = (left, top), UNITS / max(small)
        self.canvas.delete("all")
        self.photos = [ImageTk.PhotoImage(picture.resize(small, Image.Resampling.LANCZOS)) for picture in pictures]
        for number, photo in enumerate(self.photos):
            self.canvas.create_image(left + number * (small[0] + gap), top, image=photo, anchor="nw")

        for old in self.swatches.winfo_children():
            old.destroy()
        for number, (color, _) in enumerate(colors_of(self.decal.art())[:18]):
            swatch = tk.Label(self.swatches, background=color, width=3, relief="raised", borderwidth=2, cursor="hand2")
            swatch.grid(row=number // 9, column=number % 9, padx=1, pady=1)
            swatch.bind("<Button-1>", lambda _, color=color: self.busy or self.recolor(color))

    def close(self):
        self.studio.close()  # an unfinished build continues the next time
        self.root.destroy()


class Picker(simpledialog.Dialog):
    """Asks which decal to put on top and how big."""

    def __init__(self, parent, names):
        self.names, self.result = names, None
        super().__init__(parent, "Add a decal")

    def body(self, frame):
        ttk.Label(frame, text="Which decal?").pack(anchor="w")
        self.name = ttk.Combobox(frame, values=self.names, state="readonly", width=36)
        self.name.current(0)
        self.name.pack(fill="x", pady=(2, 10))
        ttk.Label(frame, text="How wide, compared to the longest side of this one?").pack(anchor="w")
        self.width = tk.Scale(frame, from_=5, to=100, orient="horizontal", length=280, label="percent")
        self.width.set(30)
        self.width.pack(fill="x")
        return self.name

    def apply(self):
        self.result = self.name.get(), self.width.get() * UNITS / 100


def main():
    config.load_env()
    if os.name == "nt":  # sharp text on screens with scaling
        import ctypes

        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(1)
        except (AttributeError, OSError):
            pass
    root = tk.Tk()
    App(root)
    root.mainloop()
