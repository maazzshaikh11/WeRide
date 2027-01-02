"""Makes an editable IEEE-style Word copy of the paper from the LaTeX source.
Usage: python build_docx.py   (needs pandoc and python-docx)"""
import copy, os, re, subprocess, tempfile
from docx import Document
from docx.enum.text import WD_ALIGN_PARAGRAPH as AL
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
t = open(os.path.join(ROOT, "weride_icetti2027.tex"), encoding="utf8").read()
keys = re.findall(r"\\bibitem\{([^}]+)\}", t)
t = re.sub(r"~?\\cite\{([^}]+)\}", lambda m: (" " if m[0][0] == "~" else "") + ", ".join(f"[{keys.index(k.strip()) + 1}]" for k in m[1].split(",")), t)
t = re.sub(r"\\begin\{figure\*\}(.*?)\\caption\{(.*?)\\end\{figure\*\}", r"\\begin{figure}\1\\caption{WIDE \2\\end{figure}", t, flags=re.S)
labels, n = {}, {"figure": 0, "table": 0, "equation": 0}
for m in re.finditer(r"\\begin\{(figure|table|equation)\}.*?\\label\{([^}]+)\}", t, re.S):
    n[m[1]] += 1
    labels[m[2]] = ["", "I", "II", "III", "IV"][n[m[1]]] if m[1] == "table" else str(n[m[1]])
t = re.sub(r"\\ref\{([^}]+)\}", lambda m: labels[m[1]], t)
def cap(m):
    lab = re.search(r"\\label\{([^}]+)\}", m[0])[1]
    pre = f"TABLE {labels[lab]}. " if m[1] == "table" else f"Fig. {labels[lab]}. "
    return m[0].replace("\\caption{", "\\caption{" + pre).replace(pre + "WIDE ", "WIDE" + pre)
t = re.sub(r"\\begin\{(figure|table)\}.*?\\end\{\1\}", cap, t, flags=re.S)
def eq(m):
    lab = re.search(r"\\label\{([^}]+)\}", m[0])[1]
    b = re.sub(r"\\label\{[^}]+\}", "", m[1]).strip()
    return "\\[" + b + f" \\qquad ({labels[lab]})\\]"
t = re.sub(r"\\begin\{equation\}(.*?)\\end\{equation\}", eq, t, flags=re.S)
t = t.replace("m/s$^2$", "m/s\\textsuperscript{2}").replace("$^\\circ$", "°").replace("$R^2$", "R\\textsuperscript{2}")
t = re.sub(r"(?m)^\$\\sigma=(\d+)\$ &", r"σ = \1 m &", t)
t = t.replace("\\Bigl(", "\\left(").replace("\\Bigr)", "\\right)").replace("\\sum\\nolimits", "\\sum").replace("\\lVert", "\\|").replace("\\rVert", "\\|")
t = re.sub(r"\\includegraphics\[[^]]*\]\{(\w+)\}", r"\\includegraphics{\1.png}", t)
t = re.sub(r"\\todo\{((?:[^{}])*)\}", r"@@\1@@", t)
sec, sub = 0, 0
def head(m):
    global sec, sub
    if m[1] == "section":
        sec += 1; sub = 0
        return "\\section{" + ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"][sec - 1] + ". " + m[2] + "}"
    sub += 1
    return "\\subsection{" + "ABCDEFGHI"[sub - 1] + ". " + m[2] + "}"
t = re.sub(r"\\((?:sub)?section)\{([^}]*)\}", head, t)
t = re.sub(r"\\subsubsection\{([^}]*)\}", r"\n\n\\emph{\1:}", t)
i, j = t.index("\\begin{thebibliography}"), t.index("\\end{thebibliography}")
refs = re.split(r"\\bibitem\{[^}]+\}", t[i:j])[1:]
t = t[:i] + "\\section*{References}\n" + "\n\n".join(f"REF[{k}] {r.strip()}" for k, r in enumerate(refs, 1)) + t[j + len("\\end{thebibliography}"):]
g = lambda e: re.search(r"\\begin\{%s\}(.*?)\\end\{%s\}" % (e, e), t, re.S)[1].strip()
body = t[t.index("\\end{IEEEkeywords}") + 18:]
block = t[t.index("\\author{"):t.index("\\maketitle")]
people = []
for name, affil in zip(re.findall(r"\\IEEEauthorblockN\{([^}]*)\}", block), re.split(r"\\IEEEauthorblockA\{", block)[1:]):
    affil = re.sub(r"\\textit\{((?:[^{}]|\([^()]*\))*)\}", r"\1", affil.split("\\and")[0].split("\\linebreakand")[0]).strip().rstrip("}")
    people.append([name] + [x.strip() for x in affil.split("\\\\")])
authors = "\n\nAUTHGRID"
tex = ("\\documentclass{article}\\usepackage{amsmath,booktabs,graphicx}\\begin{document}\nTITLE" + re.search(r"\\title\{([^}]*)\}", t)[1]
       + authors
       + "\n\nABST" + g("abstract") + "\n\nKEYW" + g("IEEEkeywords") + "\n\n" + body)
with tempfile.TemporaryDirectory() as d:
    open(d + "/p.tex", "w", encoding="utf8").write(tex)
    subprocess.run(["pandoc", d + "/p.tex", "-o", d + "/p.docx", "--resource-path", os.path.join(ROOT, "figures")], check=True)
    doc = Document(d + "/p.docx")

def font(r, size=None, **k):
    r.font.name = "Times New Roman"
    rp = r._element.get_or_add_rPr(); f = rp.find(qn("w:rFonts"))
    for a in ("w:ascii", "w:hAnsi", "w:cs", "w:eastAsia"): f.set(qn(a), "Times New Roman")
    for a in ("w:asciiTheme", "w:hAnsiTheme", "w:cstheme", "w:eastAsiaTheme"): f.attrib.pop(qn(a), None)
    if size: r.font.size = Pt(size)
    r.font.color.rgb = k.pop("color", RGBColor(0, 0, 0))
    for a, v in k.items(): setattr(r.font, a, v)
def fmt(p, align, before=0, after=0, indent=0):
    f = p.paragraph_format; p.alignment = align
    f.space_before, f.space_after, f.first_line_indent, f.line_spacing = Pt(before), Pt(after), Mm(indent), 1.0
def strip(p, s):
    for r in p.runs:
        if s and r.text:
            k = len(os.path.commonprefix([r.text, s])); r.text, s = r.text[k:], s[k:]
for name, z in (("Normal", 10), ("Body Text", 10), ("First Paragraph", 10), ("Compact", 8), ("Image Caption", 8), ("Table Caption", 8)):
    doc.styles[name].font.size = Pt(z)
z = doc.styles.element.find(".//" + qn("w:docDefaults")).find(".//" + qn("w:sz"))
if z is not None: z.set(qn("w:val"), "20")
last, wide = None, []
for p in doc.paragraphs:
    if p.text == "AUTHGRID":  # two authors per row, no borders
        g = doc.add_table(rows=(len(people) + 2) // 3, cols=3); g.alignment = 1
        for k, person in enumerate(people):
            q = g.cell(k // 3, k % 3).paragraphs[0]
            for n, line in enumerate(person):
                r = q.add_run(line); font(r, 11 if n == 0 else 9, italic=n in (1, 2))
                if n < len(person) - 1: r.add_break()
            fmt(q, AL.CENTER, 0, 6)
        p._p.addprevious(g._tbl); last = p; p.runs[0].text = ""
for p in doc.paragraphs:
    if p.text.startswith("WIDE"): strip(p, "WIDE"); wide.append(p)
    x, st = p.text, p.style.name
    size, kw = 10, {}
    if x.startswith("TITLE"): strip(p, "TITLE"); fmt(p, AL.CENTER, 0, 10); size = 24
    elif x.startswith("AUTH"): strip(p, "AUTH"); fmt(p, AL.CENTER, 0, 2); size = 11; last = p
    elif x[:4] in ("ABST", "KEYW"):
        strip(p, x[:4]); fmt(p, AL.JUSTIFY, 0, 4, 4); size, kw = 9, dict(bold=True)
        lead = copy.deepcopy(p.runs[0]._element); p.runs[0]._element.addprevious(lead)
        p.runs[0].text = "Abstract—" if x[0] == "A" else "Index Terms—"; p.runs[0].italic = True
    elif st == "Heading 1": fmt(p, AL.CENTER, 9, 4); kw = dict(small_caps=True, bold=False)
    elif st == "Heading 2": fmt(p, AL.LEFT, 6, 3); kw = dict(italic=True, bold=False)
    elif x.startswith("REF["): strip(p, "REF"); fmt(p, AL.JUSTIFY, 0, 1); p.paragraph_format.left_indent = Mm(6); p.paragraph_format.first_line_indent = Mm(-6); size = 8
    elif x.startswith(("Fig. ", "TABLE ")) and "Caption" in st: fmt(p, AL.CENTER if x[0] == "T" else AL.JUSTIFY, 3, 6); size, kw = 8, dict(italic=False); p.paragraph_format.keep_with_next = x[0] == "T"
    elif p._element.findall(".//" + qn("w:drawing")): fmt(p, AL.CENTER, 6, 2); p.paragraph_format.keep_with_next = True
    elif p._element.findall(".//" + qn("m:oMathPara")): fmt(p, AL.CENTER, 3, 3)
    elif p._element.find(".//" + qn("w:numPr")) is not None: fmt(p, AL.JUSTIFY, 0, 1); p.paragraph_format.left_indent = Mm(6); p.paragraph_format.first_line_indent = Mm(-3.5)
    else: fmt(p, AL.JUSTIFY, 0, 0, 3.5)
    red = False
    for r in p.runs:
        parts = r.text.split("@@") if "@@" in r.text else None
        if parts:
            base = r._element
            for k, s in enumerate(parts):
                if k: red = not red
                e = copy.deepcopy(base); base.addprevious(e)
                q = type(r)(e, p); q.text = s; font(q, size, **dict(kw, color=RGBColor(200, 0, 0) if red else RGBColor(0, 0, 0)))
            base.getparent().remove(base)
        else: font(r, size, **dict(kw, color=RGBColor(200, 0, 0) if red else RGBColor(0, 0, 0)))
for tb in doc.tables:
    if "Dept." in tb.cell(0, 0).text: continue
    tb.alignment = 1
    tb.autofit = False
    share = {5: (21, 27, 11, 16, 11), 3: (48, 18, 18)}[len(tb.columns)] if "Noise" in tb.cell(0, 0).text or len(tb.columns) == 3 else (30, 12, 14, 12, 18)
    tw = tb._tbl.tblPr.find(qn("w:tblW")); tw.set(qn("w:type"), "dxa"); tw.set(qn("w:w"), str(int(sum(share) * 56.7)))
    for k, w in enumerate(share):
        tb.columns[k].width = Mm(w)
        for c in tb.columns[k].cells: c.width = Mm(w)
    for i, row in enumerate(tb.rows):
        for c in row.cells:
            for p in c.paragraphs:
                fmt(p, p.alignment, 0, 0); p.paragraph_format.keep_with_next = i < len(tb.rows) - 1
                for r in p.runs: font(r, 8)
W = Mm(88)
for e in doc.element.body.iter(qn("wp:extent"), qn("a:ext")):
    if e.get("cx"): h = int(int(e.get("cy")) * W / int(e.get("cx"))); e.set("cx", str(int(W))); e.set("cy", str(h))
s = doc.sections[-1]
s.page_width, s.page_height = Mm(210), Mm(297)
s.top_margin, s.bottom_margin, s.left_margin, s.right_margin = Mm(19), Mm(43), Mm(14.3), Mm(14.3)
sp = s._sectPr
def cols(x, k):
    for c in x.findall(qn("w:cols")): x.remove(c)
    c = OxmlElement("w:cols"); c.set(qn("w:num"), str(k)); c.set(qn("w:space"), "240"); x.append(c)
    for y in x.findall(qn("w:type")): x.remove(y)
    y = OxmlElement("w:type"); y.set(qn("w:val"), "continuous"); x.insert(0, y)
one = copy.deepcopy(sp); cols(one, 1); cols(sp, 2)
last._element.get_or_add_pPr().append(one); last.paragraph_format.space_after = Pt(14)
def sect(p, k):
    x = copy.deepcopy(sp); cols(x, k); p._element.get_or_add_pPr().append(x)
for c in wide:  # full-width figure: two columns end, one column holds picture and caption, two columns resume
    pic = c._p.getprevious()
    while not pic.findall(".//" + qn("w:drawing")): pic = pic.getprevious()
    for e in pic.iter(qn("wp:extent"), qn("a:ext")):
        if e.get("cx"): h = int(int(e.get("cy")) * Mm(145) / int(e.get("cx"))); e.set("cx", str(int(Mm(145)))); e.set("cy", str(h))
    brk = copy.deepcopy(c._p)
    for e in list(brk): brk.remove(e)
    pic.addprevious(brk); sect(type(c)(brk, c._parent), 2); sect(c, 1)
doc.core_properties.title = "WeRide research paper"; doc.core_properties.author = ""
doc.save(os.path.join(ROOT, "weride_icetti2027.docx"))
