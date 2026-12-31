using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using CommonAtlas.Rules;
using Godot;

namespace CommonAtlas.Sim;

/// <summary>
/// The game's simulation as the scene tree sees it: starts and loads worlds, paces seasons at the
/// chosen speed and publishes each season's state on the main thread.
/// </summary>
public partial class Simulation : Node
{
    /// <summary>Real milliseconds of play one season takes at 1x (the original's pacing).</summary>
    public const double SeasonMs = 1300.0;

    public static readonly int[] Speeds = { 1, 2, 5, 10, 25, 50 };

    private SimThread? _thread;
    private readonly ConcurrentQueue<Action> _mainThread = new();
    private double _clock;
    private bool _seasonInFlight;
    private int _eventsSeen;

    // ---- state readable from the main thread
    public WorldHeader? Header { get; private set; }
    public FrameData? Frame { get; private set; }
    public Catalogue Catalogue { get; private set; } = new();
    public byte[] Terrain { get; private set; } = Array.Empty<byte>();
    public ushort[] Owner { get; private set; } = Array.Empty<ushort>();
    public ushort[] Region { get; private set; } = Array.Empty<ushort>();
    public List<EventInfo> Events { get; } = new();
    public bool Ready { get; private set; }
    public bool Busy => _thread != null && _thread.Pending > 0;
    public bool Playing { get; set; }
    public int Speed { get; set; } = 2;
    /// <summary>Smart Mode: the rules' adaptive clock sets the pace instead of <see cref="Speed"/>.</summary>
    public bool SmartMode { get; private set; }
    public SmartState? Smart { get; private set; }
    private double _smartElapsed;
    private bool _smartInFlight;
    /// <summary>Measured cost of the last season on the rules thread, in milliseconds.</summary>
    public double LastSeasonMs { get; private set; }
    /// <summary>Smoothed cost of a season, in milliseconds (0 until the first season has run).</summary>
    public double AverageSeasonMs { get; private set; }

    public event Action? CatalogueReady;
    /// <summary>A world was started or loaded: header, cell arrays and first frame are in place.</summary>
    public event Action? WorldOpened;
    /// <summary>A season finished; argument is the list of events it added.</summary>
    public event Action<List<EventInfo>>? SeasonEnded;
    public event Action<string>? Failed;
    /// <summary>Smart Mode chose a new story to dwell on.</summary>
    public event Action<SmartCue>? SmartCued;

    public override void _Ready()
    {
        var sources = LoadRuleSources();
        _thread = new SimThread(name => sources.TryGetValue(name, out var code) ? code : null, text => GD.Print("[rules] ", text), ReadCache, WriteCache);
        _thread.Failed += e => _mainThread.Enqueue(() =>
        {
            GD.PushError("Rules error: " + e);
            _seasonInFlight = false;
            Failed?.Invoke(Describe(e));
        });
        var boot = Stopwatch.StartNew();
        _thread.Post(host =>
        {
            GD.Print($"[atlas] rules ready in {boot.ElapsedMilliseconds} ms (kernels: {string.Join(", ", host.AppliedPatches)})");
            GD.Print($"[atlas] runtime {System.Runtime.InteropServices.RuntimeInformation.FrameworkDescription}, compiled code: {System.Runtime.CompilerServices.RuntimeFeature.IsDynamicCodeCompiled}, cpu check: {CpuCheck():F0} ms");
            var catalogue = Json.Parse<Catalogue>(host.Catalogue());
            _mainThread.Enqueue(() =>
            {
                Catalogue = catalogue;
                Ready = true;
                CatalogueReady?.Invoke();
            });
        });
    }

    /// <summary>A fixed piece of arithmetic, timed: tells a compiled runtime from an interpreted one in the log.</summary>
    private static double CpuCheck()
    {
        var watch = Stopwatch.StartNew();
        uint x = 2463534242;
        ulong sum = 0;
        for (int i = 0; i < 4_000_000; i++)
        {
            x ^= x << 13;
            x ^= x >> 17;
            x ^= x << 5;
            sum += x;
        }
        return sum == 0 ? -1 : watch.Elapsed.TotalMilliseconds;
    }

    private static string Describe(Exception e)
    {
        string text = e.Message;
        int line = text.IndexOf('\n');
        return line > 0 ? text.Substring(0, line) : text;
    }

    // Results the rules ask to keep between runs: shipped with the game when available, otherwise
    // written to the user's data folder the first time they are computed.
    private static string? ReadCache(string key)
    {
        foreach (string folder in new[] { "res://cache/", "user://cache/" })
        {
            string path = folder + key + ".json";
            if (FileAccess.FileExists(path)) return FileAccess.GetFileAsString(path);
        }
        return null;
    }

    private static void WriteCache(string key, string text)
    {
        DirAccess.MakeDirRecursiveAbsolute("user://cache");
        using var file = FileAccess.Open("user://cache/" + key + ".json", FileAccess.ModeFlags.Write);
        file?.StoreString(text);
    }

    private static Dictionary<string, string> LoadRuleSources()
    {
        var sources = new Dictionary<string, string>();
        foreach (string file in DirAccess.GetFilesAt("res://rules"))
        {
            if (file.EndsWith(".mjs") || file.EndsWith(".js"))
                sources[file] = FileAccess.GetFileAsString("res://rules/" + file);
        }
        return sources;
    }

    // ------------------------------------------------------------------ starting worlds
    /// <summary>Starts a new world. Options: mapId, seed, size, scenario, play, large, cells, blank, alternate, rules.</summary>
    public void Open(Dictionary<string, object?> options) => OpenWith(host => host.Open(Json.Write(options)));

    public void LoadSave(string saveJson) => OpenWith(host => host.Load(saveJson));

    /// <summary>Opens a shipped story: a gzip-wrapped record from res://stories.</summary>
    public void OpenStory(string file)
    {
        string wrapper = FileAccess.GetFileAsString("res://stories/" + file);
        OpenWith(host => host.OpenStory(Unwrap(wrapper)));
    }

    /// <summary>Unwraps the "common-atlas-save-gzip" container: base64 of gzip of the JSON record.</summary>
    public static string Unwrap(string wrapperJson)
    {
        using var doc = System.Text.Json.JsonDocument.Parse(wrapperJson);
        var root = doc.RootElement;
        if (!root.TryGetProperty("format", out var format) || format.GetString() != "common-atlas-save-gzip") return wrapperJson;
        byte[] packed = Convert.FromBase64String(root.GetProperty("data").GetString() ?? "");
        using var input = new System.IO.MemoryStream(packed);
        using var gzip = new System.IO.Compression.GZipStream(input, System.IO.Compression.CompressionMode.Decompress);
        using var reader = new System.IO.StreamReader(gzip, System.Text.Encoding.UTF8);
        return reader.ReadToEnd();
    }

    /// <summary>Sends a player order to the rules and refreshes the published state.</summary>
    public void Command(string type, Dictionary<string, object?> args, Action<CommandResult>? reply = null)
    {
        int seen = _eventsSeen;
        _thread!.Post(host =>
        {
            var result = Json.Parse<CommandResult>(host.Act(type, Json.Write(args)));
            var owner = host.CopyCells<ushort>("owner");
            var terrain = host.CopyCells<byte>("terrain");
            var frame = Json.Parse<FrameData>(host.Frame());
            var added = Json.Parse<List<EventInfo>>(host.EventsSince(seen));
            _mainThread.Enqueue(() =>
            {
                Owner = owner;
                Terrain = terrain;
                Frame = frame;
                Events.AddRange(added);
                _eventsSeen = frame.Events;
                reply?.Invoke(result);
                SeasonEnded?.Invoke(added);
            });
        });
    }

    private void OpenWith(Func<RulesHost, string> start)
    {
        Playing = false;
        _thread!.Post(host =>
        {
            var opening = Stopwatch.StartNew();
            var header = Json.Parse<WorldHeader>(start(host));
            GD.Print($"[atlas] world {header.MapName} {header.W}x{header.H} opened in {opening.ElapsedMilliseconds} ms");
            var terrain = host.CopyCells<byte>("terrain");
            var owner = host.CopyCells<ushort>("owner");
            var region = host.CopyCells<ushort>("region");
            var frame = Json.Parse<FrameData>(host.Frame());
            var events = Json.Parse<List<EventInfo>>(host.EventsSince(0));
            _mainThread.Enqueue(() =>
            {
                Header = header;
                Terrain = terrain;
                Owner = owner;
                Region = region;
                Frame = frame;
                Events.Clear();
                Events.AddRange(events);
                _eventsSeen = frame.Events;
                _clock = 0;
                _seasonInFlight = false;
                AverageSeasonMs = 0;
                SmartMode = false;
                Smart = null;
                WorldOpened?.Invoke();
            });
        });
    }

    public void SetSmartMode(bool on)
    {
        if (Header == null) return;
        SmartMode = on;
        _smartElapsed = 0;
        _thread!.Post(host =>
        {
            var state = ParseSmart(host.Smart(on));
            _mainThread.Enqueue(() => Smart = state);
        });
    }

    private static SmartState? ParseSmart(string json) => json == "null" ? null : Json.Parse<SmartState>(json);

    // ------------------------------------------------------------------ time
    public override void _Process(double delta)
    {
        while (_mainThread.TryDequeue(out var action)) action();
        if (!Playing || Header == null) return;
        double step = Math.Min(delta, 0.18) * 1000.0;
        double rate = Speed;
        if (SmartMode)
        {
            rate = Smart?.Rate ?? 1;
            // Let the clock's story timers run on real time, a few times a second.
            _smartElapsed += step;
            if (_smartElapsed >= 200 && !_smartInFlight && !_seasonInFlight)
            {
                double elapsed = _smartElapsed;
                _smartElapsed = 0;
                _smartInFlight = true;
                _thread!.Post(host =>
                {
                    var state = ParseSmart(host.SmartAdvance(elapsed));
                    _mainThread.Enqueue(() =>
                    {
                        _smartInFlight = false;
                        if (SmartMode) Smart = state;
                    });
                });
            }
        }
        _clock += step * rate;
        // Never queue more than one season ahead: if the rules are slower than the chosen speed
        // the world simply advances as fast as it can.
        if (_clock >= SeasonMs && !_seasonInFlight)
        {
            _clock = Math.Min(_clock - SeasonMs, SeasonMs);
            AdvanceOneSeason();
        }
    }

    /// <summary>Advances a single season now (also used by the step button while paused).</summary>
    public void AdvanceOneSeason()
    {
        if (_seasonInFlight || Header == null) return;
        _seasonInFlight = true;
        int seen = _eventsSeen;
        var recycled = new ushort[Owner.Length];
        _thread!.Post(host =>
        {
            var watch = Stopwatch.StartNew();
            host.Season(1);
            double cost = watch.Elapsed.TotalMilliseconds;
            if (!host.CopyCellsInto("owner", recycled)) recycled = host.CopyCells<ushort>("owner");
            byte[]? terrain = null;
            var frame = Json.Parse<FrameData>(host.Frame());
            var added = Json.Parse<List<EventInfo>>(host.EventsSince(seen));
            var smart = ParseSmart(host.SmartAdvance(0));
            _mainThread.Enqueue(() =>
            {
                if (SmartMode && smart != null)
                {
                    Smart = smart;
                    if (smart.Cued && smart.Cue != null)
                    {
                        // The clock wants this story watched: hold the next season until its time is up.
                        _clock = 0;
                        SmartCued?.Invoke(smart.Cue);
                    }
                }
                Owner = recycled;
                if (terrain != null) Terrain = terrain;
                Frame = frame;
                Events.AddRange(added);
                _eventsSeen = frame.Events;
                LastSeasonMs = cost;
                AverageSeasonMs = AverageSeasonMs <= 0 ? cost : AverageSeasonMs * 0.9 + cost * 0.1;
                if (frame.Tick % 16 == 0) GD.Print($"[atlas] year {frame.Year}: a season takes about {AverageSeasonMs:F0} ms");
                _seasonInFlight = false;
                SeasonEnded?.Invoke(added);
            });
        });
    }

    // ------------------------------------------------------------------ queries and saves
    /// <summary>Runs a query against the rules and delivers the result on the main thread.</summary>
    public void Ask(Func<RulesHost, string> query, Action<string> reply) =>
        _thread!.Post(host =>
        {
            string result = query(host);
            _mainThread.Enqueue(() => reply(result));
        });

    public void SaveTo(string path, string viewJson, Action<bool>? done = null) =>
        _thread!.Post(host =>
        {
            string text = host.Save(viewJson);
            _mainThread.Enqueue(() =>
            {
                using var file = FileAccess.Open(path, FileAccess.ModeFlags.Write);
                bool ok = file != null;
                file?.StoreString(text);
                done?.Invoke(ok);
            });
        });

    public override void _ExitTree() => _thread?.Dispose();
}
