using System;
using Godot;

namespace CommonAtlas.Ui;

/// <summary>A panel that slides up from the bottom edge and scrolls its content.</summary>
public partial class Sheet : PanelContainer
{
    private Label _title = null!;
    private VBoxContainer _body = null!;
    private ScrollContainer _scroll = null!;
    private Tween? _tween;

    /// <summary>Share of the screen height the sheet covers when open.</summary>
    public float HeightShare { get; set; } = 0.58f;
    public bool IsOpen { get; private set; }
    public event Action? Closed;

    public VBoxContainer Body => _body;

    public override void _Ready()
    {
        var style = Look.Box(new Color(Look.Deep, 0.98f), 18f, new Color(Look.Line, 0.5f), 1f, 0f);
        style.CornerRadiusBottomLeft = style.CornerRadiusBottomRight = 0;
        style.BorderWidthBottom = 0;
        AddThemeStyleboxOverride("panel", style);
        MouseFilter = MouseFilterEnum.Stop;
        Visible = false;

        var column = new VBoxContainer();
        column.AddThemeConstantOverride("separation", 0);
        AddChild(column);

        var head = new HBoxContainer();
        _title = Look.Title("", 22);
        _title.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _title.ClipText = true;
        var close = Look.Action("Close", Look.Tone.Ghost, 13);
        close.Pressed += Close;
        head.AddChild(_title);
        head.AddChild(close);
        column.AddChild(Look.Pad(head, 16, 10, 8, 4));

        var rule = new ColorRect { Color = new Color(Look.Line, 0.35f), CustomMinimumSize = new Vector2(0, 1) };
        column.AddChild(rule);

        _scroll = new ScrollContainer
        {
            SizeFlagsVertical = SizeFlags.ExpandFill,
            HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled,
        };
        _body = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _body.AddThemeConstantOverride("separation", 6);
        _scroll.AddChild(Look.Pad(_body, 14, 10, 14, 18));
        ((Control)_scroll.GetChild(0)).SizeFlagsHorizontal = SizeFlags.ExpandFill;
        column.AddChild(_scroll);
    }

    /// <summary>Clears the sheet, sets its title and slides it into view. Fill <see cref="Body"/> afterwards.</summary>
    public void Open(string title)
    {
        _title.Text = title;
        foreach (var child in _body.GetChildren()) child.QueueFree();
        _scroll.ScrollVertical = 0;
        var parent = GetParentControl();
        // A wide, short screen needs most of its height for a sheet to be useful.
        float share = parent.Size.X > parent.Size.Y ? Mathf.Max(HeightShare, 0.8f) : HeightShare;
        float height = parent.Size.Y * share;
        AnchorLeft = 0;
        AnchorRight = 1;
        AnchorTop = 1;
        AnchorBottom = 1;
        OffsetLeft = 0;
        OffsetRight = 0;
        _tween?.Kill();
        if (!IsOpen)
        {
            OffsetTop = 0;
            OffsetBottom = height;
        }
        Visible = true;
        IsOpen = true;
        _tween = CreateTween().SetParallel().SetEase(Tween.EaseType.Out).SetTrans(Tween.TransitionType.Cubic);
        _tween.TweenProperty(this, "offset_top", -height, 0.22);
        _tween.TweenProperty(this, "offset_bottom", 0f, 0.22);
    }

    public void Close()
    {
        if (!IsOpen) return;
        IsOpen = false;
        float height = Size.Y;
        _tween?.Kill();
        _tween = CreateTween().SetParallel().SetEase(Tween.EaseType.In).SetTrans(Tween.TransitionType.Cubic);
        _tween.TweenProperty(this, "offset_top", 0f, 0.16);
        _tween.TweenProperty(this, "offset_bottom", height, 0.16);
        _tween.Chain().TweenCallback(Callable.From(() => Visible = false));
        Closed?.Invoke();
    }

    // ---- content helpers
    public Label AddText(string text, int size = 14, Color? colour = null, Font? font = null)
    {
        var label = Look.Text(text, size, colour, font);
        label.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _body.AddChild(label);
        return label;
    }

    public Label AddHeading(string text)
    {
        var label = Look.Text(text.ToUpperInvariant(), 11, Look.Gold, Look.BodyBold);
        _body.AddChild(Look.Pad(label, 0, 8, 0, 0));
        return label;
    }

    /// <summary>A tappable row: optional colour swatch, a title, a subtitle and a trailing note.</summary>
    public Button AddRow(string title, string subtitle = "", string trailing = "", Color? swatch = null, Action? onPressed = null)
    {
        var button = new Button { FocusMode = FocusModeEnum.None, CustomMinimumSize = new Vector2(0, subtitle.Length > 0 ? 54 : 44) };
        var normal = Look.Box(new Color(1f, 1f, 1f, 0.045f), 10f, new Color(1f, 1f, 1f, 0.07f));
        var pressed = Look.Box(new Color(1f, 1f, 1f, 0.13f), 10f, new Color(Look.Gold, 0.5f));
        button.AddThemeStyleboxOverride("normal", normal);
        button.AddThemeStyleboxOverride("hover", normal);
        button.AddThemeStyleboxOverride("pressed", pressed);
        button.AddThemeStyleboxOverride("focus", new StyleBoxEmpty());

        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        row.OffsetLeft = 10;
        row.OffsetRight = -10;
        row.AddThemeConstantOverride("separation", 10);
        if (swatch.HasValue)
        {
            var chip = new Panel { CustomMinimumSize = new Vector2(18, 18), SizeFlagsVertical = SizeFlags.ShrinkCenter, MouseFilter = MouseFilterEnum.Ignore };
            chip.AddThemeStyleboxOverride("panel", Look.Box(swatch.Value, 5f, new Color(0, 0, 0, 0.45f)));
            row.AddChild(chip);
        }
        var words = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, SizeFlagsVertical = SizeFlags.ShrinkCenter, MouseFilter = MouseFilterEnum.Ignore };
        words.AddThemeConstantOverride("separation", 0);
        var head = Look.Text(title, 15, Look.Cream, Look.BodyBold);
        head.ClipText = true;
        words.AddChild(head);
        if (subtitle.Length > 0)
        {
            var sub = Look.Text(subtitle, 12, Look.Muted);
            sub.ClipText = true;
            words.AddChild(sub);
        }
        row.AddChild(words);
        if (trailing.Length > 0)
        {
            var note = Look.Text(trailing, 13, Look.GoldPale, Look.BodyBold);
            note.SizeFlagsVertical = SizeFlags.ShrinkCenter;
            row.AddChild(note);
        }
        button.AddChild(row);
        if (onPressed != null) button.Pressed += onPressed;
        _body.AddChild(button);
        return button;
    }
}
