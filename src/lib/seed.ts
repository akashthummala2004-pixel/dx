import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { bulkInsert, type Row, type Tx } from "./db";

/**
 * Demo data: two fictional tenants.
 *  1. Sri Saraswathi Vidyalayam Group: CBSE school group with 6 branches (Class 8)
 *  2. Mind Masters Institute of Technology: engineering college (CSE/ECE, OBE)
 * All accounts use the password "demo1234".
 */

type Q = [sub: string, stem: string, opts: string[], ans: number, bloom: string, diff: number, co?: string];

const MATH: Record<string, Record<string, Q[]>> = {
  "Rational Numbers": {
    "Properties of rational numbers": [
      ["", "Which property is shown by 2/3 + (−5/7) = (−5/7) + 2/3?", ["Commutativity of addition", "Associativity of addition", "Distributivity", "Closure"], 0, "remember", 1],
      ["", "The multiplicative inverse of −7/9 is:", ["7/9", "−9/7", "9/7", "−7/9"], 1, "understand", 1],
    ],
    "Rational numbers on number line": [
      ["", "On a number line, −3/4 lies between:", ["0 and 1", "−1 and 0", "−2 and −1", "1 and 2"], 1, "understand", 1],
      ["", "Which rational number is exactly halfway between 1/4 and 3/4?", ["1/2", "1/3", "2/3", "3/8"], 0, "apply", 2],
    ],
    "Rational numbers between two numbers": [
      ["", "How many rational numbers lie between 1/3 and 1/2?", ["None", "Exactly one", "Exactly ten", "Infinitely many"], 3, "understand", 2],
      ["", "Which of these lies between 2/5 and 3/5?", ["1/5", "9/20", "7/10", "4/5"], 1, "apply", 2],
    ],
  },
  "Linear Equations in One Variable": {
    "Variables on both sides": [
      ["", "Solve: 3x − 5 = x + 7", ["x = 6", "x = 1", "x = 3", "x = −6"], 0, "apply", 1],
      ["", "Solve: 5(x − 2) = 3x + 4", ["x = 3", "x = 7", "x = 5", "x = −7"], 1, "apply", 2],
    ],
    "Word problems": [
      ["", "The sum of two consecutive odd numbers is 56. The larger number is:", ["27", "29", "31", "25"], 1, "apply", 2],
      ["", "Ravi is 3 times as old as his son. In 12 years he will be twice as old. Ravi's present age is:", ["24", "30", "36", "42"], 2, "analyze", 3],
    ],
    "Reducing equations to simpler form": [
      ["", "Solve: (x + 3)/4 = (x − 1)/2", ["x = 5", "x = 3", "x = −5", "x = 1"], 0, "apply", 2],
      ["", "The first step to solve (2x − 1)/3 = x/2 is to:", ["Cross-multiply by 6 (LCM)", "Subtract x from both sides", "Divide both sides by 2", "Add 1 to both sides"], 0, "understand", 2],
    ],
  },
  "Squares and Square Roots": {
    "Properties of square numbers": [
      ["", "Which of these can never be the units digit of a perfect square?", ["1", "4", "7", "9"], 2, "remember", 1],
      ["", "The square of an odd number is always:", ["Even", "Odd", "Prime", "A multiple of 4"], 1, "understand", 1],
    ],
    "Square root by prime factorisation": [
      ["", "Using prime factorisation, √324 =", ["16", "18", "17", "19"], 1, "apply", 2],
      ["", "The smallest number by which 180 must be multiplied to make it a perfect square is:", ["2", "3", "5", "6"], 2, "analyze", 3],
    ],
    "Square root by division method": [
      ["", "Using the long-division method, √1764 =", ["38", "42", "44", "48"], 1, "apply", 2],
      ["", "In the division method, digits of the number are first paired starting from:", ["The left", "The units place (right)", "The middle", "Any place"], 1, "remember", 2],
    ],
  },
  "Algebraic Expressions and Identities": {
    "Multiplying polynomials": [
      ["", "(2x + 3)(x − 4) =", ["2x² − 5x − 12", "2x² + 5x − 12", "2x² − 11x − 12", "2x² − 5x + 12"], 0, "apply", 2],
      ["", "The degree of the product (x² + 1)(x³ − x) is:", ["3", "5", "6", "2"], 1, "understand", 2],
    ],
    "Standard identities": [
      ["", "(a − b)² equals:", ["a² − b²", "a² − 2ab + b²", "a² + 2ab + b²", "a² + b²"], 1, "remember", 1],
      ["", "Using an identity, 103 × 97 =", ["9991", "9999", "10009", "9901"], 0, "apply", 2],
    ],
    "Factorisation using identities": [
      ["", "Factorise: x² − 49", ["(x − 7)²", "(x + 7)(x − 7)", "(x + 49)(x − 1)", "(x − 7)(x − 7)"], 1, "apply", 2],
      ["", "Factorise: 4y² + 12y + 9", ["(2y + 3)²", "(4y + 3)²", "(2y − 3)²", "(2y + 9)(2y + 1)"], 0, "analyze", 3],
    ],
  },
  Mensuration: {
    "Area of trapezium and polygons": [
      ["", "Area of a trapezium with parallel sides 10 cm and 6 cm and height 4 cm is:", ["32 cm²", "64 cm²", "40 cm²", "24 cm²"], 0, "apply", 1],
      ["", "A rhombus has diagonals 16 cm and 12 cm. Its area is:", ["192 cm²", "96 cm²", "48 cm²", "28 cm²"], 1, "apply", 2],
    ],
    "Surface area of solids": [
      ["", "Total surface area of a cube of side 5 cm is:", ["125 cm²", "100 cm²", "150 cm²", "25 cm²"], 2, "apply", 1],
      ["", "Curved surface area of a cylinder with r = 7 cm, h = 10 cm (π = 22/7) is:", ["220 cm²", "440 cm²", "1540 cm²", "308 cm²"], 1, "apply", 2],
    ],
    "Volume of solids": [
      ["", "A water tank is 2 m × 1.5 m × 1 m. How many litres does it hold?", ["300 L", "3000 L", "30 L", "30000 L"], 1, "apply", 2],
      ["", "If the radius of a cylinder is doubled and height kept the same, its volume becomes:", ["Double", "Triple", "Four times", "Half"], 2, "analyze", 3],
    ],
  },
};

const SCIENCE: Record<string, Record<string, Q[]>> = {
  "Force and Pressure": {
    "Contact and non-contact forces": [["", "Which of these is a non-contact force?", ["Friction", "Muscular force", "Magnetic force", "Tension in a rope"], 2, "remember", 1]],
    Pressure: [["", "Why do school bags have broad straps?", ["To look attractive", "To reduce pressure on the shoulders", "To increase pressure", "To make the bag lighter"], 1, "understand", 1]],
    "Atmospheric pressure": [["", "We do not feel crushed by atmospheric pressure because:", ["It acts only on the head", "The pressure inside our body balances it", "It is very small", "Air has no weight"], 1, "understand", 2]],
  },
  Friction: {
    "Factors affecting friction": [["", "Friction depends mainly on:", ["Colour of surfaces", "Nature of the surfaces in contact", "Temperature only", "Shape of the object"], 1, "remember", 1]],
    "Increasing and reducing friction": [["", "Ball bearings are used in machines to:", ["Increase friction", "Reduce friction by rolling", "Generate heat", "Increase weight"], 1, "understand", 1]],
    "Fluid friction": [["", "Aeroplanes and fish have streamlined shapes in order to:", ["Look better", "Reduce drag (fluid friction)", "Increase lift only", "Store fuel"], 1, "apply", 2]],
  },
  Sound: {
    "Sound by vibration": [["", "In humans, sound is produced by the vibration of the:", ["Eardrum", "Vocal cords in the larynx", "Tongue", "Lungs"], 1, "remember", 1]],
    "Amplitude and frequency": [["", "The pitch of a sound depends on its:", ["Amplitude", "Frequency", "Speed", "Loudness"], 1, "understand", 2]],
    "Noise pollution": [["", "Which is the best way to reduce noise pollution near a highway school?", ["Planting trees along the road", "Closing all windows forever", "Painting walls white", "Increasing vehicle speed"], 0, "evaluate", 2]],
  },
  Light: {
    "Laws of reflection": [["", "If the angle of incidence is 35°, the angle of reflection is:", ["55°", "35°", "70°", "90°"], 1, "apply", 1]],
    "Multiple reflection": [["", "A kaleidoscope works on the principle of:", ["Refraction", "Multiple reflection", "Dispersion", "Scattering"], 1, "remember", 1]],
    "Human eye": [["", "The part of the eye that controls the amount of light entering is the:", ["Cornea", "Retina", "Iris / pupil", "Lens"], 2, "remember", 2]],
  },
};

const DS: Record<string, Record<string, Q[]>> = {
  "Algorithm Analysis": {
    "Big-O notation": [
      ["", "The time complexity of binary search on a sorted array of n elements is:", ["O(n)", "O(log n)", "O(n log n)", "O(1)"], 1, "remember", 1, "CO1"],
      ["", "Two nested loops each running n times, with O(1) work inside, give:", ["O(n)", "O(2n)", "O(n²)", "O(log n)"], 2, "analyze", 2, "CO1"],
    ],
    "Time–space trade-offs": [
      ["", "Memoisation in recursive Fibonacci trades:", ["Time for space", "Extra space for less time", "Nothing", "Accuracy for speed"], 1, "understand", 2, "CO1"],
      ["", "Which sort is in-place with O(n log n) average time?", ["Merge sort", "Quick sort", "Counting sort", "Radix sort"], 1, "analyze", 3, "CO1"],
    ],
  },
  "Linked Lists": {
    "Singly linked lists": [
      ["", "Inserting at the head of a singly linked list takes:", ["O(1)", "O(n)", "O(log n)", "O(n²)"], 0, "remember", 1, "CO2"],
      ["", "To delete the last node of a singly linked list you must:", ["Access it directly", "Traverse to the second-last node", "Reverse the list", "Use a stack"], 1, "apply", 2, "CO2"],
    ],
    "Doubly and circular lists": [
      ["", "The extra pointer in a doubly linked list node points to:", ["The head", "The previous node", "The tail", "NULL always"], 1, "remember", 1, "CO2"],
      ["", "In a circular singly linked list, the last node's next pointer is:", ["NULL", "The first node", "Itself", "The middle node"], 1, "understand", 2, "CO2"],
    ],
  },
  "Stacks and Queues": {
    "Stack applications": [
      ["", "The postfix form of (A + B) * C is:", ["AB+C*", "ABC*+", "A+BC*", "*+ABC"], 0, "apply", 2, "CO3"],
      ["", "Which data structure is used to check balanced parentheses?", ["Queue", "Stack", "Heap", "Graph"], 1, "remember", 1, "CO3"],
    ],
    "Queue variants": [
      ["", "In a circular queue of size n implemented with an array, the queue is full when:", ["front == rear", "(rear + 1) % n == front", "rear == n − 1", "front == 0"], 1, "analyze", 3, "CO3"],
      ["", "A priority queue is most efficiently implemented with a:", ["Linked list", "Binary heap", "Stack", "Hash table"], 1, "understand", 2, "CO3"],
    ],
  },
  Trees: {
    "Binary tree traversals": [
      ["", "Inorder traversal of a BST yields keys in:", ["Random order", "Sorted ascending order", "Level order", "Reverse order"], 1, "understand", 1, "CO4"],
      ["", "Preorder: A B D E C, Inorder: D B E A C. The root's right child is:", ["B", "C", "D", "E"], 1, "analyze", 3, "CO4"],
    ],
    "BST operations": [
      ["", "Deleting a BST node with two children replaces it with its:", ["Parent", "Inorder successor", "Left child always", "Root"], 1, "apply", 2, "CO4"],
      ["", "The worst-case search time in an unbalanced BST with n nodes is:", ["O(1)", "O(log n)", "O(n)", "O(n log n)"], 2, "analyze", 2, "CO4"],
    ],
  },
  Graphs: {
    "BFS and DFS": [
      ["", "BFS uses which auxiliary data structure?", ["Stack", "Queue", "Priority queue", "Set only"], 1, "remember", 1, "CO4"],
      ["", "Shortest path (fewest edges) in an unweighted graph is found by:", ["DFS", "BFS", "Prim's algorithm", "Topological sort"], 1, "apply", 2, "CO4"],
    ],
    "Shortest paths": [
      ["", "Dijkstra's algorithm fails when the graph has:", ["Cycles", "Negative edge weights", "More than 100 nodes", "Undirected edges"], 1, "understand", 2, "CO4"],
      ["", "Time complexity of Dijkstra with a binary heap is:", ["O(V²)", "O((V + E) log V)", "O(E)", "O(V³)"], 1, "analyze", 3, "CO4"],
    ],
  },
};

const DLD: Record<string, Record<string, Q[]>> = {
  "Number Systems": {
    "Binary and hexadecimal": [["", "(1011)₂ in decimal is:", ["9", "11", "13", "10"], 1, "apply", 1, "CO1"]],
    "Complements": [["", "The 2's complement of 0101 is:", ["1010", "1011", "0110", "1101"], 1, "apply", 2, "CO1"]],
  },
  "Boolean Algebra": {
    "K-map simplification": [["", "A 4-variable K-map has how many cells?", ["8", "16", "4", "32"], 1, "remember", 1, "CO2"]],
    "Logic gates": [["", "Which gate is called a universal gate?", ["XOR", "NAND", "OR", "AND"], 1, "remember", 1, "CO2"]],
  },
};

const FIRST = "Aarav Aditi Akhil Ananya Arjun Bhavya Charan Deepika Dhruv Divya Ganesh Harika Harsha Ishaan Jahnavi Karthik Keerthi Lakshmi Manish Meghana Mohan Nandini Nikhil Pooja Pranav Priya Rahul Rishitha Rohan Sai Sahithi Sandeep Sanjana Shreya Siddharth Sneha Srinivas Swathi Tarun Tejaswini Uday Vaishnavi Varun Vennela Vikram Yamini".split(" ");
const LAST = "Reddy Rao Sharma Naidu Varma Kumar Goud Chowdary Patel Iyer Gupta Yadav Shetty Prasad Raju".split(" ");
const FEMALE = new Set("Aditi Ananya Bhavya Deepika Divya Harika Jahnavi Keerthi Lakshmi Meghana Nandini Pooja Priya Rishitha Sahithi Sanjana Shreya Sneha Swathi Tejaswini Vaishnavi Vennela Yamini".split(" "));

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export async function seedDemo(tx: Tx) {
  const hash = bcrypt.hashSync("demo1234", 8);
  const rand = rng(20261217);
  const today = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const daysAgo = (n: number) => new Date(today.getTime() - n * 86400000);

  const rows: Record<string, Row[]> = {};
  const add = (t: string, r: Row) => ((rows[t] ??= []).push(r), r);
  let phone = 9000010000;
  const user = (iid: string, bid: string | null, role: string, name: string, email: string, lang = "en") =>
    add("users", { id: randomUUID(), institution_id: iid, branch_id: bid, role, name, email, phone: `+91${phone++}`, password_hash: hash, preferred_language: lang });

  /** builds subject → chapters → subtopics → questions; returns lookup */
  function subjectTree(iid: string, name: string, code: string, grade: string, tree: Record<string, Record<string, Q[]>>, cos?: Record<string, string>) {
    const subject = add("subjects", { id: randomUUID(), institution_id: iid, name, code, grade });
    const coIds: Record<string, string> = {};
    if (cos) for (const [c, d] of Object.entries(cos)) coIds[c] = add("course_outcomes", { id: randomUUID(), institution_id: iid, subject_id: subject.id, code: c, description: d }).id as string;
    const subs: { id: string; name: string; questions: Row[] }[] = [];
    let cp = 0;
    for (const [chapter, subtopics] of Object.entries(tree)) {
      const ch = add("topics", { id: randomUUID(), institution_id: iid, subject_id: subject.id, parent_id: null, name: chapter, position: cp++ });
      let sp = 0;
      for (const [st, qs] of Object.entries(subtopics)) {
        const t = add("topics", { id: randomUUID(), institution_id: iid, subject_id: subject.id, parent_id: ch.id, name: st, position: sp++ });
        const questions = qs.map(([, stem, opts, ans, bloom, diff, co]) =>
          add("questions", {
            id: randomUUID(), institution_id: iid, subject_id: subject.id, topic_id: t.id, material_id: null,
            co_id: co ? coIds[co] : null, type: "mcq", stem, options: opts, answer: opts[ans],
            explanation: null, bloom, difficulty: diff, language: "en", status: "approved", source: "seed", created_by: null,
          }),
        );
        subs.push({ id: t.id as string, name: st, questions });
      }
    }
    return { id: subject.id as string, subs, coIds };
  }

  /** synthetic assessment + responses with controllable weak spots */
  function results(iid: string, sectionId: string, subject: ReturnType<typeof subjectTree>, teacherId: string, students: { id: string; ability: number }[], title: string, weakness: (sub: string) => number, ago: number) {
    const a = add("assessments", { id: randomUUID(), institution_id: iid, subject_id: subject.id, section_id: sectionId, title, created_by: teacherId, duration_min: 40, status: "closed", due_at: daysAgo(ago).toISOString(), created_at: daysAgo(ago + 3).toISOString() });
    const qs = subject.subs.flatMap((s) => s.questions.map((q) => ({ q, sub: s })));
    qs.forEach(({ q }, i) => add("assessment_questions", { institution_id: iid, assessment_id: a.id, question_id: q.id, position: i + 1, marks: 1 }));
    for (const st of students) {
      const att = add("attempts", { id: randomUUID(), institution_id: iid, assessment_id: a.id, student_id: st.id, subject_id: subject.id, mode: "assessment", started_at: daysAgo(ago).toISOString(), submitted_at: daysAgo(ago).toISOString(), score: 0, max_score: qs.length });
      let score = 0;
      for (const { q, sub } of qs) {
        const p = Math.max(0.05, Math.min(0.97, st.ability - (Number(q.difficulty) - 1) * 0.12 - weakness(sub.name)));
        const ok = rand() < p;
        const opts = q.options as string[];
        score += ok ? 1 : 0;
        add("responses", { id: randomUUID(), institution_id: iid, attempt_id: att.id, student_id: st.id, question_id: q.id, topic_id: sub.id, response: ok ? q.answer : opts.find((o) => o !== q.answer), is_correct: ok, score: ok ? 1 : 0, max_score: 1, feedback: null, answered_at: daysAgo(ago).toISOString() });
      }
      att.score = score;
    }
  }

  function studentsFor(iid: string, branchId: string, sectionId: string, n: number, idx: { v: number }, emailPrefix: string, domain: string, langs: string[]) {
    const out: { id: string; ability: number; guardian: string }[] = [];
    for (let k = 0; k < n; k++) {
      const fn = FIRST[(idx.v * 7 + k * 3) % FIRST.length];
      const ln = LAST[(idx.v + k) % LAST.length];
      const first = idx.v === 0 && k === 0;
      const lang = first ? "te" : langs[Math.floor(rand() * langs.length)];
      const parent = user(iid, branchId, "parent", `${["Venkat", "Ramesh", "Padma", "Suresh", "Sunitha", "Anil", "Kavitha", "Ravi"][k % 8]} ${ln}`, first ? `parent@${domain}` : `parent.${emailPrefix}${k + 1}@${domain}`, lang);
      const s = user(iid, branchId, "student", `${fn} ${ln}`, first ? `student@${domain}` : `${emailPrefix}${k + 1}@${domain}`);
      add("student_profiles", { user_id: s.id, institution_id: iid, section_id: sectionId, roll_no: String(k + 1).padStart(2, "0"), gender: FEMALE.has(fn) ? "F" : "M", guardian_id: parent.id });
      out.push({ id: s.id as string, ability: first ? 0.72 : Math.max(0.3, Math.min(0.95, 0.8 + (rand() + rand() + rand() - 1.5) * 0.3)), guardian: parent.id as string });
    }
    idx.v++;
    return out;
  }

  function erp(iid: string, sectionId: string, students: { id: string }[], teacherId: string, absenceBias: number, feeRisk: number, amounts: number[]) {
    for (const [si, s] of students.entries()) {
      const chronic = si === students.length - 1 && absenceBias > 0.05;
      for (let d = 1; d <= 30; d++) {
        const day = daysAgo(d);
        if (day.getDay() === 0) continue;
        const pAbs = chronic ? 0.3 : 0.04 + absenceBias;
        const r = rand();
        add("attendance", { institution_id: iid, section_id: sectionId, student_id: s.id, date: iso(day), status: r < pAbs ? "absent" : r < pAbs + 0.03 ? "late" : "present", marked_by: teacherId });
      }
      const year = today.getFullYear();
      add("fee_invoices", { id: randomUUID(), institution_id: iid, student_id: s.id, title: "Term 1 tuition", amount: amounts[0], due_date: `${year}-06-30`, status: "paid", paid_at: `${year}-06-20T10:00:00Z` });
      const overdue = rand() < feeRisk;
      add("fee_invoices", { id: randomUUID(), institution_id: iid, student_id: s.id, title: "Term 2 tuition", amount: amounts[1], due_date: `${year}-11-30`, status: overdue ? "due" : "paid", paid_at: overdue ? null : `${year}-11-25T10:00:00Z` });
      add("fee_invoices", { id: randomUUID(), institution_id: iid, student_id: s.id, title: "Term 3 tuition", amount: amounts[2], due_date: `${year + 1}-02-15`, status: "due", paid_at: null });
    }
  }

  // ═════════════ Tenant 1: school group ═════════════
  {
    const iid = randomUUID();
    add("institutions", { id: iid, name: "Sri Saraswathi Vidyalayam Group", code: "ssv", kind: "school", board: "CBSE", default_language: "en", tutor_enabled: true });
    user(iid, null, "management", "K. Venkateswara Rao (Chairman)", "md@ssv.demo");
    const math = subjectTree(iid, "Mathematics", "MATH8", "Class 8", MATH);
    const sci = subjectTree(iid, "Science", "SCI8", "Class 8", SCIENCE);
    const branches = [
      ["Kukatpally", "Hyderabad", 0.0, 0.08], ["Miyapur", "Hyderabad", 0.02, 0.1], ["Warangal", "Warangal", 0.06, 0.22],
      ["Karimnagar", "Karimnagar", 0.03, 0.15], ["Vijayawada", "Vijayawada", 0.01, 0.12], ["Guntur", "Guntur", 0.08, 0.28],
    ] as const;
    const idx = { v: 0 };
    branches.forEach(([bname, city, absence, feeRisk], bi) => {
      const bid = add("branches", { id: randomUUID(), institution_id: iid, name: bname, city, kind: "campus" }).id as string;
      const slug = bname.toLowerCase();
      user(iid, bid, "principal", `Principal, ${bname}`, bi === 0 ? "principal@ssv.demo" : `principal.${slug}@ssv.demo`);
      const mt = user(iid, bid, "teacher", bi === 0 ? "Lakshmi Prasanna (Maths)" : `${LAST[bi]} Sir (Maths)`, bi === 0 ? "teacher@ssv.demo" : `maths.${slug}@ssv.demo`);
      const stc = user(iid, bid, "teacher", `${LAST[bi + 5]} Madam (Science)`, bi === 0 ? "science@ssv.demo" : `science.${slug}@ssv.demo`);
      if (bi === 0) {
        // admissions pipeline and a staff leave request waiting for the principal
        const enquiries: [string, string, string, string, string, number | null, number][] = [
          ["Aditya Reddy", "6", "Srinivas Reddy", "walk_in", "new", 0, 1],
          ["Harini Sharma", "8", "Pooja Sharma", "website", "contacted", -1, 4],
          ["Mohammed Faiz", "9", "Imran Khan", "referral", "visit", 2, 9],
          ["Sri Vidya", "7", "Ramesh Babu", "phone", "applied", 1, 15],
          ["Karthik Varma", "8", "Sunitha Varma", "social", "lost", null, 30],
        ];
        enquiries.forEach(([name, grade, parent, source, status, follow, age], k) => {
          const e = add("enquiries", {
            id: randomUUID(), institution_id: iid, branch_id: bid, student_name: name, grade, parent_name: parent, phone: `+9198480${String(22100 + k)}`, email: null,
            source, status, next_follow_up: follow == null ? null : iso(new Date(today.getTime() + follow * 86400000)),
            lost_reason: status === "lost" ? "Joined a school closer to home" : null, created_at: daysAgo(age).toISOString(),
          });
          add("enquiry_activity", { id: randomUUID(), institution_id: iid, enquiry_id: e.id, body: "Enquiry recorded.", created_at: daysAgo(age).toISOString() });
          if (status !== "new") add("enquiry_activity", { id: randomUUID(), institution_id: iid, enquiry_id: e.id, body: status === "lost" ? "Parent said they chose another school." : "Spoke to the parent and shared the fee structure.", created_at: daysAgo(Math.max(age - 1, 0)).toISOString() });
        });
        add("staff_leave", { id: randomUUID(), institution_id: iid, staff_id: stc.id, kind: "casual", from_date: iso(new Date(today.getTime() + 3 * 86400000)), to_date: iso(new Date(today.getTime() + 3 * 86400000)), reason: "Family function in our village" });
      }
      for (const sname of ["A", "B"]) {
        const sec = add("sections", { id: randomUUID(), institution_id: iid, branch_id: bid, grade: "Class 8", name: sname, academic_year: "2026-27" });
        add("teacher_assignments", { institution_id: iid, teacher_id: mt.id, section_id: sec.id, subject_id: math.id });
        add("teacher_assignments", { institution_id: iid, teacher_id: stc.id, section_id: sec.id, subject_id: sci.id });
        const studs = studentsFor(iid, bid, sec.id as string, 14, idx, `s.${slug}.8${sname.toLowerCase()}.`, "ssv.demo", ["te", "te", "en", "hi"]);
        // engineered weak spots for the demo story
        const mathWeak = (sub: string) =>
          (sub === "Square root by division method" ? 0.3 : 0) +
          (sub === "Factorisation using identities" ? 0.22 : 0) +
          (sub === "Word problems" && (bname === "Warangal" || bname === "Guntur") ? 0.3 : 0) +
          (sub === "Rational numbers between two numbers" && bname === "Kukatpally" && sname === "B" ? 0.35 : 0) +
          (sub === "Volume of solids" && bname === "Karimnagar" ? 0.25 : 0) +
          (bname === "Guntur" ? 0.06 : 0);
        const sciWeak = (sub: string) =>
          (sub === "Atmospheric pressure" ? 0.28 : 0) + (sub === "Amplitude and frequency" ? 0.18 : 0) +
          (sub === "Human eye" && bname === "Miyapur" ? 0.25 : 0) + (bname === "Guntur" ? 0.05 : 0);
        results(iid, sec.id as string, math, mt.id as string, studs, "Unit Test 1: Mathematics", mathWeak, 12);
        results(iid, sec.id as string, sci, stc.id as string, studs, "Unit Test 1: Science", sciWeak, 9);
        erp(iid, sec.id as string, studs, mt.id as string, absence, feeRisk, [28000, 28000, 24000]);
        // syllabus completion varies by branch
        const covered = { Kukatpally: 13, Miyapur: 12, Warangal: 9, Karimnagar: 11, Vijayawada: 12, Guntur: 8 }[bname]!;
        math.subs.slice(0, covered).forEach((t, k) => add("syllabus_progress", { institution_id: iid, section_id: sec.id, topic_id: t.id, covered_on: iso(daysAgo(90 - k * 6)) }));
        sci.subs.slice(0, Math.round(covered * 0.8)).forEach((t, k) => add("syllabus_progress", { institution_id: iid, section_id: sec.id, topic_id: t.id, covered_on: iso(daysAgo(90 - k * 6)) }));
      }
    });
  }

  // ═════════════ Tenant 2: engineering college ═════════════
  {
    const iid = randomUUID();
    add("institutions", { id: iid, name: "Mind Masters Institute of Technology", code: "mmit", kind: "college", board: "Autonomous (OBE)", default_language: "en", tutor_enabled: true });
    user(iid, null, "management", "Dr. S. Ramakrishna (Dean, Academics)", "dean@mmit.demo");
    const pos: [string, string][] = [
      ["PO1", "Engineering knowledge"], ["PO2", "Problem analysis"], ["PO3", "Design/development of solutions"],
      ["PO4", "Conduct investigations of complex problems"], ["PO5", "Modern tool usage"], ["PO12", "Life-long learning"],
    ];
    const poIds = Object.fromEntries(pos.map(([c, d]) => [c, add("program_outcomes", { id: randomUUID(), institution_id: iid, code: c, description: d }).id as string]));
    const ds = subjectTree(iid, "Data Structures", "CS301", "B.Tech CSE · Sem 3", DS, {
      CO1: "Analyse the time and space complexity of algorithms",
      CO2: "Apply linked lists to solve problems",
      CO3: "Apply stacks and queues to expression evaluation and scheduling",
      CO4: "Implement trees and graphs and their traversal algorithms",
    });
    const map: [string, string, number][] = [
      ["CO1", "PO1", 3], ["CO1", "PO2", 3], ["CO1", "PO4", 2], ["CO2", "PO1", 2], ["CO2", "PO3", 3], ["CO2", "PO5", 1],
      ["CO3", "PO2", 2], ["CO3", "PO3", 3], ["CO4", "PO2", 3], ["CO4", "PO3", 3], ["CO4", "PO4", 2], ["CO4", "PO12", 1],
    ];
    for (const [c, p, l] of map) add("co_po_map", { institution_id: iid, co_id: ds.coIds[c], po_id: poIds[p], level: l });
    const dld = subjectTree(iid, "Digital Logic Design", "EC302", "B.Tech ECE · Sem 3", DLD, {
      CO1: "Convert between number systems and complements",
      CO2: "Simplify Boolean functions and realise them with gates",
    });
    for (const [c, p, l] of [["CO1", "PO1", 3], ["CO2", "PO3", 2], ["CO2", "PO5", 2]] as const) add("co_po_map", { institution_id: iid, co_id: dld.coIds[c], po_id: poIds[p], level: l });
    const idx = { v: 3 };
    const cse = add("branches", { id: randomUUID(), institution_id: iid, name: "Computer Science & Engg.", city: "Hyderabad", kind: "department" }).id as string;
    const ece = add("branches", { id: randomUUID(), institution_id: iid, name: "Electronics & Comm. Engg.", city: "Hyderabad", kind: "department" }).id as string;
    user(iid, cse, "hod", "Dr. P. Anitha (HOD, CSE)", "hod@mmit.demo");
    user(iid, ece, "hod", "Dr. M. Suresh (HOD, ECE)", "hod.ece@mmit.demo");
    const fac = user(iid, cse, "teacher", "Prof. R. Kiran (Data Structures)", "faculty@mmit.demo");
    const fac2 = user(iid, ece, "teacher", "Prof. G. Swapna (DLD)", "faculty.ece@mmit.demo");
    for (const [k, sname] of ["A", "B"].entries()) {
      const sec = add("sections", { id: randomUUID(), institution_id: iid, branch_id: cse, grade: "B.Tech CSE · Sem 3", name: sname, academic_year: "2026-27" });
      add("teacher_assignments", { institution_id: iid, teacher_id: fac.id, section_id: sec.id, subject_id: ds.id });
      const studs = studentsFor(iid, cse, sec.id as string, 20, k === 0 ? { v: 0 } : idx, `cse${sname.toLowerCase()}.`, "mmit.demo", ["en", "en", "te"]);
      const weak = (sub: string) => (sub === "Shortest paths" ? 0.25 : 0) + (sub === "Queue variants" ? 0.2 : 0) + (sub === "Time–space trade-offs" && sname === "B" ? 0.2 : 0);
      results(iid, sec.id as string, ds, fac.id as string, studs, "Mid-1: Data Structures", weak, 14);
      erp(iid, sec.id as string, studs, fac.id as string, 0.04, 0.12, [65000, 65000, 0]);
      ds.subs.slice(0, 8).forEach((t, j) => add("syllabus_progress", { institution_id: iid, section_id: sec.id, topic_id: t.id, covered_on: iso(daysAgo(80 - j * 8)) }));
    }
    const secE = add("sections", { id: randomUUID(), institution_id: iid, branch_id: ece, grade: "B.Tech ECE · Sem 3", name: "A", academic_year: "2026-27" });
    add("teacher_assignments", { institution_id: iid, teacher_id: fac2.id, section_id: secE.id, subject_id: dld.id });
    const studsE = studentsFor(iid, ece, secE.id as string, 18, idx, "ecea.", "mmit.demo", ["en", "te"]);
    results(iid, secE.id as string, dld, fac2.id as string, studsE, "Mid-1: Digital Logic Design", (s) => (s === "K-map simplification" ? 0.25 : 0), 10);
    erp(iid, secE.id as string, studsE, fac2.id as string, 0.05, 0.1, [65000, 65000, 0]);
    dld.subs.slice(0, 3).forEach((t) => add("syllabus_progress", { institution_id: iid, section_id: secE.id, topic_id: t.id, covered_on: iso(daysAgo(40)) }));
  }

  // fee_invoices with amount 0 are noise: drop them
  rows.fee_invoices = rows.fee_invoices.filter((f) => Number(f.amount) > 0);

  const order = [
    "institutions", "branches", "users", "sections", "student_profiles", "subjects", "topics", "teacher_assignments",
    "course_outcomes", "program_outcomes", "co_po_map", "questions", "assessments", "assessment_questions",
    "attempts", "responses", "syllabus_progress", "attendance", "fee_invoices", "enquiries", "enquiry_activity", "staff_leave",
  ];
  for (const t of order) await bulkInsert(tx, t, rows[t] ?? []);
}
