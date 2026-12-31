using System;
using System.Collections.Generic;
using System.Text.Json;
using System.Text.Json.Nodes;
using CommonAtlas.Sim;
using CommonAtlas.Ui;
using Godot;

namespace CommonAtlas.Audio;

/// <summary>
/// The game's sound, played the way the web edition plays it (dominion-feedback.mjs and
/// sound-desk.mjs): two scores taking turns, a wind and a water bed under the map, and one-shot
/// effects for buttons, map taps and each season's news. The files are rendered from the original
/// synthesis code by tools/audio/render.mjs; the manifest beside them carries each one's level.
/// </summary>
public partial class AudioDirector : Node
{
    private const string Folder = "res://assets/audio/";
    private const string SettingsPath = "user://settings.json";
    private const string HeardKey = "sound_heard";

    // The original player's mix and timing.
    private const float TapGain = 0.68f;
    private const float HeadlineGain = 0.86f;
    /// <summary>Seconds that must pass between two ordinary effects, and between two headlines.</summary>
    private const double TapSpacing = 0.075, HeadlineSpacing = 2.45;
    /// <summary>Silence between two scores: the original rests 0.16 s once its scheduler notices the end.</summary>
    private const double Rest = 0.24;
    /// <summary>Time constants, in seconds, of the landscape fading in or out and of the water following the scene.</summary>
    private const float AirGlide = 0.2f, WaterGlide = 0.63f;

    /// <summary>What each kind of news sounds like and how much it matters (the original's seasonCue table).</summary>
    private static readonly Dictionary<string, (int Rank, string Sound)> Headlines = new()
    {
        ["formation"] = (10, "bell"),
        ["collapse"] = (9, "rumble"),
        ["revolt"] = (8, "flag"),
        ["peace"] = (7, "seal"),
        ["war"] = (6, "rumble"),
        ["independence"] = (6, "flag"),
        ["alliance"] = (5, "seal"),
        ["founding"] = (5, "bell"),
        ["succession"] = (5, "bell"),
        ["capture"] = (4, "flag"),
        ["marriage"] = (4, "bell"),
        ["petition"] = (2, "ink"),
        ["embassy"] = (2, "ink"),
    };

    private sealed record Sound(AudioStream Stream, float Gain, string Credit);

    /// <summary>One of the sound switches as a menu lists it.</summary>
    public readonly record struct Switch(string Name, string Note, bool On, Action Flip);

    private readonly Dictionary<string, Sound> _effects = new();
    private readonly List<Sound> _scores = new();
    private Sound? _windBed, _waterBed;

    private AudioStreamPlayer _music = null!, _wind = null!, _water = null!;
    private readonly AudioStreamPlayer[] _voices = new AudioStreamPlayer[8];
    private readonly double[] _voiceStarted = new double[8];

    private bool _musicOn = true, _ambienceOn = true, _effectsOn = true;
    private bool _suspended, _bedsPaused;
    private Action? _afterClose;
    private ulong _closedAt;
    private int _score;
    /// <summary>Seconds of play so far: the mixer's time, which is not the wall clock when a run is recorded.</summary>
    private double _clock;
    private double _rest = 0.085;
    private float _air, _tide, _tideTarget = WaterLevel("menu");
    private double _lastTap = -10, _lastHeadline = -10;

    public bool MusicOn
    {
        get => _musicOn;
        set => Set(ref _musicOn, value);
    }

    /// <summary>The wind and water beds (the original's "Landscape" channel).</summary>
    public bool AmbienceOn
    {
        get => _ambienceOn;
        set => Set(ref _ambienceOn, value);
    }

    public bool EffectsOn
    {
        get => _effectsOn;
        set
        {
            Set(ref _effectsOn, value);
            // The original's sound desk answers with the seal when effects come on.
            PlayEffect("seal");
        }
    }

    /// <summary>Composer and title of the score that is playing or comes next.</summary>
    public string NowPlaying => _scores.Count > 0 ? _scores[_score].Credit : "";

    public Switch[] Switches() => new[]
    {
        new Switch("Music", NowPlaying, MusicOn, () => MusicOn = !MusicOn),
        new Switch("Landscape", "Wind and water under the map", AmbienceOn, () => AmbienceOn = !AmbienceOn),
        new Switch("Effects", "Buttons, the map and the season's news", EffectsOn, () => EffectsOn = !EffectsOn),
    };

    public override void _Ready()
    {
        LoadSounds();
        LoadSettings();
        _music = Player("Music");
        _wind = Player("Wind");
        _water = Player("Water");
        for (int i = 0; i < _voices.Length; i++) _voices[i] = Player("Effect" + i);
        _music.Finished += () =>
        {
            _score = (_score + 1) % _scores.Count;
            _rest = Rest;
        };
        if (_windBed != null && _waterBed != null)
        {
            // Both beds start silent and rise, as the original's do.
            _wind.Stream = _windBed.Stream;
            _water.Stream = _waterBed.Stream;
            _wind.VolumeLinear = _water.VolumeLinear = 0f;
            _wind.Play();
            _water.Play();
        }
        Apply();
        // The original listens at the window for a click on any button; here every button that
        // enters the tree reports its own press.
        GetTree().NodeAdded += Hear;
        GD.Print($"[atlas] audio: {_effects.Count} effects, {_scores.Count} scores, {(_windBed != null && _waterBed != null ? "wind and water" : "no landscape")}; music {OnOff(_musicOn)}, landscape {OnOff(_ambienceOn)}, effects {OnOff(_effectsOn)}");
    }

    public override void _ExitTree() => GetTree().NodeAdded -= Hear;

    private AudioStreamPlayer Player(string name)
    {
        var player = new AudioStreamPlayer { Name = name };
        AddChild(player);
        return player;
    }

    private static string OnOff(bool on) => on ? "on" : "off";

    private static void Trace(string text)
    {
        if (OS.IsStdOutVerbose()) GD.Print("[atlas] audio: " + text);
    }

    // ------------------------------------------------------------------ files and settings
    private void LoadSounds()
    {
        try
        {
            using var doc = JsonDocument.Parse(FileAccess.GetFileAsString(Folder + "manifest.json"));
            foreach (var entry in doc.RootElement.GetProperty("sounds").EnumerateArray())
            {
                string name = entry.GetProperty("name").GetString() ?? "";
                var stream = GD.Load<AudioStream>(Folder + entry.GetProperty("file").GetString());
                if (stream == null) continue;
                if (stream is AudioStreamOggVorbis vorbis) vorbis.Loop = entry.GetProperty("loop").GetBoolean();
                string credit = entry.TryGetProperty("title", out var title) ? entry.GetProperty("composer").GetString() + " · " + title.GetString() : "";
                var sound = new Sound(stream, entry.GetProperty("gain").GetSingle(), credit);
                switch (entry.GetProperty("kind").GetString())
                {
                    case "music": _scores.Add(sound); break;
                    case "ambience" when name == "wind-bed": _windBed = sound; break;
                    case "ambience" when name == "water-bed": _waterBed = sound; break;
                    case "effect": _effects[name] = sound; break;
                }
            }
        }
        catch (Exception e) when (e is JsonException or KeyNotFoundException or InvalidOperationException)
        {
            GD.PushWarning("The sound manifest could not be read: " + e.Message);
        }
    }

    /// <summary>The settings file as a whole: sound keeps its switches under "sound" and leaves the rest alone.</summary>
    private static JsonObject ReadSettings()
    {
        if (!FileAccess.FileExists(SettingsPath)) return new JsonObject();
        try
        {
            return JsonNode.Parse(FileAccess.GetFileAsString(SettingsPath)) as JsonObject ?? new JsonObject();
        }
        catch (JsonException)
        {
            return new JsonObject();
        }
    }

    private void LoadSettings()
    {
        if (ReadSettings()["sound"] is not JsonObject sound) return;
        bool On(string key) => sound[key] is not JsonValue value || !value.TryGetValue(out bool on) || on;
        _musicOn = On("music");
        _ambienceOn = On("landscape");
        _effectsOn = On("effects");
    }

    private void Set(ref bool field, bool value)
    {
        if (field == value) return;
        field = value;
        Apply();
        var settings = ReadSettings();
        settings["sound"] = new JsonObject { ["music"] = _musicOn, ["landscape"] = _ambienceOn, ["effects"] = _effectsOn };
        using var file = FileAccess.Open(SettingsPath, FileAccess.ModeFlags.Write);
        file?.StoreString(settings.ToJsonString());
    }

    // ------------------------------------------------------------------ music and landscape
    /// <summary>
    /// Where the player is: "menu" on the title screen, "land" on the map, "water" after touching
    /// the sea. As in the original the scores play on regardless; the scene moves the water bed.
    /// </summary>
    public void SetScene(string scene)
    {
        _tideTarget = WaterLevel(scene);
        Trace("scene " + scene);
    }

    private static float WaterLevel(string scene) => scene switch
    {
        "water" => 1.28f,
        "menu" => 0.49f,
        _ => 0.07f,
    };

    /// <summary>Holds or releases the running music and beds to match the switches and the app's state.</summary>
    private void Apply()
    {
        _music.StreamPaused = _suspended || !_musicOn;
        // A bed that is switched off keeps running until it has faded (see _Process).
        if (_suspended || _ambienceOn) PauseBeds(_suspended);
    }

    private void PauseBeds(bool paused)
    {
        _bedsPaused = paused;
        _wind.StreamPaused = _water.StreamPaused = paused;
    }

    /// <summary>
    /// Stops every sound for good, then calls back once the engine has let the streams go: Godot
    /// reports a sound that is still playing when the app quits as a leak.
    /// </summary>
    public void Close(Action then)
    {
        _suspended = true;
        foreach (var child in GetChildren())
            if (child is AudioStreamPlayer player) player.Stop();
        _afterClose = then;
        _closedAt = Time.GetTicksMsec();
    }

    public override void _Process(double delta)
    {
        // The mixer lets go of a stopped sound on its own clock, so this waits in real time.
        if (_afterClose != null && Time.GetTicksMsec() - _closedAt > 150)
        {
            var then = _afterClose;
            _afterClose = null;
            then();
        }
        if (_suspended) return;
        _clock += delta;
        if (_rest > 0 && _musicOn && _scores.Count > 0 && (_rest -= delta) <= 0)
        {
            _music.Stream = _scores[_score].Stream;
            _music.VolumeLinear = _scores[_score].Gain;
            _music.Play();
            Trace("score " + _scores[_score].Credit);
        }
        if (_bedsPaused || _windBed == null || _waterBed == null) return;
        _air += ((_ambienceOn ? 1f : 0f) - _air) * (1f - Mathf.Exp(-(float)delta / AirGlide));
        _tide += (_tideTarget - _tide) * (1f - Mathf.Exp(-(float)delta / WaterGlide));
        _wind.VolumeLinear = _windBed.Gain * _air;
        _water.VolumeLinear = _waterBed.Gain * _air * _tide;
        if (!_ambienceOn && _air < 0.001f) PauseBeds(true);
    }

    public override void _Notification(int what)
    {
        if ((what != NotificationApplicationPaused && what != NotificationApplicationResumed) || !IsNodeReady()) return;
        _suspended = what == NotificationApplicationPaused;
        if (_suspended)
            foreach (var voice in _voices) voice.Stop();
        Apply();
    }

    // ------------------------------------------------------------------ effects
    /// <summary>
    /// Plays one of the original's effects: ui, turn, page, ink, seal, flag, rumble, bell, water or
    /// brush. A headline (the season's news) is louder and rarer. Returns false when it stayed silent.
    /// </summary>
    public bool PlayEffect(string name, bool headline = false)
    {
        if (!_effectsOn || _suspended || !_effects.TryGetValue(name, out var sound)) return false;
        if (_clock - (headline ? _lastHeadline : _lastTap) < (headline ? HeadlineSpacing : TapSpacing)) return false;
        if (headline) _lastHeadline = _clock;
        else _lastTap = _clock;

        // A free voice, or else the one that has been sounding longest.
        int pick = 0;
        for (int i = 0; i < _voices.Length; i++)
        {
            if (!_voices[i].Playing)
            {
                pick = i;
                break;
            }
            if (_voiceStarted[i] < _voiceStarted[pick]) pick = i;
        }
        _voiceStarted[pick] = _clock;
        _voices[pick].Stream = sound.Stream;
        _voices[pick].VolumeLinear = sound.Gain * (headline ? HeadlineGain : TapGain);
        _voices[pick].Play();
        if (!headline) Trace(name);
        return true;
    }

    /// <summary>
    /// Sounds the biggest news of the season that just ended, chosen as the original chooses it:
    /// each kind of event has a rank and a sound, and news of the watched nation outranks the rest.
    /// The original's one other cue, the pen for an inquiry sent or answered in a quiet season, reads
    /// the history book's reports, which the client does not receive.
    /// </summary>
    public void OnSeason(int tick, IEnumerable<EventInfo> events, int watched)
    {
        int best = 0;
        EventInfo? news = null;
        foreach (var e in events)
        {
            if (e.Tick != tick || !Headlines.TryGetValue(e.Kind, out var headline)) continue;
            int rank = headline.Rank + (watched != 0 && Array.IndexOf(e.Actors, watched) >= 0 ? 12 : 0);
            if (rank <= best) continue;
            best = rank;
            news = e;
        }
        if (news == null) return;
        string sound = Headlines[news.Kind].Sound;
        bool heard = PlayEffect(sound, true);
        Trace($"season {tick}: {sound} for {news.Kind}{(heard ? "" : " (held back)")}");
    }

    private void Hear(Node node)
    {
        if (node is not BaseButton button || button.HasMeta(HeardKey)) return;
        button.SetMeta(HeardKey, true);
        button.Pressed += () => PlayEffect(button.GetMeta(Look.SoundKey, "ui").AsString());
    }
}
