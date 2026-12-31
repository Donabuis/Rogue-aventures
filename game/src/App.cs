using System;
using System.Collections.Generic;
using System.Text.Json;
using CommonAtlas.Audio;
using CommonAtlas.Sim;
using CommonAtlas.Ui;
using Godot;

namespace CommonAtlas;

/// <summary>Root of the game: owns the simulation and switches between the title and the play screen.</summary>
public partial class App : Control
{
    private Simulation _sim = null!;
    private AudioDirector _audio = null!;
    private TitleScreen _title = null!;
    private GameScreen _game = null!;
    private bool _smartStart;
    private bool _startPaused;
    private string _resumeView = "";
    private Walkthrough? _walkthrough;

    public override void _Ready()
    {
        GetTree().AutoAcceptQuit = false;
        GetTree().QuitOnGoBack = false;
        GetWindow().SizeChanged += FitScale;
        FitScale();

        _sim = new Simulation { Name = "Simulation" };
        AddChild(_sim);

        // Before the screens, so it hears every button they make. The title's music starts here.
        _audio = new AudioDirector { Name = "Audio" };
        AddChild(_audio);

        _game = new GameScreen { Name = "Game", Visible = false };
        _game.Bind(_sim, _audio);
        AddChild(_game);

        _title = new TitleScreen { Name = "Title" };
        _title.Bind(_sim, _audio);
        AddChild(_title);

        _title.StartRequested += (options, smart) =>
        {
            _smartStart = smart;
            _resumeView = "";
            // A campaign you command waits for your first order, as in the original.
            _startPaused = options.TryGetValue("scenario", out var scenario) && scenario != null
                && options.TryGetValue("play", out var play) && play is true;
            _title.ShowStatus("Drawing the map and seating the councils…");
            _sim.Open(options);
        };
        _title.ResumeRequested += Resume;
        _title.StoryRequested += file =>
        {
            _smartStart = false;
            _resumeView = "{}";
            _title.ShowStatus("Opening the story…");
            _sim.OpenStory(file);
        };
        _game.LeaveRequested += ShowTitle;
        _sim.WorldOpened += OnWorldOpened;
        _sim.Failed += message =>
        {
            GD.PushError(message);
            if (_title.Visible) _title.ShowStatus("The world could not be started.\n" + message);
            else _game.Toast(message);
        };

        var args = OS.GetCmdlineUserArgs();
        if (args.Length > 0)
        {
            _walkthrough = new Walkthrough(this, _sim, _title, _game, args);
            AddChild(_walkthrough);
        }
    }

    /// <summary>
    /// Sizes the interface in density-independent units, so text and buttons have the same physical
    /// size in portrait and landscape and on phones and tablets (a phone is about 400 units wide).
    /// </summary>
    private void FitScale()
    {
        var window = GetWindow();
        Vector2 size = window.Size;
        if (size.X < 1 || size.Y < 1) return;
        float scale = 1f;
        if (OS.HasFeature("mobile"))
        {
            scale = Mathf.Clamp(DisplayServer.ScreenGetDpi() / 160f, 1f, 5f);
            float shortSide = Mathf.Min(size.X, size.Y);
            if (shortSide / scale < 340f) scale = shortSide / 340f;
        }
        window.ContentScaleSize = new Vector2I(Mathf.RoundToInt(size.X / scale), Mathf.RoundToInt(size.Y / scale));
    }

    private void Resume(string path)
    {
        using var file = FileAccess.Open(path, FileAccess.ModeFlags.Read);
        if (file == null)
        {
            _title.ShowStatus("That save could not be opened.");
            return;
        }
        string text = file.GetAsText();
        _smartStart = false;
        try
        {
            using var doc = JsonDocument.Parse(text);
            _resumeView = doc.RootElement.TryGetProperty("view", out var view) ? view.GetRawText() : "";
        }
        catch (JsonException)
        {
            _title.ShowStatus("That save is damaged and could not be read.");
            return;
        }
        _title.ShowStatus("Opening the saved world…");
        _sim.LoadSave(text);
    }

    private void OnWorldOpened()
    {
        int speed = 2;
        bool playing = !_startPaused;
        _startPaused = false;
        if (_resumeView.Length > 0)
        {
            try
            {
                using var doc = JsonDocument.Parse(_resumeView);
                if (doc.RootElement.TryGetProperty("speed", out var s) && s.ValueKind == JsonValueKind.Number && Array.IndexOf(Simulation.Speeds, s.GetInt32()) >= 0) speed = s.GetInt32();
                // A resumed world waits for the player.
                playing = false;
            }
            catch (JsonException) { }
        }
        _sim.Speed = speed;
        _sim.Playing = playing;
        _audio.SetScene("land");
        _title.Visible = false;
        _game.Visible = true;
        _game.FollowNews = _smartStart;
        if (_smartStart) _sim.SetSmartMode(true);
    }

    private void ShowTitle()
    {
        _sim.Playing = false;
        _audio.SetScene("menu");
        _game.Visible = false;
        _title.Visible = true;
        _title.Reset();
    }

    public override void _Notification(int what)
    {
        if (what == NotificationWMGoBackRequest) Back();
        else if (what == NotificationWMCloseRequest)
        {
            SaveIfPlaying();
            // Give the save a moment to reach the disk before the process ends.
            GetTree().CreateTimer(0.35).Timeout += Quit;
        }
        else if (what == NotificationApplicationPaused) SaveIfPlaying();
    }

    public override void _UnhandledInput(InputEvent @event)
    {
        if (@event is InputEventKey { Pressed: true, Echo: false, Keycode: Key.Escape })
        {
            Back();
            GetViewport().SetInputAsHandled();
        }
    }

    private void SaveIfPlaying()
    {
        if (_game.Visible && _sim.Header != null) _game.Save("user://autosave.json", "");
    }

    private void Back()
    {
        if (_game.Visible)
        {
            if (!_game.Back()) _game.Leave();
        }
        else if (!_title.Back())
        {
            Quit();
        }
    }

    /// <summary>Ends the app once the sound has been put away.</summary>
    public void Quit() => _audio.Close(() => GetTree().Quit());
}
