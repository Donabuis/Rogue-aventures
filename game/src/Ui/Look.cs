using Godot;

namespace CommonAtlas.Ui;

/// <summary>The game's visual language: inks, type and the few reusable surface styles.</summary>
public static class Look
{
    // Inks (taken from the original's palette).
    public static readonly Color Night = new("0a191b");
    public static readonly Color Deep = new("0e242f");
    public static readonly Color Panel = new("12303a");
    public static readonly Color PanelHigh = new("1b3b43");
    public static readonly Color Line = new("b29a63");
    public static readonly Color Cream = new("fff0ce");
    public static readonly Color Mist = new("e0ebeb");
    public static readonly Color Muted = new("9db8b6");
    public static readonly Color Gold = new("f6bb62");
    public static readonly Color GoldPale = new("ffe4ad");
    public static readonly Color Teal = new("52c8b6");
    public static readonly Color TealPale = new("a5f7db");
    public static readonly Color Ink = new("10262d");
    public static readonly Color War = new("e2664f");

    private static FontFile? _display, _body, _bodyBold;

    /// <summary>Cormorant Bold: titles and nation names.</summary>
    public static Font Display => _display ??= GD.Load<FontFile>("res://assets/fonts/Cormorant-Bold.woff2");
    /// <summary>DM Sans Regular: running text.</summary>
    public static Font Body => _body ??= GD.Load<FontFile>("res://assets/fonts/DMSans-Regular.woff2");
    /// <summary>DM Sans Bold: labels and buttons.</summary>
    public static Font BodyBold => _bodyBold ??= GD.Load<FontFile>("res://assets/fonts/DMSans-Bold.woff2");

    public static StyleBoxFlat Box(Color fill, float radius = 12f, Color? border = null, float borderWidth = 1f, float pad = 0f)
    {
        var box = new StyleBoxFlat { BgColor = fill, AntiAliasing = true };
        box.SetCornerRadiusAll((int)radius);
        if (border.HasValue)
        {
            box.BorderColor = border.Value;
            box.SetBorderWidthAll((int)borderWidth);
        }
        box.SetContentMarginAll(pad);
        return box;
    }

    private static StyleBoxFlat? _labelPill;
    public static StyleBoxFlat LabelPill => _labelPill ??= Box(new Color(0.055f, 0.118f, 0.165f, 0.88f), 7f, new Color(1f, 1f, 1f, 0.16f));

    public static StyleBoxFlat Card(float pad = 12f) => Box(new Color(Panel, 0.96f), 14f, new Color(Line, 0.42f), 1f, pad);

    public static StyleBoxFlat Bar() => Box(new Color(Deep, 0.94f), 0f, null, 0f, 6f);

    public static Label Text(string text, int size = 14, Color? colour = null, Font? font = null)
    {
        var label = new Label { Text = text, MouseFilter = Control.MouseFilterEnum.Ignore };
        label.AddThemeFontOverride("font", font ?? Body);
        label.AddThemeFontSizeOverride("font_size", size);
        label.AddThemeColorOverride("font_color", colour ?? Mist);
        return label;
    }

    public static Label Title(string text, int size = 22, Color? colour = null) => Text(text, size, colour ?? Cream, Display);

    public enum Tone { Quiet, Primary, Warm, Ghost }

    public static Button Action(string text, Tone tone = Tone.Quiet, int size = 14)
    {
        var button = new Button { Text = text, FocusMode = Control.FocusModeEnum.None, ClipText = false };
        button.AddThemeFontOverride("font", BodyBold);
        button.AddThemeFontSizeOverride("font_size", size);
        (Color fill, Color down, Color border, Color ink) = tone switch
        {
            Tone.Primary => (Teal, new Color("3aa594"), new Color(TealPale, 0.9f), Ink),
            Tone.Warm => (Gold, new Color("d99a44"), new Color(GoldPale, 0.9f), Ink),
            Tone.Ghost => (new Color(1f, 1f, 1f, 0f), new Color(1f, 1f, 1f, 0.10f), new Color(1f, 1f, 1f, 0f), Cream),
            _ => (new Color("193842"), new Color("21555b"), new Color("8faaa6", 0.55f), Cream),
        };
        var normal = Box(fill, 10f, border, 1f, 0f);
        normal.ContentMarginLeft = normal.ContentMarginRight = 12f;
        normal.ContentMarginTop = normal.ContentMarginBottom = 8f;
        var pressed = (StyleBoxFlat)normal.Duplicate();
        pressed.BgColor = down;
        var disabled = (StyleBoxFlat)normal.Duplicate();
        disabled.BgColor = new Color(fill, fill.A * 0.35f);
        button.AddThemeStyleboxOverride("normal", normal);
        button.AddThemeStyleboxOverride("hover", normal);
        button.AddThemeStyleboxOverride("pressed", pressed);
        button.AddThemeStyleboxOverride("disabled", disabled);
        button.AddThemeStyleboxOverride("focus", new StyleBoxEmpty());
        foreach (var state in new[] { "font_color", "font_hover_color", "font_pressed_color", "font_focus_color", "font_hover_pressed_color" })
            button.AddThemeColorOverride(state, ink);
        button.AddThemeColorOverride("font_disabled_color", new Color(ink, 0.5f));
        button.CustomMinimumSize = new Vector2(44f, 40f);
        return button;
    }

    /// <summary>Metadata key under which a button names the effect it plays when pressed.</summary>
    public const string SoundKey = "sound";

    /// <summary>
    /// Gives a button its own press sound in place of the plain click: "page" for turning to
    /// another view, "turn" for the clock, "seal" for saving, "" for a button that stays silent.
    /// </summary>
    public static T Sound<T>(T button, string effect) where T : BaseButton
    {
        button.SetMeta(SoundKey, effect);
        return button;
    }

    public static PanelContainer Surface(StyleBox style)
    {
        var panel = new PanelContainer();
        panel.AddThemeStyleboxOverride("panel", style);
        return panel;
    }

    public static MarginContainer Pad(Control child, float left, float top, float right, float bottom)
    {
        // Padding never takes touches itself: what is underneath (often the map) stays reachable.
        var margin = new MarginContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
        margin.AddThemeConstantOverride("margin_left", (int)left);
        margin.AddThemeConstantOverride("margin_top", (int)top);
        margin.AddThemeConstantOverride("margin_right", (int)right);
        margin.AddThemeConstantOverride("margin_bottom", (int)bottom);
        margin.AddChild(child);
        return margin;
    }

    public static Color FromHex(string hex, Color fallback)
    {
        try { return new Color(hex); }
        catch { return fallback; }
    }
}
