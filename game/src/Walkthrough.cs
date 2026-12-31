using System;
using System.Collections.Generic;
using System.Text.Json;
using CommonAtlas.Sim;
using CommonAtlas.Ui;
using Godot;

namespace CommonAtlas;

/// <summary>
/// Scripted run for automated checks. Started with user arguments after "--", for example:
///   godot --path game -- start={"mapId":"europe"} seasons=12 shot=/tmp/a.png tap=200,400 wait=1 shot=/tmp/b.png quit
/// Steps: start=JSON, seasons=N, wait=seconds, shot=path, tap=x,y, finger=x,y, drag=x1,y1,x2,y2, pinch=factor,
/// zoom=factor, key=back, press=Button text, app=paused, app=resumed, quit.
/// </summary>
public partial class Walkthrough : Node
{
    private readonly App _app;
    private readonly Simulation _sim;
    private readonly TitleScreen _title;
    private readonly GameScreen _game;
    private readonly Queue<string> _steps;
    private double _wait = 0.5;
    private int _seasonsLeft;
    private bool _waitingForWorld;
    private string _shot = "";
    private int _framesToShot;

    public Walkthrough(App app, Simulation sim, TitleScreen title, GameScreen game, string[] steps)
    {
        _app = app;
        _sim = sim;
        _title = title;
        _game = game;
        _steps = new Queue<string>(steps);
        sim.WorldOpened += () => _waitingForWorld = false;
        // Scripted runs usually have no GPU: draw only the frames that are captured.
        // (Needs --fixed-fps so waits still advance; remove if the game gains GPU particles.)
        RenderingServer.RenderLoopEnabled = false;
        sim.SeasonEnded += _ =>
        {
            if (_seasonsLeft > 0 && --_seasonsLeft > 0) _sim.AdvanceOneSeason();
        };
    }

    public override void _Process(double delta)
    {
        if (_framesToShot > 0)
        {
            if (--_framesToShot > 0) return;
            var captured = GetViewport().GetTexture().GetImage();
            captured.SavePng(_shot);
            GD.Print($"WALKTHROUGH shot {_shot} {captured.GetWidth()}x{captured.GetHeight()} tick={_sim.Frame?.Tick} season={_sim.LastSeasonMs:F1}ms");
            RenderingServer.RenderLoopEnabled = false;
            return;
        }
        if (!_sim.Ready || _waitingForWorld || _seasonsLeft > 0 || _sim.Busy) return;
        if ((_wait -= delta) > 0) return;
        if (_steps.Count == 0) return;
        string step = _steps.Dequeue();
        int eq = step.IndexOf('=');
        string verb = eq < 0 ? step : step.Substring(0, eq);
        string arg = eq < 0 ? "" : step.Substring(eq + 1);
        _wait = 0.25;
        switch (verb)
        {
            case "start":
                _waitingForWorld = true;
                var options = JsonSerializer.Deserialize<Dictionary<string, object?>>(arg) ?? new();
                _title.EmitStart(options);
                break;
            case "seasons":
                _sim.Playing = false;
                _seasonsLeft = int.Parse(arg);
                _sim.AdvanceOneSeason();
                break;
            case "wait":
                _wait = double.Parse(arg, System.Globalization.CultureInfo.InvariantCulture);
                break;
            case "shot":
                _shot = arg;
                _framesToShot = 6;
                RenderingServer.RenderLoopEnabled = true;
                break;
            case "tap":
            {
                var p = Point(arg, 0);
                Touch(0, p, true);
                Touch(0, p, false);
                break;
            }
            case "finger":
            {
                // A touch with no mouse event beside it: all that a phone sends.
                var p = Point(arg, 0);
                Finger(0, p, true);
                Finger(0, p, false);
                break;
            }
            case "drag":
            {
                var from = Point(arg, 0);
                var to = Point(arg, 2);
                Touch(0, from, true);
                for (int i = 1; i <= 8; i++) Drag(0, from.Lerp(to, i / 8f), (to - from) / 8f);
                Touch(0, to, false);
                break;
            }
            case "pinch":
            {
                float factor = float.Parse(arg, System.Globalization.CultureInfo.InvariantCulture);
                var centre = GetViewport().GetVisibleRect().Size / 2f;
                var a = centre + new Vector2(-60, 0);
                var b = centre + new Vector2(60, 0);
                Touch(0, a, true);
                Touch(1, b, true);
                for (int i = 1; i <= 8; i++)
                {
                    float spread = 60f * Mathf.Lerp(1f, factor, i / 8f);
                    Drag(0, centre + new Vector2(-spread, 0), Vector2.Zero);
                    Drag(1, centre + new Vector2(spread, 0), Vector2.Zero);
                }
                Touch(0, centre, false);
                Touch(1, centre, false);
                break;
            }
            case "press":
                if (!Press(GetTree().Root, arg)) GD.Print("WALKTHROUGH no button: " + arg);
                break;
            case "key":
                _app.Notification((int)NotificationWMGoBackRequest);
                break;
            case "app":
                // What a phone sends when the game leaves the foreground and when it returns.
                GetTree().Root.PropagateNotification((int)(arg == "paused" ? NotificationApplicationPaused : NotificationApplicationResumed));
                break;
            case "state":
                GD.Print($"WALKTHROUGH state tick={_sim.Frame?.Tick} nations={_sim.Frame?.Nations.Count} wars={_sim.Frame?.Wars.Count} events={_sim.Events.Count} season={_sim.LastSeasonMs:F1}ms title={_title.Visible} game={_game.Visible}");
                break;
            case "quit":
                _app.Quit();
                break;
            default:
                GD.Print("WALKTHROUGH unknown step: " + step);
                break;
        }
    }

    private static Vector2 Point(string text, int at)
    {
        var parts = text.Split(',');
        return new Vector2(float.Parse(parts[at], System.Globalization.CultureInfo.InvariantCulture), float.Parse(parts[at + 1], System.Globalization.CultureInfo.InvariantCulture));
    }

    // Positions are given in the game's logical units; the engine expects window pixels.
    private Vector2 ToWindow(Vector2 logical) => GetViewport().GetFinalTransform() * logical;

    private void Finger(int index, Vector2 position, bool pressed) =>
        Input.ParseInputEvent(new InputEventScreenTouch { Index = index, Position = ToWindow(position), Pressed = pressed });

    private void Touch(int index, Vector2 position, bool pressed)
    {
        Finger(index, position, pressed);
        if (index == 0) Input.ParseInputEvent(new InputEventMouseButton { ButtonIndex = MouseButton.Left, Position = ToWindow(position), GlobalPosition = ToWindow(position), Pressed = pressed, ButtonMask = pressed ? MouseButtonMask.Left : 0 });
    }

    private void Drag(int index, Vector2 position, Vector2 relative)
    {
        float scale = GetViewport().GetFinalTransform().Scale.X;
        Input.ParseInputEvent(new InputEventScreenDrag { Index = index, Position = ToWindow(position), Relative = relative * scale, Velocity = Vector2.Zero });
    }

    private static bool Press(Node node, string text)
    {
        if (node is Button button && button.IsVisibleInTree() && Matches(button, text))
        {
            button.EmitSignal(BaseButton.SignalName.Pressed);
            return true;
        }
        foreach (var child in node.GetChildren())
            if (Press(child, text)) return true;
        return false;
    }

    private static bool Matches(Button button, string text)
    {
        if (button.Text == text) return true;
        foreach (var label in button.FindChildren("*", "Label", true, false))
            if (label is Label l && l.Text == text) return true;
        return false;
    }
}
