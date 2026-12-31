using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.Json;
using CommonAtlas.Audio;
using CommonAtlas.Map;
using CommonAtlas.Sim;
using Godot;

namespace CommonAtlas.Ui;

/// <summary>The play screen: the map with its HUD, the event wire, the bottom navigation and its sheets.</summary>
public partial class GameScreen : Control
{
    private Simulation _sim = null!;
    private AudioDirector _audio = null!;
    private MapView _map = null!;
    private MapOverlay _overlay = null!;
    private Sheet _sheet = null!;

    private Label _mapName = null!, _season = null!, _year = null!, _wireKind = null!, _wireText = null!, _toast = null!;
    private Button _play = null!, _speed = null!, _nations = null!, _wars = null!;
    private HBoxContainer _speedRow = null!;
    private BoxContainer _bottom = null!;
    private Control _wire = null!, _nav = null!;
    private EventInfo? _wireEvent;
    private readonly Dictionary<string, ImageTexture> _flags = new();
    private double _toastLeft;
    private int _seasonTick;

    /// <summary>The player asked to go back to the title screen (raised once the world has been saved).</summary>
    public event Action? LeaveRequested;

    public bool SheetOpen => _sheet.IsOpen;

    /// <summary>When on, the camera glides to each headline as it happens (until the player takes the map).</summary>
    public bool FollowNews { get; set; }

    public void Bind(Simulation sim, AudioDirector audio)
    {
        _sim = sim;
        _audio = audio;
    }

    public override void _Ready()
    {
        SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        MouseFilter = MouseFilterEnum.Ignore;

        _map = new MapView();
        _map.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        AddChild(_map);
        _map.Bind(_sim);
        _map.CellTapped += OnCellTapped;

        _overlay = new MapOverlay();
        _overlay.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        AddChild(_overlay);
        _overlay.Bind(_sim, _map);
        // Subscribed after the map so the map has the new world before this screen points at it.
        _sim.WorldOpened += OnWorldOpened;
        _sim.SeasonEnded += OnSeason;
        _sim.SmartCued += OnSmartCue;

        var column = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        column.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        column.AddThemeConstantOverride("separation", 0);
        AddChild(column);

        column.AddChild(BuildTopBar());
        column.AddChild(BuildChips());
        column.AddChild(BuildMapTools());
        // Portrait: the wire sits above the navigation. Landscape: they share one row so the map keeps its height.
        _bottom = new BoxContainer { Vertical = true, MouseFilter = MouseFilterEnum.Ignore };
        _bottom.AddThemeConstantOverride("separation", 0);
        _wire = BuildWire();
        _nav = BuildNav();
        _bottom.AddChild(_wire);
        _bottom.AddChild(_nav);
        column.AddChild(_bottom);

        _sheet = new Sheet();
        AddChild(_sheet);
        _sheet.Closed += () => _map.Select(0);
        Resized += Arrange;
        Arrange();

        _toast = Look.Text("", 13, Look.Ink, Look.BodyBold);
        var toastBox = Look.Surface(Look.Box(Look.GoldPale, 10f, null, 0f, 8f));
        toastBox.AddChild(_toast);
        toastBox.Name = "Toast";
        toastBox.Visible = false;
        toastBox.MouseFilter = MouseFilterEnum.Ignore;
        toastBox.SetAnchorsAndOffsetsPreset(LayoutPreset.CenterTop);
        toastBox.GrowHorizontal = GrowDirection.Both;
        toastBox.OffsetTop = 112;
        AddChild(toastBox);
    }

    // ------------------------------------------------------------------ layout
    private void Arrange()
    {
        bool landscape = Size.X > Size.Y;
        _bottom.Vertical = !landscape;
        _wire.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _wire.CustomMinimumSize = new Vector2(0, landscape ? 52 : 70);
        _wireText.MaxLinesVisible = landscape ? 1 : 2;
        _nav.SizeFlagsHorizontal = landscape ? SizeFlags.ShrinkEnd : SizeFlags.Fill;
        _nav.CustomMinimumSize = new Vector2(landscape ? 330 : 0, 0);
    }

    private Control BuildTopBar()
    {
        var bar = Look.Surface(Look.Bar());
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 8);

        var names = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
        names.AddThemeConstantOverride("separation", -4);
        names.AddChild(Look.Text("ATLAS", 10, Look.Gold, Look.BodyBold));
        _mapName = Look.Title("", 20);
        _mapName.ClipText = true;
        names.AddChild(_mapName);
        row.AddChild(names);

        var date = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        date.AddThemeConstantOverride("separation", -4);
        _season = Look.Text("", 10, Look.TealPale, Look.BodyBold);
        _year = Look.Title("", 20);
        date.AddChild(_season);
        date.AddChild(_year);
        row.AddChild(date);

        _play = Look.Sound(Look.Action("Pause", Look.Tone.Warm, 13), "turn");
        _play.CustomMinimumSize = new Vector2(66, 40);
        _play.Pressed += TogglePlay;
        row.AddChild(_play);

        _speed = Look.Action("2×", Look.Tone.Quiet, 13);
        _speed.CustomMinimumSize = new Vector2(48, 40);
        _speed.Pressed += () => _speedRow.Visible = !_speedRow.Visible;
        row.AddChild(_speed);

        var menu = Look.Sound(Look.Action("Menu", Look.Tone.Quiet, 13), "page");
        menu.Pressed += OpenMenu;
        row.AddChild(menu);

        var safe = SafeTop();
        bar.AddChild(Look.Pad(row, 10, 4 + safe, 10, 4));
        return bar;
    }

    private float SafeTop()
    {
        var window = GetWindow();
        if (window == null) return 0f;
        var area = DisplayServer.GetDisplaySafeArea();
        float scale = GetViewportRect().Size.X > 0 ? window.Size.X / GetViewportRect().Size.X : 1f;
        return OS.HasFeature("mobile") && scale > 0 ? area.Position.Y / scale : 0f;
    }

    private Control BuildChips()
    {
        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row.AddThemeConstantOverride("separation", 8);
        _nations = Look.Action("Nations", Look.Tone.Quiet, 13);
        _nations.Pressed += OpenNations;
        _wars = Look.Action("Wars", Look.Tone.Quiet, 13);
        _wars.Pressed += OpenWars;
        row.AddChild(_nations);
        row.AddChild(_wars);

        _speedRow = new HBoxContainer { Visible = false };
        _speedRow.AddThemeConstantOverride("separation", 4);
        var smart = Look.Action("Smart", Look.Tone.Primary, 12);
        smart.CustomMinimumSize = new Vector2(52, 36);
        smart.TooltipText = "Slows down for stories, hurries through quiet years";
        smart.Pressed += () =>
        {
            _sim.SetSmartMode(true);
            FollowNews = true;
            _speedRow.Visible = false;
            UpdateHud();
        };
        _speedRow.AddChild(smart);
        foreach (int speed in Simulation.Speeds)
        {
            int chosen = speed;
            var option = Look.Action(speed + "×", Look.Tone.Quiet, 12);
            option.CustomMinimumSize = new Vector2(34, 36);
            option.Pressed += () =>
            {
                _sim.SetSmartMode(false);
                _sim.Speed = chosen;
                _speedRow.Visible = false;
                UpdateHud();
            };
            _speedRow.AddChild(option);
        }
        var spacer = new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
        row.AddChild(spacer);
        row.AddChild(_speedRow);
        return Look.Pad(row, 10, 8, 10, 0);
    }

    private Control BuildMapTools()
    {
        // The middle of the screen belongs to the map; only a small tool column sits on it.
        var area = new HBoxContainer { SizeFlagsVertical = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
        area.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore });
        var tools = new VBoxContainer { SizeFlagsVertical = SizeFlags.ShrinkEnd, MouseFilter = MouseFilterEnum.Ignore };
        tools.AddThemeConstantOverride("separation", 6);
        Button Tool(string text, Action onPressed)
        {
            var button = Look.Action(text, Look.Tone.Quiet, 16);
            button.CustomMinimumSize = new Vector2(44, 44);
            button.Pressed += onPressed;
            tools.AddChild(button);
            return button;
        }
        Tool("Night", () => _map.SetNight(!_map.Night)).AddThemeFontSizeOverride("font_size", 11);
        Tool("Fit", () => _map.FitWorld()).AddThemeFontSizeOverride("font_size", 12);
        Tool("+", () => _map.ZoomBy(1.5f));
        Tool("−", () => _map.ZoomBy(1f / 1.5f));
        area.AddChild(tools);
        var padded = Look.Pad(area, 10, 8, 10, 10);
        padded.SizeFlagsVertical = SizeFlags.ExpandFill;
        return padded;
    }

    private Control BuildWire()
    {
        var button = new Button { FocusMode = FocusModeEnum.None, CustomMinimumSize = new Vector2(0, 70) };
        var style = Look.Box(new Color(Look.Deep, 0.95f), 0f, null, 0f, 0f);
        style.BorderColor = new Color(Look.Line, 0.4f);
        style.BorderWidthTop = 1;
        foreach (var state in new[] { "normal", "hover", "pressed", "focus" }) button.AddThemeStyleboxOverride(state, style);
        var words = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        words.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        words.OffsetLeft = 12;
        words.OffsetRight = -12;
        words.OffsetTop = 7;
        words.AddThemeConstantOverride("separation", 1);
        _wireKind = Look.Text("LIVE", 10, Look.Gold, Look.BodyBold);
        _wireText = Look.Title("The atlas opens.", 17);
        _wireText.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _wireText.MaxLinesVisible = 2;
        _wireText.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
        _wireText.AddThemeConstantOverride("line_spacing", -3);
        _wireText.SizeFlagsVertical = SizeFlags.ExpandFill;
        _wireText.VerticalAlignment = VerticalAlignment.Top;
        words.AddChild(_wireKind);
        words.AddChild(_wireText);
        button.AddChild(words);
        button.Pressed += () =>
        {
            if (_wireEvent != null && _wireEvent.Cell >= 0) _map.FocusCell(_wireEvent.Cell);
        };
        return button;
    }

    private Control BuildNav()
    {
        var bar = Look.Surface(Look.Bar());
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 4);
        void Tab(string text, Action onPressed, string sound = "ui")
        {
            var button = Look.Sound(Look.Action(text, Look.Tone.Ghost, 13), sound);
            button.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            button.Pressed += onPressed;
            row.AddChild(button);
        }
        Tab("Live", () => _sheet.Close(), "page");
        Tab("Places", OpenPlaces);
        Tab("Nations", OpenNations);
        Tab("History", OpenHistory, "page");
        Tab("Menu", OpenMenu, "page");
        bar.AddChild(Look.Pad(row, 6, 0, 6, 4));
        return bar;
    }

    // ------------------------------------------------------------------ simulation events
    private void OnWorldOpened()
    {
        _flags.Clear();
        _sheet.Close();
        _mapName.Text = _sim.Header!.MapName;
        _speed.Text = _sim.Speed + "×";
        _wireEvent = _sim.Events.LastOrDefault(e => e.Text.Length > 0);
        _seasonTick = _sim.Frame!.Tick;
        ShowWire();
        UpdateHud();
        // Stories and campaigns open on their own place and people.
        var focus = _sim.Header.Focus;
        int nation = focus?.Nation ?? _sim.Frame?.Player ?? 0;
        if (focus != null && focus.Cell >= 0) _map.FlyTo(_map.CellCentre(focus.Cell), 9f, 0.01f);
        else if (nation != 0 && _map.Shapes.TryGetValue(nation, out var shape)) _map.FlyTo(shape.Anchor, 7f, 0.01f);
    }

    private void OnSeason(List<EventInfo> added)
    {
        // Prefer the news that moves the map: wars, peace, captures, new states.
        var headline = added.LastOrDefault(e => e.Kind is "war" or "peace" or "formation" or "collapse" or "capture" or "founding") ?? added.LastOrDefault();
        // In Smart Mode the clock chooses what the wire shows; other news still lands in History.
        if (headline != null && !(_sim.SmartMode && _sim.Smart?.Cue != null))
        {
            _wireEvent = headline;
            ShowWire();
            if (FollowNews && !_sim.SmartMode && !_sheet.IsOpen && headline.Cell >= 0 && headline.Kind is "war" or "peace" or "formation" or "capture")
                _map.FocusCell(headline.Cell, 8f);
        }
        // A player's order also reports here, without the season turning: only a new season has its sound.
        var frame = _sim.Frame;
        if (frame != null && frame.Tick != _seasonTick)
        {
            _seasonTick = frame.Tick;
            _audio.OnSeason(frame.Tick, added, frame.Player != 0 ? frame.Player : _map.SelectedNation);
        }
        UpdateHud();
    }

    private void ShowWire()
    {
        if (_wireEvent == null) return;
        string place = "";
        var frame = _sim.Frame;
        if (frame != null && _wireEvent.Cell >= 0)
        {
            CityInfo? nearest = null;
            float best = float.MaxValue;
            var at = _map.MapWidth > 0 ? _map.CellCentre(_wireEvent.Cell) : Vector2.Zero;
            foreach (var city in frame.Cities)
            {
                float d = at.DistanceSquaredTo(new Vector2(city.Cell % _sim.Header!.W + 0.5f, city.Cell / _sim.Header.W + 0.5f));
                if (d < best)
                {
                    best = d;
                    nearest = city;
                }
            }
            if (nearest != null && best < 400f) place = nearest.Name.ToUpperInvariant() + " · ";
        }
        _wireKind.Text = place + KindLabel(_wireEvent.Kind) + " · Y" + _wireEvent.Year;
        _wireText.Text = _wireEvent.Text;
    }

    private static string KindLabel(string kind) => kind switch
    {
        "war" => "WAR DECLARED",
        "peace" => "PEACE TREATY",
        "capture" => "CITY TAKEN",
        "formation" => "NEW CHARTER",
        "founding" => "FOUNDING",
        "collapse" => "COLLAPSE",
        "alliance" or "pact" => "PACT",
        "core" => "HOMELAND",
        "world" => "OPENING",
        "" => "NEWS",
        _ => kind.ToUpperInvariant(),
    };

    private void UpdateHud()
    {
        var frame = _sim.Frame;
        if (frame == null) return;
        _season.Text = frame.Season.ToUpperInvariant();
        _year.Text = "Year " + frame.Year;
        _nations.Text = frame.Nations.Count(n => n.Alive && n.Land > 0) + " nations";
        _wars.Text = frame.Wars.Count + (frame.Wars.Count == 1 ? " war" : " wars");
        _play.Text = _sim.Playing ? "Pause" : "Play";
        _speed.Text = _sim.SmartMode ? "Smart" : _sim.Speed + "×";
    }

    /// <summary>Smart Mode picked a story: put it on the wire and take the camera there.</summary>
    private void OnSmartCue(SmartCue cue)
    {
        _wireEvent = new EventInfo { Tick = cue.Tick, Kind = cue.Kind, Text = cue.Text, Cell = cue.Cell };
        ShowWire();
        if (cue.Label.Length > 0) _wireKind.Text = _wireKind.Text.Replace(KindLabel(cue.Kind), cue.Label.ToUpperInvariant());
        if (FollowNews && !_sheet.IsOpen && cue.Cell >= 0) _map.FocusCell(cue.Cell, 8f);
    }

    private void TogglePlay()
    {
        _sim.Playing = !_sim.Playing;
        UpdateHud();
    }

    public void Toast(string text)
    {
        _toast.Text = text;
        GetNode<Control>("Toast").Visible = true;
        _toastLeft = 2.4;
    }

    public override void _Process(double delta)
    {
        if (_toastLeft > 0 && (_toastLeft -= delta) <= 0) GetNode<Control>("Toast").Visible = false;
    }

    /// <summary>Android back / Escape: closes the open sheet. Returns false when there was nothing to close.</summary>
    public bool Back()
    {
        if (_speedRow.Visible)
        {
            _speedRow.Visible = false;
            return true;
        }
        if (!_sheet.IsOpen) return false;
        _sheet.Close();
        return true;
    }

    // ------------------------------------------------------------------ sheets
    private static Color InkOf(NationInfo nation) => nation.Ink.Length >= 3 ? Color.Color8((byte)nation.Ink[0], (byte)nation.Ink[1], (byte)nation.Ink[2]) : Look.Muted;

    private void OnCellTapped(int cell, int owner)
    {
        _speedRow.Visible = false;
        // The original answers a touch on the map: a splash for water, a bell for a city, a flag for land.
        bool water = cell < _sim.Terrain.Length && _sim.Terrain[cell] is 0 or 4;
        bool city = _sim.Frame != null && _sim.Frame.Cities.Any(c => !c.Dormant && c.Cell == cell);
        _audio.SetScene(water ? "water" : "land");
        _audio.PlayEffect(water ? "water" : city ? "bell" : "flag");
        if (owner == 0)
        {
            _sheet.Close();
            return;
        }
        OpenNation(owner, false);
    }

    private void OpenNations()
    {
        var frame = _sim.Frame;
        if (frame == null) return;
        _sheet.HeightShare = 0.58f;
        _sheet.Open("Nations");
        var atWar = new HashSet<int>();
        foreach (var war in frame.Wars)
        {
            atWar.Add(war.A);
            atWar.Add(war.B);
        }
        foreach (var nation in frame.Nations.Where(n => n.Alive && n.Land > 0).OrderByDescending(n => n.Land))
        {
            int id = nation.Id;
            string note = nation.Cities + (nation.Cities == 1 ? " city" : " cities") + (atWar.Contains(id) ? " · at war" : "");
            _sheet.AddRow(nation.Name, note, nation.Land.ToString("N0"), InkOf(nation), () => OpenNation(id, true));
        }
    }

    private void OpenWars()
    {
        var frame = _sim.Frame;
        if (frame == null) return;
        _sheet.HeightShare = 0.5f;
        _sheet.Open("Wars");
        if (frame.Wars.Count == 0) _sheet.AddText("The atlas is at peace this season.", 14, Look.Muted);
        foreach (var war in frame.Wars)
        {
            var a = frame.Nation(war.A);
            var b = frame.Nation(war.B);
            if (a == null || b == null) continue;
            int years = Math.Max(0, (frame.Tick - war.Since) / 4);
            string since = years == 0 ? "began this year" : years == 1 ? "1 year" : years + " years";
            int aid = a.Id;
            _sheet.AddRow(a.Name + " — " + b.Name, since + (war.Cause.Length > 0 ? " · " + war.Cause : ""), "", InkOf(a), () => OpenNation(aid, true));
        }
    }

    private void OpenPlaces()
    {
        var frame = _sim.Frame;
        if (frame == null) return;
        _sheet.HeightShare = 0.58f;
        _sheet.Open("Places");
        foreach (var city in frame.Cities.Where(c => !c.Dormant).OrderBy(c => c.Name))
        {
            var owner = frame.Nation(city.Owner);
            int cell = city.Cell;
            bool capital = owner != null && owner.Capital == city.Id;
            _sheet.AddRow(city.Name, (owner?.Name ?? "Unclaimed") + (capital ? " · capital" : ""), "", owner != null ? InkOf(owner) : Look.Muted, () =>
            {
                _sheet.Close();
                _map.FocusCell(cell, 11f);
            });
        }
    }

    private void OpenHistory()
    {
        _sheet.HeightShare = 0.62f;
        _sheet.Open("History");
        int year = -1;
        int shown = 0;
        for (int i = _sim.Events.Count - 1; i >= 0 && shown < 160; i--)
        {
            var e = _sim.Events[i];
            if (e.Text.Length == 0) continue;
            if (e.Year != year)
            {
                year = e.Year;
                _sheet.AddHeading("Year " + year);
            }
            int cell = e.Cell;
            _sheet.AddRow(e.Text, KindLabel(e.Kind), "", null, () =>
            {
                if (cell < 0) return;
                _sheet.Close();
                _map.FocusCell(cell);
            }).GetChild<HBoxContainer>(0).GetChild<VBoxContainer>(0).GetChild<Label>(0).AddThemeFontSizeOverride("font_size", 13);
            shown++;
        }
        if (shown == 0) _sheet.AddText("Nothing has happened yet.", 14, Look.Muted);
    }

    private void OpenNation(int id, bool fly)
    {
        var frame = _sim.Frame;
        var nation = frame?.Nation(id);
        if (nation == null) return;
        _sheet.HeightShare = 0.52f;
        _sheet.Open(nation.Name);
        _map.Select(id);
        if (fly && _map.Shapes.TryGetValue(id, out var shape))
        {
            float fit = Mathf.Clamp(Mathf.Min(Size.X, Size.Y * 0.45f) / (Mathf.Sqrt(shape.Area) * 2.2f), 3.5f, 16f);
            _map.FlyTo(shape.Anchor + new Vector2(0, Size.Y * 0.2f / fit), fit);
        }

        var head = new HBoxContainer();
        head.AddThemeConstantOverride("separation", 12);
        var flag = new TextureRect { CustomMinimumSize = new Vector2(84, 56), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered };
        head.AddChild(flag);
        var facts = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        facts.AddThemeConstantOverride("separation", 0);
        facts.AddChild(Look.Text(Join(" · ", nation.Culture, Capitalise(nation.Doctrine), nation.Government), 13, Look.Muted));
        var capital = frame!.Cities.FirstOrDefault(c => c.Id == nation.Capital);
        facts.AddChild(Look.Text(capital != null ? "Capital: " + capital.Name : "No capital", 13, Look.Mist));
        head.AddChild(facts);
        _sheet.Body.AddChild(head);
        LoadFlag(id, flag);

        var stats = new HBoxContainer();
        stats.AddThemeConstantOverride("separation", 8);
        void Stat(string name, string value)
        {
            var box = Look.Surface(Look.Box(new Color(1f, 1f, 1f, 0.05f), 10f, new Color(1f, 1f, 1f, 0.08f), 1f, 8f));
            box.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            var column = new VBoxContainer();
            column.AddThemeConstantOverride("separation", -2);
            column.AddChild(Look.Text(name.ToUpperInvariant(), 10, Look.Gold, Look.BodyBold));
            column.AddChild(Look.Title(value, 20));
            box.AddChild(column);
            stats.AddChild(box);
        }
        Stat("Land", nation.Land.ToString("N0"));
        Stat("Cities", nation.Cities.ToString());
        Stat("Gold", Math.Floor(nation.Gold).ToString("N0"));
        Stat("Morale", Math.Round(nation.Ce) + "%");
        _sheet.Body.AddChild(stats);

        AddOrders(frame, nation);

        var wars = frame.Wars.Where(w => w.A == id || w.B == id).ToList();
        if (wars.Count > 0)
        {
            _sheet.AddHeading("At war with");
            foreach (var war in wars)
            {
                var other = frame.Nation(war.A == id ? war.B : war.A);
                if (other == null) continue;
                int oid = other.Id;
                _sheet.AddRow(other.Name, "since year " + (war.Since / 4 + 1), "", InkOf(other), () => OpenNation(oid, true));
            }
        }
        var allies = frame.Alliances.Where(p => p.A == id || p.B == id).Select(p => frame.Nation(p.A == id ? p.B : p.A)).Where(n => n != null).ToList();
        if (allies.Count > 0)
        {
            _sheet.AddHeading("Pacts");
            foreach (var ally in allies)
            {
                int oid = ally!.Id;
                _sheet.AddRow(ally.Name, "defensive pact", "", InkOf(ally), () => OpenNation(oid, true));
            }
        }
        var cities = frame.Cities.Where(c => c.Owner == id && !c.Dormant).ToList();
        if (cities.Count > 0)
        {
            _sheet.AddHeading("Cities");
            foreach (var city in cities)
            {
                int cell = city.Cell;
                _sheet.AddRow(city.Name, city.Id == nation.Capital ? "capital" : city.Core == id ? "core city" : "occupied", "", null, () => _map.FocusCell(cell, 11f));
            }
        }
    }

    /// <summary>The orders available on a nation's sheet: take command, or diplomacy with the player's nation.</summary>
    private void AddOrders(FrameData frame, NationInfo nation)
    {
        int id = nation.Id;
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 6);
        void Order(string text, Look.Tone tone, string type, Dictionary<string, object?> args)
        {
            var button = Look.Action(text, tone, 12);
            button.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            button.Pressed += () => _sim.Command(type, args, result =>
            {
                Toast(result.Message);
                if (result.Ok && IsInstanceValid(this)) OpenNation(id, false);
            });
            row.AddChild(button);
        }
        if (frame.Player == 0)
        {
            if (!nation.IsTown) Order("Take command", Look.Tone.Primary, "possess", new() { ["nation"] = id });
        }
        else if (frame.Player == id)
        {
            Order("Train the army · 20 gold", Look.Tone.Quiet, "upgrade", new());
            Order("Stand down", Look.Tone.Quiet, "possess", new() { ["nation"] = 0 });
        }
        else
        {
            bool atWar = frame.Wars.Any(w => (w.A == id && w.B == frame.Player) || (w.B == id && w.A == frame.Player));
            bool allied = frame.Alliances.Any(p => (p.A == id && p.B == frame.Player) || (p.B == id && p.A == frame.Player));
            if (atWar) Order("Offer peace", Look.Tone.Primary, "peace", new() { ["nation"] = id });
            else
            {
                Order("Declare war", Look.Tone.Warm, "war", new() { ["nation"] = id });
                Order(allied ? "End alliance" : "Propose alliance", Look.Tone.Quiet, "ally", new() { ["nation"] = id });
            }
        }
        if (row.GetChildCount() > 0) _sheet.Body.AddChild(row);
        else row.QueueFree();
        if (frame.Player == id)
            _sheet.AddText("You command this nation. Open another nation to deal with it.", 12, Look.Muted);
    }

    private static string Capitalise(string text) => text.Length == 0 ? "" : char.ToUpperInvariant(text[0]) + text.Substring(1);

    private static string Join(string separator, params string[] parts) => string.Join(separator, parts.Where(p => !string.IsNullOrEmpty(p)));

    private void LoadFlag(int id, TextureRect target)
    {
        string key = _sim.Header!.Seed + ":" + id;
        if (_flags.TryGetValue(key, out var cached))
        {
            target.Texture = cached;
            return;
        }
        _sim.Ask(host => host.Flag(id), svg =>
        {
            if (svg.Length == 0 || !IsInstanceValid(target)) return;
            var image = new Image();
            if (image.LoadSvgFromString(svg, 3f) != Error.Ok) return;
            var texture = ImageTexture.CreateFromImage(image);
            _flags[key] = texture;
            target.Texture = texture;
        });
    }

    private void OpenMenu()
    {
        _sheet.HeightShare = 0.6f;
        _sheet.Open("Game menu");
        Look.Sound(_sheet.AddRow(_sim.Playing ? "Pause" : "Resume", "Seasons advance at " + _sim.Speed + "× speed", "", null, () =>
        {
            TogglePlay();
            _sheet.Close();
        }), "turn");
        Look.Sound(_sheet.AddRow("Advance one season", "Step the world while paused", "", null, () => _sim.AdvanceOneSeason()), "turn");
        Look.Sound(_sheet.AddRow("Save now", "Writes the quick save", "", null, () => Save("user://quicksave.json", "Saved.")), "seal");
        _sheet.AddHeading("Sound");
        foreach (var item in _audio.Switches())
        {
            // These rows stay silent, as the original's sound desk does; switching effects on answers with the seal.
            Look.Sound(_sheet.AddRow(item.Name, item.Note, item.On ? "On" : "Off", null, () =>
            {
                item.Flip();
                OpenMenu();
            }), "");
        }
        _sheet.AddHeading("Map");
        string[] layers = { "Political", "Terrain", "Provinces" };
        for (int i = 0; i < layers.Length; i++)
        {
            int layer = i;
            _sheet.AddRow(layers[i] + " map", "", _map.Layer == i ? "On" : "", null, () =>
            {
                _map.SetLayer(layer);
                OpenMenu();
            });
        }
        _sheet.AddRow("Labels", "Nation and city names", _overlay.ShowLabels ? "On" : "Off", null, () =>
        {
            _overlay.ShowLabels = !_overlay.ShowLabels;
            _overlay.QueueRedraw();
            OpenMenu();
        });
        _sheet.AddRow("Night atlas", "", _map.Night ? "On" : "Off", null, () =>
        {
            _map.SetNight(!_map.Night);
            OpenMenu();
        });
        _sheet.AddHeading("World");
        var header = _sim.Header;
        if (header != null)
            _sheet.AddText($"{header.MapName} · seed “{header.Seed}” · {header.W}×{header.H} cells · a season takes about {_sim.AverageSeasonMs:F0} ms", 12, Look.Muted);
        Look.Sound(_sheet.AddRow("Leave to title", "The world is saved first", "", null, Leave), "page");
    }

    /// <summary>Pauses, writes the autosave and then hands control back to the title screen.</summary>
    public void Leave()
    {
        _sim.Playing = false;
        if (_sim.Header == null) LeaveRequested?.Invoke();
        else Save("user://autosave.json", "", () => LeaveRequested?.Invoke());
    }

    /// <summary>Writes a save in the original campaign format (world plus this screen's view).</summary>
    public void Save(string path, string message, Action? done = null)
    {
        if (_sim.Header == null) return;
        string view = JsonSerializer.Serialize(new Dictionary<string, object>
        {
            ["selected"] = _map.SelectedNation,
            ["speed"] = _sim.Speed,
            ["playing"] = _sim.Playing,
            ["labels"] = _overlay.ShowLabels,
            ["layer"] = _map.Layer == 1 ? "terrain" : _map.Layer == 2 ? "regions" : "political",
        });
        _sim.SaveTo(path, view, ok =>
        {
            if (message.Length > 0) Toast(ok ? message : "The save could not be written.");
            done?.Invoke();
        });
    }
}
