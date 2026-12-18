"""Build data/ncert-gurukul.json.gz from the AIKosh "Gurukul" NCERT Q&A CSV.

    python -I scripts/build_ncert.py path/to/gurukul_dataset.csv

Cleans the raw file (class/subject spellings, mojibake, LaTeX -> plain text,
duplicate questions, LLM artefacts in the context column), names the chapters
after the NCERT textbooks, and tags each question with an estimated Bloom level
and difficulty. Every question is imported into a school as a *draft*: the
answers were machine-written and some are wrong, so a teacher approves them.
"""
import csv, gzip, json, re, sys
from collections import OrderedDict

csv.field_size_limit(10**9)

HINDI_BOOKS = {
    9: {"1": "कृतिका", "2": "क्षितिज", "3": "संचयन", "4": "स्पर्श", "flood": "कृतिका"},
    10: {"1": "कृतिका", "2": "क्षितिज", "3": "स्पर्श", "4": "संचयन"},
    11: {"1": "वितान", "2": "आरोह"},
    12: {"1": "आरोह"},
}

N = {  # (class, subject) -> {code suffix -> chapter name}
    (9, "Maths"): {1: "Number Systems", 2: "Polynomials", 3: "Coordinate Geometry", 4: "Linear Equations in Two Variables", 5: "Introduction to Euclid's Geometry",
                   6: "Lines and Angles", 7: "Triangles", 8: "Quadrilaterals", 9: "Areas of Parallelograms and Triangles", 10: "Heron's Formula",
                   11: "Surface Areas and Volumes", 12: "Statistics", 13: "Surface Areas and Volumes", 14: "Statistics and Probability"},
    (9, "Science"): {1: "Matter in Our Surroundings", 2: "Is Matter Around Us Pure?", 3: "Atoms and Molecules", 4: "Structure of the Atom",
                     5: "The Fundamental Unit of Life", 6: "Tissues", 7: "Diversity in Living Organisms", 8: "Motion", 9: "Force and Laws of Motion",
                     10: "Gravitation", 11: "Work and Energy", 12: "Sound", 13: "Why Do We Fall Ill?", 14: "Natural Resources", 15: "Improvement in Food Resources"},
    (10, "Maths"): {1: "Real Numbers", 2: "Polynomials", 3: "Pair of Linear Equations in Two Variables", 4: "Quadratic Equations", 5: "Arithmetic Progressions",
                    6: "Triangles", 7: "Coordinate Geometry", 8: "Introduction to Trigonometry", 9: "Some Applications of Trigonometry", 10: "Circles",
                    11: "Areas Related to Circles", 12: "Surface Areas and Volumes", 13: "Statistics", 14: "Probability"},
    (10, "Science"): {1: "Chemical Reactions and Equations", 2: "Acids, Bases and Salts", 3: "Metals and Non-metals", 4: "Carbon and its Compounds",
                      5: "Life Processes", 6: "Control and Coordination", 7: "How do Organisms Reproduce?", 8: "Heredity and Evolution",
                      9: "Light – Reflection and Refraction", 10: "The Human Eye and the Colourful World", 11: "Electricity",
                      12: "Magnetic Effects of Electric Current", 13: "Our Environment"},
    (11, "Biology"): {1: "The Living World", 2: "Biological Classification", 3: "Plant Kingdom", 4: "Animal Kingdom", 5: "Morphology of Flowering Plants",
                      6: "Anatomy of Flowering Plants", 8: "Cell: The Unit of Life", 9: "Biomolecules", 10: "Cell Cycle and Cell Division",
                      11: "Photosynthesis in Higher Plants", 12: "Respiration in Plants", 14: "Breathing and Exchange of Gases", 15: "Body Fluids and Circulation",
                      16: "Excretory Products and their Elimination", 18: "Neural Control and Coordination", 19: "Chemical Coordination and Integration"},
    (11, "Chemistry"): {1: "Some Basic Concepts of Chemistry", 2: "Structure of Atom", 3: "Classification of Elements and Periodicity in Properties",
                        4: "Chemical Bonding and Molecular Structure", 5: "Thermodynamics", 6: "Equilibrium", 7: "Redox Reactions",
                        8: "Organic Chemistry – Some Basic Principles and Techniques", 9: "Hydrocarbons"},
    (11, "Maths"): {2: "Sets, Relations and Functions", 3: "Trigonometric Functions", 4: "Complex Numbers and Quadratic Equations", 5: "Linear Inequalities",
                    6: "Permutations and Combinations", 9: "Straight Lines", 10: "Conic Sections", 12: "Limits and Derivatives", 13: "Limits and Derivatives",
                    14: "Probability"},
    (11, "Physics"): {1: "Units and Measurements", 2: "Motion in a Straight Line", 3: "Motion in a Plane", 4: "Laws of Motion", 5: "Work, Energy and Power",
                      6: "System of Particles and Rotational Motion", 7: "Gravitation", 8: "Mechanical Properties of Solids", 10: "Thermal Properties of Matter",
                      11: "Oscillations", 12: "Kinetic Theory", 13: "Oscillations", 14: "Waves"},
    (12, "Biology"): {1: "Sexual Reproduction in Flowering Plants", 2: "Human Reproduction", 3: "Reproductive Health", 4: "Principles of Inheritance and Variation",
                      5: "Molecular Basis of Inheritance", 6: "Evolution", 7: "Human Health and Disease", 8: "Microbes in Human Welfare",
                      9: "Biotechnology: Principles and Processes", 10: "Biotechnology and its Applications", 11: "Organisms and Populations",
                      12: "Ecosystem", 13: "Biodiversity and Conservation"},
    (12, "Chemistry"): {1: "Solutions", 2: "Electrochemistry", 3: "Chemical Kinetics", 4: "The d- and f-Block Elements", 5: "Coordination Compounds",
                        6: "Haloalkanes and Haloarenes", 7: "Alcohols, Phenols and Ethers", 8: "Aldehydes, Ketones and Carboxylic Acids", 9: "Amines", 10: "Biomolecules"},
    (12, "Physics"): {1: "Electric Charges and Fields", 2: "Electrostatic Potential and Capacitance", 3: "Current Electricity", 4: "Moving Charges and Magnetism",
                      5: "Magnetism and Matter", 6: "Current Electricity", 7: "Alternating Current", 8: "Electromagnetic Waves", 9: "Ray Optics and Optical Instruments",
                      10: "Wave Optics", 11: "Dual Nature of Radiation and Matter", 12: "Atoms", 13: "Nuclei", 14: "Semiconductor Electronics"},
}
SS10 = {"civics": ["Power Sharing", "Federalism", "Gender, Religion and Caste", "Political Parties", "Outcomes of Democracy"],
        "economics": ["Development", "Sectors of the Indian Economy", "Money and Credit", "Globalisation and the Indian Economy", "Consumer Rights"],
        "geography": ["Resources and Development", "Forest and Wildlife Resources", "Water Resources", "Agriculture", "Minerals and Energy Resources",
                      "Manufacturing Industries", "Lifelines of National Economy"],
        "history": ["The Rise of Nationalism in Europe", "Nationalism in India", "The Making of a Global World", "The Age of Industrialisation",
                    "Print Culture and the Modern World"]}
SS9 = {"civics": ["What is Democracy? Why Democracy?", "Constitutional Design", "Electoral Politics", "Working of Institutions", "Democratic Rights"],
       "eco": ["The Story of Village Palampur", "People as Resource", "Poverty as a Challenge", "Food Security in India"],
       "geo": ["India – Size and Location", "Physical Features of India", "Drainage", "Climate", "Natural Vegetation and Wildlife", "Population"],
       "history": ["The French Revolution", "Socialism in Europe and the Russian Revolution", "Nazism and the Rise of Hitler",
                   "Forest Society and Colonialism", "Pastoralists in the Modern World"]}
SS_PART = {"civics": "Civics", "economics": "Economics", "eco": "Economics", "geography": "Geography", "geo": "Geography", "history": "History"}
ENG = {
    (9, "eng_poem"): ["The Road Not Taken", "Wind", "Rain on the Roof", "The Lake Isle of Innisfree", "A Legend of the Northland", "No Men Are Foreign",
                      "On Killing a Tree", "A Slumber Did My Spirit Seal"],
    (9, "eng_prose"): ["The Fun They Had", "The Sound of Music", "The Little Girl", "A Truly Beautiful Mind", "The Snake and the Mirror", "My Childhood",
                       "Reach for the Top", "Kathmandu", "If I Were You"],
    (10, "eng_ff"): ["A Letter to God", "Nelson Mandela: Long Walk to Freedom", "Two Stories about Flying", "From the Diary of Anne Frank",
                     "Glimpses of India", "Mijbil the Otter", "Madam Rides the Bus", "The Sermon at Benares", "The Proposal"],
    (10, "eng_fpf"): ["A Triumph of Surgery", "The Thief's Story", "The Midnight Visitor", "A Question of Trust", "Footprints without Feet",
                      "The Making of a Scientist", "The Necklace", "Bholi", "The Proposal (revision)"],
    (11, "english_hb"): ["The Portrait of a Lady", "We're Not Afraid to Die", "Discovering Tut: the Saga Continues", "The Ailing Planet", "The Adventure",
                         "Silk Road", "Note-making", "Summarising", "Sub-titling", "Essay Writing", "Letters and Résumé", "Creative Writing"],
    (12, "english_f"): ["The Last Lesson", "Lost Spring", "Indigo (vocabulary)", "The Rattrap", "Indigo", "Poets and Pancakes", "The Interview",
                        "Going Places", "My Mother at Sixty-Six"],
}

def chapter_name(cls, subj, code):
    c = code.strip()
    low = c.lower().replace(".pdf", "")
    m = re.search(r"(\d+)$", low)
    num = int(m.group(1)) if m else None
    if subj == "Hindi":
        hm = re.match(r"hindi_(\w+?)_(\d+)", low)
        if hm:
            book = HINDI_BOOKS.get(cls, {}).get(hm.group(1), "हिंदी")
            return f"{book} – पाठ {int(hm.group(2))}"
        return None
    if subj == "Social Science":
        sm = re.match(r"(?:ss_)?(civics|economics|eco|geography|geo|history)_(\d+)", low)
        if sm:
            names = (SS10 if cls == 10 else SS9)[sm.group(1)]
            i = int(sm.group(2)) - 1
            return f"{SS_PART[sm.group(1)]}: {names[i]}" if i < len(names) else None
        return None
    if subj == "English":
        if low.startswith("eng_we"):
            return f"Words and Expressions – Unit {num}"
        for (k, prefix), names in ENG.items():
            if k == cls and low.startswith(prefix) and num and num <= len(names):
                return names[num - 1]
        return None
    if cls == 12 and subj == "Maths":
        t = re.sub(r"^[a-z]+_\d+", "", c, flags=re.I).strip()
        return t.title().replace(" And ", " and ").replace(" Of ", " of ") if t else None
    return N.get((cls, subj), {}).get(num)

TEX = [(r"\\left|\\right|\\displaystyle|\\,|\\;|\\!", ""), (r"\\times", "×"), (r"\\cdot", "·"), (r"\\div", "÷"), (r"\\pm", "±"),
       (r"\\le(q)?\b", "≤"), (r"\\ge(q)?\b", "≥"), (r"\\neq?\b", "≠"), (r"\\approx", "≈"), (r"\\infty", "∞"), (r"\\pi", "π"),
       (r"\\theta", "θ"), (r"\\alpha", "α"), (r"\\beta", "β"), (r"\\gamma", "γ"), (r"\\lambda", "λ"), (r"\\omega", "ω"), (r"\\Delta", "Δ"),
       (r"\\mu", "μ"), (r"\\rho", "ρ"), (r"\\sigma", "σ"), (r"\\circ", "°"), (r"\\degree", "°"), (r"\\rightarrow|\\to\b", "→"), (r"\\in\b", "∈"),
       (r"\\(mathrm|text|mathbf|mathbb|operatorname)\{([^{}]*)\}", r"\2"), (r"\\vec\{([^{}]*)\}", r"\1⃗"), (r"\\int", "∫"), (r"\\sum", "Σ"),
       (r"\\(sin|cos|tan|cot|sec|csc|log|ln|lim|max|min|exp)(?![a-zA-Z])", r"\1"),
       (r"\\Rightarrow|\\implies", "⇒"), (r"\\Leftrightarrow|\\iff", "⇔"), (r"\\Omega", "Ω"), (r"\\ldots|\\cdots|\\dots", "…"),
       (r"\\prime", "′"), (r"\\angle", "∠"), (r"\\triangle", "△"), (r"\\perp", "⊥"), (r"\\parallel", "∥"), (r"\\phi|\\varphi", "φ"),
       (r"\\epsilon|\\varepsilon", "ε"), (r"\\delta", "δ"), (r"\\tau", "τ"), (r"\\eta", "η"), (r"\\cup", "∪"), (r"\\cap", "∩"),
       (r"\\subseteq?", "⊆"), (r"\\forall", "∀"), (r"\\exists", "∃"), (r"\\quad|\\qquad", " "), (r"\\%", "%"),
       (r"\\begin\{[a-z*]+\}|\\end\{[a-z*]+\}", " "), (r"\\\\", "\n"), (r"&", " "), (r"\\[a-zA-Z]+", "")]

def plain(s):
    if not s:
        return ""
    s = s.replace("\ufffd", "×") if re.search(r"\d\s*\ufffd\s*10", s) else s.replace("\ufffd", "")
    if "\\" in s or "$" in s:
        s = s.replace("\\\\", "\\")
        s = re.sub(r"\\neq?(?![a-zA-Z])", "≠", s)
        s = re.sub(r"\\nu(?![a-zA-Z])", "ν", s)
        s = re.sub(r"\\n(?!abla|ot)", "\n", s)  # literal "\n" line breaks
        s = re.sub(r"\\hat\{?([a-zA-Z])\}?", lambda m: m.group(1) + "\u0302", s)
        for _ in range(6):
            s = re.sub(r"\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}", r"(\1)/(\2)", s)
            s = re.sub(r"\\sqrt\{([^{}]*)\}", r"√(\1)", s)
            s = re.sub(r"\\binom\{([^{}]*)\},?\{([^{}]*)\}", r"C(\1, \2)", s)
        for a, b in TEX:
            s = re.sub(a, b, s)
        s = re.sub(r"\^\{([^{}]*)\}", r"^\1", s)
        s = re.sub(r"_\{([^{}]*)\}", r"_\1", s)
        s = re.sub(r"\\[()\[\]]|\$", "", s)
        s = s.replace("{", "").replace("}", "")
    s = s.replace("^°", "°")
    return re.sub(r"[ \t]+", " ", s).strip()

def clean_context(s):
    s = re.sub(r"^\s*(the )?context when refined[^:\n]*:\s*", "", s.strip(), flags=re.I)
    s = re.sub(r"^\s*(refined context|here is the refined context)[^:\n]*:\s*", "", s, flags=re.I)
    seen, out = set(), []
    for p in re.split(r"\n\s*\n", s):
        k = re.sub(r"\W+", "", p.lower())
        if k and k not in seen:
            seen.add(k); out.append(p.strip())
    return plain("\n\n".join(out))[:1500]

def bloom(q):
    t = q.lower()
    if re.search(r"\b(justify|evaluate|assess|do you agree|critically|give reasons? for your)\b", t): return "evaluate"
    if re.search(r"\b(differentiate|distinguish|compare|contrast|analy[sz]e|difference between|why does|why do|why is|why are)\b", t): return "analyze"
    if re.search(r"\b(calculate|find|solve|prove|show that|evaluate the|determine|construct|draw|compute|simplify|convert|derive)\b", t): return "apply"
    if re.search(r"\b(explain|describe|discuss|how does|how do|what happens|interpret|summari[sz]e|illustrate)\b", t): return "understand"
    return "remember"

def difficulty(q, a, b):
    n = len(a)
    if b in ("evaluate", "analyze") or n > 450: return 3
    if b == "remember" and n < 120: return 1
    return 2

def main(src, dst):
    rows = list(csv.DictReader(open(src, encoding="utf-8", newline="")))
    chapters = OrderedDict(); qs = []; seen = set(); dropped = {"no_chapter": 0, "duplicate": 0, "unnamed": 0, "empty": 0}
    for r in rows:
        cls = int(re.sub(r"\D", "", r["Class"]) or 0)
        subj = r["Subject"].replace("_", " ").strip()
        code = r["Chapter"].strip()
        q, a = plain(r["Question"]), plain(r["Answer"])
        q = re.sub(r"^\(?\d+[a-z]?[.)]\s+", "", q)
        if not code: dropped["no_chapter"] += 1; continue
        if len(q) < 8 or len(a) < 1: dropped["empty"] += 1; continue
        name = chapter_name(cls, subj, code)
        if not name: dropped["unnamed"] += 1; continue
        key = (cls, subj, re.sub(r"\W+", "", q.lower()))
        if key in seen: dropped["duplicate"] += 1; continue
        seen.add(key)
        ck = (cls, subj, name)
        if ck not in chapters:
            chapters[ck] = {"id": len(chapters), "cls": cls, "subject": subj, "name": name, "order": 0, "codes": set()}
        chapters[ck]["codes"].add(code)
        b = bloom(q)
        qs.append({"c": chapters[ck]["id"], "q": q, "a": a, "x": clean_context(r["Context"]), "b": b, "d": difficulty(q, a, b),
                   "l": "hi" if subj == "Hindi" else "en"})
    for ch in chapters.values():  # textbook order from the lowest code number
        nums = [int(m.group(1)) for c in ch["codes"] if (m := re.search(r"(\d+)", c.split("_")[-1] if "_" in c else c))]
        ch["order"] = min(nums) if nums else 99
        del ch["codes"]
    out = {"source": "AIKosh Gurukul NCERT Q&A dataset (classes 9-12)", "chapters": list(chapters.values()), "questions": qs}
    with gzip.open(dst, "wt", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(rows)} rows -> {len(qs)} questions in {len(chapters)} chapters; dropped {dropped}")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "data/ncert-gurukul.json.gz")
