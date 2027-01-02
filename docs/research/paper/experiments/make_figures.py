"""Builds the paper's figures. Usage: python make_figures.py (needs matplotlib, pillow)."""
import os
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "figures")
SHOTS = os.path.join(HERE, "..", "..", "..", "..", "screenshots", "iphone")
INK, MUT, LINE = "#1a1a19", "#5c5b57", "#d9d8d4"
BLUE, GREEN, AMBER = "#2a78d6", "#1baf7a", "#eda100"
NUMBER = (254, 882, 480, 912)  # phone number on the sample SOS screen
plt.rcParams.update({"font.family": "serif", "font.serif": ["Liberation Serif", "Times New Roman"], "font.size": 8,
                     "text.color": INK, "axes.labelcolor": INK, "xtick.color": MUT, "ytick.color": MUT,
                     "axes.edgecolor": LINE, "pdf.fonttype": 42})


def save(fig, name):
    for ext in ("pdf", "png"):
        fig.savefig(os.path.join(OUT, f"{name}.{ext}"), dpi=300, bbox_inches="tight", pad_inches=0.03)
    plt.close(fig)


def box(ax, x, y, w, h, title, body="", fill="#f4f3ef"):
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0,rounding_size=1.2", fc=fill, ec=MUT, lw=0.7))
    ax.text(x + w / 2, y + h - 2.1 if body else y + h / 2, title, ha="center", va="top" if body else "center", weight="bold", fontsize=8)
    if body:
        ax.text(x + w / 2, y + h - 6.4, body, ha="center", va="top", fontsize=7, linespacing=1.2)


def arrow(ax, a, b, text="", dx=0.0, dy=0.0, ha="center", style="<->"):
    ax.annotate("", xy=b, xytext=a, arrowprops=dict(arrowstyle=style, lw=0.8, color=INK, shrinkA=0, shrinkB=0))
    if text:
        ax.text((a[0] + b[0]) / 2 + dx, (a[1] + b[1]) / 2 + dy, text, fontsize=6.8, ha=ha, va="center", color=INK, linespacing=1.1)


def architecture():
    """Full-width system view: what runs on the phone, which server it talks to, and who receives the result."""
    PHONE, SERVER, OUTSIDE = "#dfeafa", "#dcf3e9", "#f1f0ec"
    fig, ax = plt.subplots(figsize=(7.16, 3.75))
    ax.set_xlim(0, 100); ax.set_ylim(-4, 50); ax.axis("off")

    def card(x, y, w, h, title, lines=(), fill=PHONE, size=8.2):
        ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0,rounding_size=0.7", fc=fill, ec=MUT, lw=0.7))
        ax.text(x + w / 2, y + h - 1.1, title, ha="center", va="top", weight="bold", fontsize=size)
        for k, s in enumerate(lines):
            ax.text(x + w / 2, y + h - 4.1 - 2.35 * k, s, ha="center", va="top", fontsize=7.3)

    ax.add_patch(FancyBboxPatch((0, 24.5), 100, 25.5, boxstyle="round,pad=0,rounding_size=0.8", fc="#ffffff", ec=INK, lw=1.1))
    ax.text(50, 49.2, "WeRide app on each rider's phone", ha="center", va="top", weight="bold", fontsize=9)
    card(1.2, 30.2, 20.3, 15.8, "Learning and voice", ("FedProx training on phone", "clip and add noise", "WebRTC group voice", "spoken directions"))
    card(22.7, 30.2, 20.3, 15.8, "Routing", ("route choices", "hazard count per route", "arrival time", "turn guide"))
    card(44.2, 30.2, 21.3, 15.8, "Tracking", ("EKF: GPS + motion sensors", "fake-location check", "hold when parked", "snap to route"))
    card(66.7, 30.2, 32.1, 15.8, "Safety", ("crash detector with 15 s countdown", "CRDT alert store (OR-Set + HLC)", "offline queue, alerts sent first", "DBSCAN hazard groups"))
    card(1.2, 25.5, 97.6, 3.7, "On-phone storage: alerts, queues, ride log and training data are kept here first", size=7.8)

    card(0, 10.5, 43, 8.6, "Node.js server", ("ranks routes, serves arrival time,", "connects voice calls, averages model updates"), SERVER)
    card(44.2, 10.5, 21.3, 8.6, "Go gateway", ("sends live positions", "once per second"), SERVER)
    card(66.7, 10.5, 17.3, 8.6, "Firebase", ("login, access rules,", "shared data, push"), OUTSIDE)
    card(85.2, 10.5, 14.8, 8.6, "Mobile network", ("SMS, no mobile", "data needed"), OUTSIDE)
    card(0, -3, 20.3, 7.6, "Arrival-time service", ("Python, LightGBM",), SERVER)
    card(22.7, -3, 20.3, 7.6, "Map provider", ("road routes, map tiles",), OUTSIDE)
    card(44.2, -3, 39.8, 7.6, "Other riders' phones", ("live positions, hazards, alerts",), PHONE)
    card(85.2, -3, 14.8, 7.6, "SOS contacts", ("text with location",), OUTSIDE)

    def ar(x, y0, y1, style="->"):
        ax.annotate("", xy=(x, y1), xytext=(x, y0), arrowprops=dict(arrowstyle=style, lw=0.9, color=INK, shrinkA=0, shrinkB=0))
    for x, s in ((11, "<->"), (33, "<->"), (54.8, "<->"), (75.3, "<->"), (92.6, "->")):
        ar(x, 24.5, 19.1, s)
    for x, s in ((10, "<->"), (33, "<->"), (54.8, "->"), (75.3, "->"), (92.6, "->")):
        ar(x, 10.5, 4.6, s)
    for x, s in ((12, "voice set-up, model updates"), (34, "HTTPS"), (55.8, "WebSocket"), (76.3, "synced when online"), (91.6, "")):
        ax.text(x, 21.8, s, fontsize=6.9, ha="left", va="center", color=INK)
    save(fig, "architecture")


def sos():
    fig, ax = plt.subplots(figsize=(3.5, 2.5))
    ax.set_xlim(0, 100); ax.set_ylim(0, 74); ax.axis("off")
    box(ax, 0.5, 56, 29, 16, "Trigger", "hold button, or\ncrash countdown")
    box(ax, 35.5, 56, 29, 16, "Save on phone", "CRDT store\n(OR-Set + HLC)", "#dfeafa")
    box(ax, 70.5, 56, 29, 16, "SMS, always", "to the rider's\nown contacts")
    box(ax, 35.5, 29, 29, 12, "Internet?")
    box(ax, 0.5, 26.5, 27, 17, "Queue", "retry on\nreconnect, restart", "#dfeafa")
    box(ax, 70.5, 26.5, 29, 17, "Firestore", "membership and\nsender checked")
    box(ax, 70.5, 1, 29, 16, "Push to group", "riders reply\ngoing / arrived")
    arrow(ax, (29.5, 64), (35.5, 64), style="->"); arrow(ax, (64.5, 64), (70.5, 64), style="->")
    arrow(ax, (50, 56), (50, 41), style="->")
    arrow(ax, (35.5, 37.5), (27.5, 37.5), "no", 0, 2.6, style="->")
    arrow(ax, (27.5, 31.5), (35.5, 31.5), style="->")
    arrow(ax, (64.5, 35), (70.5, 35), "yes", 0, 2.6, style="->")
    arrow(ax, (85, 26.5), (85, 17), style="->")
    save(fig, "sos_flow")


def screens():
    files = (os.path.join(OUT, "screen_a_hazard.png"), os.path.join(SHOTS, "crash-countdown.png"),
             os.path.join(SHOTS, "sos-offline-queued.png"), os.path.join(OUT, "screen_d_recap.png"))
    names = ("(a) Hazard warning", "(b) Crash countdown", "(c) Alert saved offline", "(d) Ride recap")
    fig, axes = plt.subplots(1, 4, figsize=(7.16, 3.3), gridspec_kw=dict(wspace=0.06))
    for ax, f, lab in zip(axes, files, names):
        im = Image.open(f).convert("RGBA")
        bg = Image.new("RGB", im.size, "white"); bg.paste(im, (0, 0), im)
        w, h = bg.size
        if "sos-offline" in f:  # the sample contact's phone number is not needed in print
            px = bg.load(); x0, y0, x1, y1 = NUMBER
            bg.paste(px[x0 - 4, y0], (x0, y0, x1, y1))
        ax.imshow(bg.crop((int(w * .055), int(h * .025), int(w * .945), int(h * .925))), interpolation="lanczos")
        ax.set_title(lab, fontsize=8.5, y=-0.085); ax.axis("off")
    save(fig, "screens")


def clean(ax):
    for s in ("top", "right"):
        ax.spines[s].set_visible(False)
    ax.tick_params(length=0)


def results():
    fig, ax = plt.subplots(figsize=(3.5, 1.9))
    bins = ["0–2", "2–5", "5–10", "10–20", "20–100"]
    data = (("Rule-based", [4.67, 7.12, 7.32, 7.25, 13.77], AMBER), ("Linear", [3.58, 3.23, 5.01, 6.56, 11.29], GREEN),
            ("LightGBM", [1.55, 2.52, 4.81, 6.44, 9.48], BLUE))
    for k, (n, v, c) in enumerate(data):
        xs = [i + (k - 1) * 0.27 for i in range(5)]
        ax.bar(xs, v, 0.25, color=c, label=n)
        if n == "LightGBM":
            for x, y in zip(xs, v):
                ax.text(x, y + 0.25, f"{y:.1f}", ha="center", fontsize=6.8)
    ax.set_xticks(range(5), bins); ax.set_xlabel("Trip distance (km)"); ax.set_ylabel("MAE (min)")
    ax.yaxis.grid(True, color=LINE, lw=0.5); ax.set_axisbelow(True); clean(ax)
    ax.legend(frameon=False, fontsize=7.5, ncol=3, loc="upper left", bbox_to_anchor=(0, 1.16), handlelength=1, columnspacing=1.2)
    save(fig, "eta_by_distance")

    fig, ax = plt.subplots(figsize=(3.5, 1.75))
    r = [1, 5, 10, 15, 20]
    for n, v, c, m, dy in (("FedProx, μ = 0.1", [.06044, .02927, .01820, .01213, .00820], AMBER, "^", 5),
                           ("FedAvg", [.05516, .02713, .01666, .01073, .00697], GREEN, "s", 0),
                           ("FedProx, μ = 0.01", [.05567, .02734, .01682, .01088, .00710], BLUE, "o", 0)):
        ax.plot(r, v, color=c, marker=m, ms=4, lw=1.3, label=n, ls="--" if n == "FedAvg" else "-", mec="white", mew=0.5)
    ax.set_xticks(r); ax.set_ylim(0, 0.066); ax.set_xlabel("Federated round"); ax.set_ylabel("Mean squared error")
    ax.yaxis.grid(True, color=LINE, lw=0.5); ax.set_axisbelow(True); clean(ax)
    ax.legend(frameon=True, facecolor="white", edgecolor="white", framealpha=1, fontsize=7.5)
    save(fig, "fl_convergence")


if __name__ == "__main__":
    architecture(); sos(); screens(); results()
