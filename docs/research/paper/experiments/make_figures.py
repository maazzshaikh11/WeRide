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
    fig, ax = plt.subplots(figsize=(3.5, 3.15))
    ax.set_xlim(0, 100); ax.set_ylim(0, 92); ax.axis("off")
    ax.add_patch(FancyBboxPatch((0.5, 57), 99, 34, boxstyle="round,pad=0,rounding_size=1.5", fc="#ffffff", ec=INK, lw=1))
    ax.text(50, 88.8, "Rider's phone: React Native app", ha="center", va="top", weight="bold", fontsize=8.5)
    for x, t, b in ((2, "Tracking", "EKF\nspoof gate\nroute snap"), (26.4, "Safety", "DBSCAN\nOR-Set, HLC\nlocal queue"),
                    (50.8, "Routing", "route client\nturn guide\ncrew service"), (75.2, "FL, voice", "FedProx client\nclip and noise\nWebRTC mesh")):
        box(ax, x, 59.5, 22.8, 23, t, b, "#eaf1fb")
    box(ax, 0.5, 26, 34, 20, "Node.js server", "route ranking, ETA\nvoice signalling, FL")
    box(ax, 38.5, 26, 24, 20, "Go gateway", "1 Hz ride\nbroadcast")
    box(ax, 66.5, 26, 33, 20, "Firebase", "auth, Firestore rules\npush function")
    arrow(ax, (17.5, 57), (17.5, 46), "HTTPS\nSocket.io", 1.5, ha="left")
    arrow(ax, (50.5, 57), (50.5, 46), "WebSocket", 1.5, ha="left")
    arrow(ax, (83, 57), (83, 46), "SDK", 1.5, ha="left")
    box(ax, 0.5, 1, 34, 13, "ETA service", "Python, LightGBM")
    box(ax, 38.5, 1, 61, 13, "Map provider", "road routes, search, tiles, road snapping")
    arrow(ax, (17.5, 26), (17.5, 14))
    arrow(ax, (31, 26), (42, 14))
    save(fig, "architecture")


def sos():
    fig, ax = plt.subplots(figsize=(3.5, 2.25))
    ax.set_xlim(0, 100); ax.set_ylim(0, 66); ax.axis("off")
    box(ax, 0.5, 48, 29, 16, "Trigger", "hold button, or\ncrash countdown")
    box(ax, 35.5, 48, 29, 16, "Save on phone", "OR-Set add,\nHLC stamp", "#eaf1fb")
    box(ax, 70.5, 48, 29, 16, "SMS fallback", "rider's own\ncontacts")
    box(ax, 35.5, 24, 29, 12, "Network?")
    box(ax, 0.5, 21, 27, 17, "Queue", "retry on\nreconnect, restart", "#eaf1fb")
    box(ax, 70.5, 21, 29, 17, "Firestore", "membership and\nsender checked")
    box(ax, 70.5, 0.5, 29, 12.5, "Push to crew", "going / arrived")
    arrow(ax, (29.5, 56), (35.5, 56), style="->"); arrow(ax, (64.5, 56), (70.5, 56), style="->")
    arrow(ax, (50, 48), (50, 36), style="->")
    arrow(ax, (35.5, 31.5), (27.5, 31.5), "no", 0, 2.6, style="->")
    arrow(ax, (27.5, 27), (35.5, 27), style="->")
    arrow(ax, (64.5, 30), (70.5, 30), "yes", 0, 2.6, style="->")
    arrow(ax, (85, 21), (85, 13), style="->")
    save(fig, "sos_flow")


def screens():
    files = (os.path.join(OUT, "screen_a_hazard.png"), os.path.join(SHOTS, "plan-route.png"),
             os.path.join(SHOTS, "crash-countdown.png"), os.path.join(OUT, "screen_d_recap.png"))
    fig, axes = plt.subplots(1, 4, figsize=(3.5, 1.95), gridspec_kw=dict(wspace=0.04))
    for ax, f, lab in zip(axes, files, "abcd"):
        im = Image.open(f).convert("RGBA")
        bg = Image.new("RGB", im.size, "white"); bg.paste(im, (0, 0), im)
        w, h = bg.size
        ax.imshow(bg.crop((int(w * .055), int(h * .025), int(w * .945), int(h * .925))).resize((430, 890)))
        ax.set_title(f"({lab})", fontsize=8, y=-0.13); ax.axis("off")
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
