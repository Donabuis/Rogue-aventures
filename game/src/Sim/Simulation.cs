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
    /// <summary>Measured cost of the last season on the rules thread, in milliseconds.</summary>
    public double LastSeasonMs { get; private set; }

    public event Action? CatalogueReady;
    /// <summary>A world was started or loaded: header, cell arrays and first frame are in place.</summary>
    public event Action? WorldOpened;
    /// <summary>A season finished; argument is the list of events it added.</summary>
    public event Action<List<EventInfo>>? SeasonEnded;
    public event Action<string>? Failed;

    public override void _Ready()
    {
        var sources = LoadRuleSources();
        _thread = new SimThread(name => sources.TryGetValue(name, out var code) ? code : null, text => GD.Print("[rules] ", text));
        _thread.Failed += e => _mainThread.Enqueue(() =>
        {
            GD.PushError("Rules error: " + e);
            _seasonInFlight = false;
            Failed?.Invoke(Describe(e));
        });
        _thread.Post(host =>
        {
            var catalogue = Json.Parse<Catalogue>(host.Catalogue());
            _mainThread.Enqueue(() =>
            {
                Catalogue = catalogue;
                Ready = true;
                CatalogueReady?.Invoke();
            });
        });
    }

    private static string Describe(Exception e)
    {
        string text = e.Message;
        int line = text.IndexOf('\n');
        return line > 0 ? text.Substring(0, line) : text;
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
            var header = Json.Parse<WorldHeader>(start(host));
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
                WorldOpened?.Invoke();
            });
        });
    }

    // ------------------------------------------------------------------ time
    public override void _Process(double delta)
    {
        while (_mainThread.TryDequeue(out var action)) action();
        if (!Playing || Header == null) return;
        _clock += Math.Min(delta, 0.18) * 1000.0 * Speed;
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
            // God-mode edits can change the land itself; pick the terrain up again when that happens.
            _mainThread.Enqueue(() =>
            {
                Owner = recycled;
                if (terrain != null) Terrain = terrain;
                Frame = frame;
                Events.AddRange(added);
                _eventsSeen = frame.Events;
                LastSeasonMs = cost;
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
