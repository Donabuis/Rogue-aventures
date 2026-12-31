using System;
using System.Collections.Generic;
using System.Text.Json;
using CommonAtlas.Audio;
using CommonAtlas.Sim;
using Godot;

namespace CommonAtlas.Ui;

/// <summary>The title screen: a painting, the masthead and the ways to start or resume a world.</summary>
public partial class TitleScreen : Control
{
    private Simulation _sim = null!;
    private AudioDirector _audio = null!;
    private Sheet _sheet = null!;
    private VBoxContainer _menu = null!;
    private HBoxContainer _sound = null!;
    private Label _credit = null!, _status = null!;
    private TextureRect _painting = null!;
    private readonly RandomNumberGenerator _random = new();

    /// <summary>Start options chosen by the player (see host-bridge.mjs, open()). The flag asks for Smart Mode pacing.</summary>
    public event Action<Dictionary<string, object?>, bool>? StartRequested;
    /// <summary>Resume the save at this path.</summary>
    public event Action<string>? ResumeRequested;
    /// <summary>Open the shipped story with this file name.</summary>
    public event Action<string>? StoryRequested;

    public void Bind(Simulation sim, AudioDirector audio)
    {
        _sim = sim;
        _audio = audio;
        sim.CatalogueReady += BuildMenu;
    }

    public override void _Ready()
    {
        SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        _random.Randomize();

        _painting = new TextureRect
        {
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCovered,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        _painting.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        AddChild(_painting);

        // Darken towards the bottom so the menu reads on any painting.
        var shade = new TextureRect { MouseFilter = MouseFilterEnum.Ignore, ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale };
        var gradient = new Gradient { Offsets = new[] { 0f, 0.38f, 0.62f, 1f }, Colors = new[] { new Color(Look.Night, 0.50f), new Color(Look.Night, 0.30f), new Color(Look.Night, 0.86f), new Color(Look.Night, 0.98f) } };
        shade.Texture = new GradientTexture2D { Gradient = gradient, FillFrom = new Vector2(0, 0), FillTo = new Vector2(0, 1), Width = 8, Height = 256 };
        shade.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        AddChild(shade);

        var scroll = new ScrollContainer { HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled };
        scroll.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        AddChild(scroll);

        var column = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsVertical = SizeFlags.ExpandFill, Alignment = BoxContainer.AlignmentMode.End };
        column.AddThemeConstantOverride("separation", 0);
        var centred = new CenterContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsVertical = SizeFlags.ExpandFill };
        var limit = new MarginContainer { CustomMinimumSize = new Vector2(380, 0) };
        limit.AddChild(column);
        centred.AddChild(limit);
        scroll.AddChild(centred);

        var kicker = Look.Text("C O M M O N", 15, Look.Cream, Look.BodyBold);
        kicker.HorizontalAlignment = HorizontalAlignment.Center;
        var masthead = Look.Title("ATLAS", 92);
        masthead.HorizontalAlignment = HorizontalAlignment.Center;
        masthead.AddThemeConstantOverride("line_spacing", -18);
        var motto = Look.Text("✦   A LIVING WORLD IN YOUR POCKET   ✦", 10, Look.Gold, Look.BodyBold);
        motto.HorizontalAlignment = HorizontalAlignment.Center;
        column.AddChild(Look.Pad(kicker, 0, 36, 0, 0));
        column.AddChild(Look.Pad(masthead, 0, -16, 0, 0));
        column.AddChild(Look.Pad(motto, 0, -10, 0, 22));

        var card = Look.Surface(Look.Card(10f));
        _menu = new VBoxContainer();
        _menu.AddThemeConstantOverride("separation", 6);
        card.AddChild(_menu);
        column.AddChild(Look.Pad(card, 14, 0, 14, 0));

        _status = Look.Text("Preparing the rules…", 12, Look.Muted);
        _status.HorizontalAlignment = HorizontalAlignment.Center;
        _menu.AddChild(Look.Pad(_status, 0, 18, 0, 18));

        _sound = new HBoxContainer();
        _sound.AddThemeConstantOverride("separation", 6);
        column.AddChild(Look.Pad(_sound, 14, 6, 14, 0));
        BuildSound();

        _credit = Look.Text("", 11, new Color(Look.Cream, 0.8f));
        _credit.HorizontalAlignment = HorizontalAlignment.Center;
        _credit.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        column.AddChild(Look.Pad(_credit, 18, 12, 18, 14));

        _sheet = new Sheet { HeightShare = 0.7f };
        AddChild(_sheet);

        HangPainting();
        if (_sim.Ready) BuildMenu();
    }

    /// <summary>Android back / Escape. Returns false when nothing was open.</summary>
    public bool Back()
    {
        if (!_sheet.IsOpen) return false;
        _sheet.Close();
        return true;
    }

    public void ShowStatus(string text)
    {
        _sheet.Close();
        foreach (var child in _menu.GetChildren()) child.QueueFree();
        var label = Look.Text(text, 13, Look.Cream);
        label.HorizontalAlignment = HorizontalAlignment.Center;
        label.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _menu.AddChild(Look.Pad(label, 8, 22, 8, 22));
    }

    public void Reset()
    {
        HangPainting();
        BuildMenu();
        BuildSound();
    }

    // ------------------------------------------------------------------ painting
    private void HangPainting()
    {
        try
        {
            using var file = FileAccess.Open("res://assets/art/paintings/paintings.json", FileAccess.ModeFlags.Read);
            if (file == null) return;
            using var doc = JsonDocument.Parse(file.GetAsText());
            var all = doc.RootElement;
            int count = all.GetArrayLength();
            if (count == 0) return;
            var pick = all[(int)(_random.Randi() % (uint)count)];
            string name = pick.GetProperty("file").GetString() ?? "";
            var texture = GD.Load<Texture2D>("res://assets/art/paintings/" + name);
            if (texture == null) return;
            _painting.Texture = texture;
            string shortTitle = pick.TryGetProperty("short", out var s) ? s.GetString() ?? "" : "";
            string artist = pick.TryGetProperty("artist", out var a) ? a.GetString() ?? "" : "";
            string year = pick.TryGetProperty("year", out var y) ? y.GetString() ?? "" : "";
            string credit = pick.TryGetProperty("credit", out var c) ? c.GetString() ?? "" : "";
            _credit.Text = $"{shortTitle} · {artist}, {year}\n{credit}";
        }
        catch (Exception e)
        {
            GD.PushWarning("Painting could not be shown: " + e.Message);
        }
    }

    // ------------------------------------------------------------------ menu
    private Button Row(string title, string subtitle, Action onPressed, bool primary = false)
    {
        var button = new Button { FocusMode = FocusModeEnum.None, CustomMinimumSize = new Vector2(0, primary ? 70 : 58) };
        var normal = primary ? Look.Box(new Color("1d4a52"), 12f, new Color(Look.TealPale, 0.6f)) : Look.Box(new Color(1f, 1f, 1f, 0.035f), 12f, new Color(1f, 1f, 1f, 0.06f));
        var pressed = Look.Box(new Color(1f, 1f, 1f, 0.14f), 12f, new Color(Look.Gold, 0.6f));
        button.AddThemeStyleboxOverride("normal", normal);
        button.AddThemeStyleboxOverride("hover", normal);
        button.AddThemeStyleboxOverride("pressed", pressed);
        button.AddThemeStyleboxOverride("focus", new StyleBoxEmpty());
        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        row.OffsetLeft = 14;
        row.OffsetRight = -12;
        var words = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsVertical = SizeFlags.ShrinkCenter, MouseFilter = MouseFilterEnum.Ignore };
        words.AddThemeConstantOverride("separation", -3);
        if (primary) words.AddChild(Look.Text(title == "Continue" ? "WELCOME BACK" : "SMART MODE", 10, Look.TealPale, Look.BodyBold));
        words.AddChild(Look.Title(title, primary ? 22 : 21));
        words.AddChild(Look.Text(subtitle, 12, primary ? Look.Mist : Look.Muted));
        row.AddChild(words);
        var arrow = Look.Text("›", 24, new Color(Look.Cream, 0.7f));
        arrow.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        row.AddChild(arrow);
        button.AddChild(row);
        button.Pressed += onPressed;
        _menu.AddChild(button);
        return button;
    }

    /// <summary>The sound switches under the menu: music, landscape and effects, each on or off.</summary>
    private void BuildSound()
    {
        foreach (var child in _sound.GetChildren()) child.QueueFree();
        foreach (var item in _audio.Switches())
        {
            var button = Look.Sound(Look.Action(item.Name + (item.On ? " on" : " off"), Look.Tone.Ghost, 11), "");
            button.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            button.Pressed += () =>
            {
                item.Flip();
                BuildSound();
            };
            _sound.AddChild(button);
        }
    }

    private void BuildMenu()
    {
        foreach (var child in _menu.GetChildren()) child.QueueFree();
        var catalogue = _sim.Catalogue;
        if (FileAccess.FileExists("user://autosave.json"))
            Look.Sound(Row("Continue", "Return to the world you left", () => ResumeRequested?.Invoke("user://autosave.json"), true), "page");
        var europe = catalogue.Worlds.Find(w => w.Id == "europe");
        Row("Watch in Smart Mode", "Europe · New world", () => Start(new() { ["mapId"] = "europe", ["seed"] = europe?.Seed ?? "Atlas" }, true), !FileAccess.FileExists("user://autosave.json"));
        Look.Sound(Row("Choose a story", "Royal courts, treaties and long roads home", OpenStories), "page");
        Row("Prebuilt world", "Europe, Earth and island realms", OpenWorlds);
        Row("Established nations", "Generate a map with 8–48 nations", OpenGenerated);
        Row("Campaigns", "Take a council through a charter", OpenCampaigns);
        if (FileAccess.FileExists("user://quicksave.json"))
            Look.Sound(Row("Quick save", "Load the save made from the game menu", () => ResumeRequested?.Invoke("user://quicksave.json")), "page");
    }

    private void Start(Dictionary<string, object?> options, bool smart = false)
    {
        _sheet.Close();
        StartRequested?.Invoke(options, smart);
    }

    /// <summary>Starts a world as if the player had chosen it (used by scripted runs).</summary>
    public void EmitStart(Dictionary<string, object?> options, bool smart = false) => Start(options, smart);

    private void OpenStories()
    {
        _sheet.Open("Choose a story");
        List<StoryInfo> stories;
        try
        {
            stories = CommonAtlas.Sim.Json.Parse<List<StoryInfo>>(FileAccess.GetFileAsString("res://stories/index.json"));
        }
        catch (JsonException)
        {
            stories = new List<StoryInfo>();
        }
        if (stories.Count == 0) _sheet.AddText("No stories are installed.", 14, Look.Muted);
        foreach (var story in stories)
        {
            var entry = story;
            _sheet.AddHeading(story.Parties);
            _sheet.AddText(story.Title, 20, Look.Cream, Look.Display);
            _sheet.AddText(story.Blurb, 12, Look.Muted);
            var open = Look.Sound(Look.Action(story.Action, Look.Tone.Quiet, 13), "page");
            open.Pressed += () =>
            {
                _sheet.Close();
                StoryRequested?.Invoke(entry.File);
            };
            _sheet.Body.AddChild(open);
        }
    }

    private void OpenWorlds()
    {
        _sheet.Open("Prebuilt world");
        foreach (var world in _sim.Catalogue.Worlds)
        {
            var entry = world;
            _sheet.AddHeading(world.Style);
            Look.Sound(_sheet.AddRow(world.Name, "Seed “" + world.Seed + "”", "Watch", null, () => Start(new() { ["mapId"] = entry.Id, ["seed"] = entry.Seed })), "page");
            _sheet.AddText(world.Brief, 12, Look.Muted);
            if (world.Id == "earth")
                Look.Sound(_sheet.AddRow("Earth, large scale", "The same world on a finer grid", "Watch", null, () => Start(new() { ["mapId"] = "earth", ["seed"] = entry.Seed, ["large"] = true })), "page");
        }
    }

    private void OpenGenerated()
    {
        _sheet.Open("Established nations");
        _sheet.AddText("A new map is drawn from the seed. Larger worlds take longer to prepare and to simulate.", 12, Look.Muted);
        var seed = new LineEdit { PlaceholderText = "Seed (leave empty for the default)", MaxLength = 64, CustomMinimumSize = new Vector2(0, 44) };
        seed.AddThemeFontOverride("font", Look.Body);
        seed.AddThemeFontSizeOverride("font_size", 15);
        seed.AddThemeStyleboxOverride("normal", Look.Box(new Color(0f, 0f, 0f, 0.3f), 10f, new Color(Look.Line, 0.5f), 1f, 10f));
        seed.AddThemeStyleboxOverride("focus", Look.Box(new Color(0f, 0f, 0f, 0.3f), 10f, Look.Gold, 1f, 10f));
        seed.AddThemeColorOverride("font_color", Look.Cream);
        _sheet.Body.AddChild(seed);
        foreach (var kind in _sim.Catalogue.Wild)
        {
            var entry = kind;
            _sheet.AddHeading(kind.Name);
            _sheet.AddText(kind.Brief, 12, Look.Muted);
            var sizes = new HBoxContainer();
            sizes.AddThemeConstantOverride("separation", 6);
            foreach (var size in _sim.Catalogue.Sizes)
            {
                var chosen = size;
                var button = Look.Sound(Look.Action(size.Name, Look.Tone.Quiet, 12), "page");
                button.SizeFlagsHorizontal = SizeFlags.ExpandFill;
                button.TooltipText = $"{size.W}×{size.H} cells, about {size.Nations} nations";
                button.Pressed += () =>
                {
                    string typed = seed.Text.Trim();
                    Start(new() { ["mapId"] = entry.Id, ["seed"] = typed.Length > 0 ? typed : entry.Seed, ["size"] = chosen.Id });
                };
                sizes.AddChild(button);
            }
            _sheet.Body.AddChild(sizes);
        }
    }

    private void OpenCampaigns()
    {
        _sheet.Open("Campaigns");
        foreach (var scenario in _sim.Catalogue.Scenarios)
        {
            var entry = scenario;
            _sheet.AddHeading(scenario.Style);
            _sheet.AddText(scenario.Name, 20, Look.Cream, Look.Display);
            _sheet.AddText(scenario.Brief, 12, Look.Muted);
            var actions = new HBoxContainer();
            actions.AddThemeConstantOverride("separation", 8);
            var play = Look.Sound(Look.Action("Take command", Look.Tone.Primary, 13), "page");
            play.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            play.Pressed += () => Start(new() { ["scenario"] = entry.Id, ["play"] = true });
            var watch = Look.Sound(Look.Action("Watch", Look.Tone.Quiet, 13), "page");
            watch.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            watch.Pressed += () => Start(new() { ["scenario"] = entry.Id, ["play"] = false });
            actions.AddChild(play);
            actions.AddChild(watch);
            _sheet.Body.AddChild(actions);
        }
    }
}
