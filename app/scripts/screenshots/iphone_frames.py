#!/usr/bin/env python3
"""Put each rendered scene inside an iPhone frame for the report.

Input:  the PNGs shoot.mjs writes (390x844 pt at 2x, one per scene).
Output: <out>/NN-name.png, plus INDEX.md listing them in order.

    python3 iphone_frames.py [rawDir] [outDir]
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

_pos = [a for a in sys.argv[1:] if not a.startswith('--')][:2] if not sys.argv[1:2] == ['--shot'] else []
RAW = _pos[0] if _pos else '/tmp/weride-shots'
OUT = _pos[1] if len(_pos) > 1 else os.path.normpath(
    os.path.join(os.path.dirname(__file__), '../../../screenshots/iphone'))

# scene → (file slug, caption). Order = the order a user meets the screens.
SCENES = [
    ('01-splash', 'splash', 'Splash'),
    ('02-promise', 'welcome', 'Welcome'),
    ('03-auth-phone', 'sign-in-phone', 'Sign in — phone number'),
    ('04-auth-otp', 'sign-in-otp', 'Sign in — code'),
    ('auth-otp-typed', 'sign-in-otp-filled', 'Sign in — code entered'),
    ('05-profile', 'profile-setup', 'Your profile'),
    ('06-perms', 'permissions', 'Permissions'),
    ('perm-prompt-location', 'permissions-location', 'Permissions — location prompt'),
    ('07-contact', 'emergency-contact', 'Emergency contact'),
    ('08-drill', 'safety-drill', 'Safety drill'),
    ('09-crew-start', 'crew-start', 'Start or join a crew'),
    ('10-join', 'join-crew', 'Join a crew'),
    ('join-error', 'join-crew-error', 'Join a crew — wrong code'),
    ('11-home', 'home', 'Home — planned ride'),
    ('11b-home-meetup', 'home-meetup', 'Home — meetup'),
    ('11c-home-live', 'home-live', 'Home — ride live'),
    ('11d-home-finished', 'home-finished', 'Home — ride finished'),
    ('12-crews', 'crews', 'Crews'),
    ('13-crew', 'crew-details', 'Crew details'),
    ('14-log', 'ride-log', 'Ride log'),
    ('15-recap', 'ride-recap', 'Ride recap'),
    ('16-me', 'profile', 'You (profile tab)'),
    ('17-safety', 'settings-safety', 'Settings — safety'),
    ('18-display', 'settings-display', 'Settings — display'),
    ('19-privacy', 'settings-privacy', 'Settings — privacy'),
    ('20-plan-where', 'plan-destination', 'Plan — destination'),
    ('21-plan-route', 'plan-route', 'Plan — route'),
    ('22-plan-when', 'plan-when', 'Plan — when'),
    ('23-plan-done', 'plan-done', 'Plan — ride created'),
    ('24-meetup', 'meetup', 'Meetup'),
    ('meetup-waiting', 'meetup-waiting', 'Meetup — waiting'),
    ('meetup-ready', 'meetup-ready', 'Meetup — ready to ride'),
    ('road-live', 'live-ride', 'Live ride'),
    ('live-gap', 'live-ride-rider-behind', 'Live ride — rider behind'),
    ('live-hazard-ahead', 'live-ride-hazard-ahead', 'Live ride — hazard ahead'),
    ('live-hazard-confirm', 'live-ride-hazard-confirm', 'Live ride — confirm hazard'),
    ('live-signal-incoming', 'live-ride-quick-signal', 'Live ride — quick signal'),
    ('live-rider-nosignal', 'live-ride-rider-offline', 'Live ride — rider offline'),
    ('live-ptt', 'live-ride-push-to-talk', 'Live ride — push to talk'),
    ('live-sheet-signals', 'sheet-quick-signals', 'Sheet — quick signals'),
    ('live-sheet-hazard', 'sheet-report-hazard', 'Sheet — report hazard'),
    ('road-stop', 'live-ride-stop', 'Live ride — stop added'),
    ('road-stop-late', 'live-ride-stop-late', 'Live ride — stop running late'),
    ('road-arrive', 'live-ride-arrived', 'Live ride — arrived'),
    ('sos-sent', 'sos-sent', 'SOS — sent'),
    ('sos-queued', 'sos-offline-queued', 'SOS — offline, queued'),
    ('sos-drill', 'sos-drill', 'SOS — drill'),
    ('sos-auto', 'sos-crash-detected', 'SOS — crash detected'),
    ('sos-incoming', 'sos-incoming', 'SOS — incoming'),
    ('sos-incoming-going', 'sos-incoming-responding', 'SOS — incoming, responding'),
    ('crash-countdown', 'crash-countdown', 'Crash countdown'),
    ('call-112', 'call-emergency-112', 'Call 112'),
]

# ── geometry, in 2x pixels (the render is 780x1688 = 390x844 pt at 2x) ──────
SW, SH = 780, 1688
SCR_R = 110          # display corner radius (55 pt)
BEZEL = 26           # (13 pt)
BODY_R = SCR_R + BEZEL
PAD = 64             # room for the shadow
CAP_H = 108
CX0, CY0 = PAD, PAD
SCREEN0 = (CX0 + BEZEL, CY0 + BEZEL)
CW, CH = SW + 2 * BEZEL + 2 * PAD, SH + 2 * BEZEL + 2 * PAD + CAP_H
BODY = (CX0, CY0, CX0 + SW + 2 * BEZEL, CY0 + SH + 2 * BEZEL)

TI = (23, 24, 27)      # titanium body
STATUS_FRAC = 0.040    # Android status bar height / image height (1080x2400 → 96 px)
INSET = 108            # top strip added above a device screenshot's app header (47 pt safe area + its own margin)
TI_EDGE = (72, 75, 82)  # highlight
BTN = (46, 48, 53)
INK_DARK, INK_LIGHT = (12, 12, 14), (255, 255, 255)


def font(size, bold=False):
    try:
        return ImageFont.truetype('/System/Library/Fonts/SFNS.ttf', size, index=1 if bold else 0)
    except OSError:
        return ImageFont.truetype('/System/Library/Fonts/Helvetica.ttc', size, index=1 if bold else 0)


def rounded_mask(size, radius):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), radius, fill=255)
    return m


def side_buttons(d):
    """Volume / action on the left, power on the right."""
    x0, _, x1, y2 = BODY
    h = y2 - CY0
    for top, length in ((0.13 * h, 62), (0.21 * h, 116), (0.29 * h, 116)):
        d.rounded_rectangle((x0 - 5, CY0 + top, x0 + 4, CY0 + top + length), 4, fill=BTN)
    d.rounded_rectangle((x1 - 4, CY0 + 0.23 * h, x1 + 5, CY0 + 0.23 * h + 170), 4, fill=BTN)


def status_bar(img, light):
    """Time, signal, wifi, battery, drawn over the app's own status-area strip."""
    d = ImageDraw.Draw(img)
    ink = INK_LIGHT if light else INK_DARK
    sx, sy = SCREEN0
    # Dynamic Island
    isl = (sx + SW // 2 - 108, sy + 24, sx + SW // 2 + 108, sy + 24 + 66)
    d.rounded_rectangle(isl, 33, fill=(0, 0, 0))
    f = font(34, bold=True)
    cy = sy + 58
    d.text((sx + 96, cy), '9:41', font=f, fill=ink, anchor='lm')
    # right-to-left: signal bars, wifi, battery (no overlap)
    right = sx + SW - 84
    ex = right - 54                                  # battery body left edge
    wx = ex - 12 - 22                                # wifi centre
    bars_r = wx - 22 - 12                            # signal bars right edge
    for i, bh in enumerate((9, 14, 19, 24)):
        x = bars_r - 62 + i * 17
        d.rounded_rectangle((x, cy + 10 - bh, x + 11, cy + 10), 3, fill=ink)
    for r in (22, 11):
        d.arc((wx - r, cy + 9 - r, wx + r, cy + 9 + r), 214, 326, fill=ink, width=5)
    d.ellipse((wx - 5, cy + 5, wx + 5, cy + 15), fill=ink)
    d.rounded_rectangle((ex, cy - 11, right, cy + 11), 6, outline=ink, width=3)
    d.rounded_rectangle((ex + 6, cy - 6, ex + (right - ex) * 0.75, cy + 6), 3, fill=ink)
    d.rounded_rectangle((right, cy - 4, right + 4, cy + 4), 2, fill=ink)


def top_luma(im):
    strip = im.convert('L').crop((0, 0, im.width, 96)).resize((1, 1), Image.BOX)
    return strip.getpixel((0, 0))


def from_screenshot(path):
    """A real device screenshot (any size) → the 780x1688 screen.

    Drops the Android status bar, then pads the top with a stretched, blurred slice of the map so the app's
    own header lands on the iPhone's 47 pt safe area, and fills the frame.
    shortcut: assumes an Android status bar of ~4% of the height (1080x2400 → 96 px); lower STATUS_FRAC for a
    capture with a larger one.
    """
    im = Image.open(path).convert('RGB')
    w, h = im.size
    content = im.crop((0, round(h * STATUS_FRAC), w, h))
    content = content.resize((SW, round(content.height * SW / w)), Image.LANCZOS)
    band = content.crop((0, 2, SW, 8)).resize((SW, INSET), Image.LANCZOS).filter(ImageFilter.GaussianBlur(4))
    out = Image.new('RGB', (SW, content.height + INSET))
    out.paste(band, (0, 0))
    out.paste(content, (0, INSET))
    if out.height > SH:
        # Slightly smaller than the frame: keep every row (the app's bottom row must not be cut) and let the map's
        # edge columns fill the two side strips.
        small = out.resize((round(SW * SH / out.height), SH), Image.LANCZOS)
        canvas = Image.new('RGB', (SW, SH))
        side = (SW - small.width + 1) // 2
        canvas.paste(small.crop((0, 0, 1, SH)).resize((side + 1, SH), Image.LANCZOS), (0, 0))
        canvas.paste(small.crop((small.width - 1, 0, small.width, SH)).resize((side + 1, SH), Image.LANCZOS),
                     (SW - side - 1, 0))
        canvas.paste(small, (side, 0))
        out = canvas
    return out


def frame(scene_png, caption, slug, out_dir=None):
    out_dir = out_dir or OUT
    if isinstance(scene_png, str):
        shot = Image.open(scene_png).convert('RGB')
        if Image.open(scene_png).size != (SW, SH):
            shot = from_screenshot(scene_png)
    else:
        shot = scene_png
    shot = shot.convert('RGB')
    if shot.size != (SW, SH):
        shot = shot.resize((SW, SH), Image.LANCZOS)
    canvas = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))

    shadow = Image.new('RGBA', (CW, CH), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((BODY[0] + 6, BODY[1] + 22, BODY[2] + 6, BODY[3] + 22), BODY_R,
                                            fill=(0, 0, 0, 120))
    canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(26)))

    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle(BODY, BODY_R, fill=TI)
    d.rounded_rectangle(BODY, BODY_R, outline=TI_EDGE, width=2)
    side_buttons(d)
    # bezel shadow line just outside the screen
    d.rounded_rectangle((SCREEN0[0] - 3, SCREEN0[1] - 3, SCREEN0[0] + SW + 2, SCREEN0[1] + SH + 2), SCR_R + 3,
                        outline=(0, 0, 0), width=4)

    canvas.paste(shot, SCREEN0, rounded_mask((SW, SH), SCR_R))
    # home indicator (iOS gesture bar) over the app's bottom safe area
    bar_ink = (255, 255, 255, 150) if top_luma(shot) < 128 else (12, 12, 14, 150)
    py = SCREEN0[1] + SH - 26
    ImageDraw.Draw(canvas).rounded_rectangle((SCREEN0[0] + SW // 2 - 140, py, SCREEN0[0] + SW // 2 + 140, py + 10),
                                             5, fill=bar_ink)
    status_bar(canvas, top_luma(shot) < 128)

    d = ImageDraw.Draw(canvas)
    f = font(36)
    ty = BODY[3] + 44
    d.text((CW // 2, ty), caption, font=f, fill=(107, 114, 128, 255), anchor='ma')
    assert d.textlength(caption, font=f) < CW - 40, f'caption too wide: {caption}'

    out = os.path.join(out_dir, f'{slug}.png')
    canvas.save(out, optimize=True)
    return out


def main():
    if '--shot' in sys.argv:                     # one real device screenshot, not the harness renders
        a = sys.argv
        shot = a[a.index('--shot') + 1]
        slug = a[a.index('--slug') + 1] if '--slug' in a else os.path.splitext(os.path.basename(shot))[0]
        cap = a[a.index('--caption') + 1] if '--caption' in a else slug
        out_dir = a[a.index('--out') + 1] if '--out' in a else OUT
        os.makedirs(out_dir, exist_ok=True)
        print('wrote', frame(shot, cap, slug, out_dir))
        return
    os.makedirs(OUT, exist_ok=True)
    missing = [s for s, _, _ in SCENES if not os.path.exists(os.path.join(RAW, f'{s}.png'))]
    assert not missing, f'missing renders: {missing} — run shoot.mjs first'
    rows = []
    for i, (scene, slug, caption) in enumerate(SCENES, 1):
        p = frame(os.path.join(RAW, f'{scene}.png'), caption, slug)
        rows.append((f'{i:02d}', slug, caption))
        print(f'{i:02d} {slug:<28} {caption}')
    with open(os.path.join(OUT, 'INDEX.md'), 'w') as fh:
        fh.write('# WeRide — app screens (iPhone frame)\n\n'
                 'Rendered from the app\'s real screens (`app/scripts/screenshots`) at 390 × 844 pt, framed '
                 'in an iPhone. Regenerate: `python3 app/scripts/screenshots/iphone_frames.py`.\n\n'
                 '| # | Image | Screen |\n|---|---|---|\n')
        for n, slug, caption in rows:
            fh.write(f'| {n} | [`{slug}.png`]({slug}.png) | {caption} |\n')
    print(f'\n{len(rows)} frames → {OUT}')


if __name__ == '__main__':
    main()
