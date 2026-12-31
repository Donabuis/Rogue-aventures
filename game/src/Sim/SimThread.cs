using System;
using System.Collections.Concurrent;
using System.Threading;
using CommonAtlas.Rules;

namespace CommonAtlas.Sim;

/// <summary>
/// Owns the rules host on a dedicated thread. The script engine is single-threaded, so every
/// call into the rules is posted here and runs in order; the render thread never waits on it.
/// </summary>
public sealed class SimThread : IDisposable
{
    private readonly BlockingCollection<Action<RulesHost>> _work = new();
    private readonly Thread _thread;
    private readonly Func<string, string?> _readModule;
    private readonly Action<string> _log;
    private readonly Func<string, string?>? _cacheRead;
    private readonly Action<string, string>? _cacheWrite;
    private volatile int _pending;

    /// <summary>Raised on the sim thread when the host failed to start or a job threw.</summary>
    public event Action<Exception>? Failed;

    /// <summary>Number of jobs queued or running.</summary>
    public int Pending => _pending;

    public SimThread(Func<string, string?> readModule, Action<string> log,
        Func<string, string?>? cacheRead = null, Action<string, string>? cacheWrite = null)
    {
        _readModule = readModule;
        _log = log;
        _cacheRead = cacheRead;
        _cacheWrite = cacheWrite;
        // The interpreter recurses on nested script expressions; give it room.
        _thread = new Thread(Run, 32 * 1024 * 1024) { IsBackground = true, Name = "AtlasRules" };
        _thread.Start();
    }

    public void Post(Action<RulesHost> job)
    {
        Interlocked.Increment(ref _pending);
        _work.Add(job);
    }

    private void Run()
    {
        RulesHost? host = null;
        try
        {
            host = new RulesHost(_readModule, true, _cacheRead, _cacheWrite) { Log = _log };
        }
        catch (Exception e)
        {
            Failed?.Invoke(e);
        }
        foreach (var job in _work.GetConsumingEnumerable())
        {
            try
            {
                if (host != null) job(host);
            }
            catch (Exception e)
            {
                Failed?.Invoke(e);
            }
            finally
            {
                Interlocked.Decrement(ref _pending);
            }
        }
    }

    public void Dispose() => _work.CompleteAdding();
}
