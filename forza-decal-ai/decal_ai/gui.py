"""Small tkinter window around pipeline.make."""
import os
import queue
import subprocess
import sys
import threading
import tkinter as tk
from tkinter import filedialog, ttk

from PIL import Image, ImageTk

from . import config, fitter, pipeline
from .errors import DecalError
from .providers import PROVIDERS, SIZES

PREVIEW = 380


class App:
    def __init__(self, root):
        self.root = root
        root.title("Forza Decal AI")
        root.minsize(860, 660)
        self.events = queue.Queue()
        self.stop = threading.Event()
        self.worker = None
        self.folder = None
        self.image = None

        body = ttk.Frame(root, padding=12)
        body.pack(fill="both", expand=True)
        ttk.Label(body, text="Describe the decal").pack(anchor="w")
        self.prompt = tk.Text(body, height=3, wrap="word")
        self.prompt.pack(fill="x", pady=(2, 8))

        options = ttk.Frame(body)
        options.pack(fill="x")
        self.provider = self._choice(options, "Image source", PROVIDERS, "openai")
        self.shape = self._choice(options, "Shape", SIZES, "square")
        self.quality = self._choice(options, "Image quality", ["low", "medium", "high"], "medium")
        self.preset = self._choice(options, "Layer preset", fitter.PRESETS, "balanced")

        buttons = ttk.Frame(body)
        buttons.pack(fill="x", pady=10)
        self.generate = ttk.Button(buttons, text="Generate", command=self.start)
        self.from_image = ttk.Button(buttons, text="Use my own image...", command=self.pick_image)
        self.stop_button = ttk.Button(buttons, text="Stop", command=self.stop.set, state="disabled")
        self.open_button = ttk.Button(buttons, text="Open folder", command=self.open_folder, state="disabled")
        for button in (self.generate, self.from_image, self.stop_button, self.open_button):
            button.pack(side="left", padx=(0, 8))

        self.bar = ttk.Progressbar(body)
        self.bar.pack(fill="x")
        self.status = ttk.Label(body, text="Ready.", wraplength=820, justify="left")
        self.status.pack(anchor="w", pady=6)

        pictures = ttk.Frame(body)
        pictures.pack(fill="both", expand=True)
        self.art = self._picture(pictures, "Cleaned artwork")
        self.preview = self._picture(pictures, "Forza layers")
        root.protocol("WM_DELETE_WINDOW", self.close)
        root.after(100, self.poll)

    def _choice(self, parent, label, values, default):
        frame = ttk.Frame(parent)
        frame.pack(side="left", padx=(0, 14))
        ttk.Label(frame, text=label).pack(anchor="w")
        variable = tk.StringVar(value=default)
        ttk.Combobox(frame, textvariable=variable, values=list(values), state="readonly", width=14).pack()
        return variable

    def _picture(self, parent, title):
        frame = ttk.LabelFrame(parent, text=title)
        frame.pack(side="left", fill="both", expand=True, padx=4)
        label = ttk.Label(frame, anchor="center")
        label.pack(fill="both", expand=True)
        return label

    def show(self, label, path):
        with Image.open(path) as image:
            image = image.convert("RGBA")
        image.thumbnail((PREVIEW, PREVIEW))
        # Mid-gray shows both black and white artwork.
        backdrop = Image.new("RGBA", image.size, "#808080")
        backdrop.alpha_composite(image)
        label.photo = ImageTk.PhotoImage(backdrop)
        label.configure(image=label.photo)

    def pick_image(self):
        path = filedialog.askopenfilename(filetypes=[("Images", "*.png *.jpg *.jpeg *.bmp *.webp")])
        if path:
            self.start(path)

    def start(self, image=None):
        prompt = self.prompt.get("1.0", "end").strip()
        if not image and not prompt:
            self.status.configure(text="Type a description first.")
            return
        self.stop.clear()
        self.bar.configure(value=0)
        self._busy(True)
        options = dict(
            prompt=None if image else prompt, image=image, provider=self.provider.get(), shape=self.shape.get(),
            quality=self.quality.get(), preset=self.preset.get(), stop=self.stop,
            log=lambda text: self.events.put(("log", text)),
            progress=lambda done, total: self.events.put(("progress", (done, total))),
        )
        self.worker = threading.Thread(target=self._work, args=(options,), daemon=True)
        self.worker.start()

    def _work(self, options):
        try:
            self.events.put(("done", pipeline.make(**options)))
        except DecalError as exc:
            self.events.put(("error", str(exc)))
        except Exception as exc:  # keep the window alive and say what broke
            self.events.put(("error", f"Unexpected {type(exc).__name__}: {exc}"))

    def _busy(self, busy):
        for button in (self.generate, self.from_image):
            button.configure(state="disabled" if busy else "normal")
        self.stop_button.configure(state="normal" if busy else "disabled")

    def poll(self):
        while not self.events.empty():
            kind, value = self.events.get()
            if kind == "log":
                self.status.configure(text=value)
            elif kind == "progress":
                done, total = value
                self.bar.configure(value=done, maximum=total)
                self.status.configure(text=f"Fitting layers: {done}/{total}")
            else:
                self._busy(False)
                if kind == "error":
                    self.status.configure(text=value)
                else:
                    self.finish(value)
        self.root.after(100, self.poll)

    def finish(self, result):
        self.folder = result.folder
        self.open_button.configure(state="normal")
        self.show(self.art, result.art)
        self.show(self.preview, result.preview)
        self.status.configure(
            text=f"Done: {result.json.name}, {result.layers} layers. Import it yourself in forza-painter-fh6 "
            f"with an ungrouped template of at least {result.template_layers} layers."
        )

    def open_folder(self):
        if os.name == "nt":
            os.startfile(self.folder)
        else:
            subprocess.Popen(["open" if sys.platform == "darwin" else "xdg-open", str(self.folder)])

    def close(self):
        self.stop.set()
        if self.worker:
            self.worker.join(timeout=3)  # lets the fitter process be killed
        self.root.destroy()


def main():
    config.load_env()
    root = tk.Tk()
    App(root)
    root.mainloop()
