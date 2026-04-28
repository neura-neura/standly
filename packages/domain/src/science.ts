import type { ScientificProfile } from "@standly/contracts";

const reviewedAt = "2026-03-25T00:00:00.000Z";

export const scientificProfiles: ScientificProfile[] = [
  {
    id: "scientific-microbreak-30-3",
    kind: "scientific",
    name: "Microbreak 30/3",
    summary: "Profile focused on frequent active microbreaks to reduce discomfort and interrupt prolonged sedentary time.",
    evidenceStrength: "moderate",
    sourceKind: "source_derived",
    readOnly: true,
    tags: ["microbreak", "comfort", "office"],
    references: [
      {
        id: "radwan-2022",
        title: "The impact of active workstation use on office workers' activity and wellbeing",
        authors: ["Ahmed Radwan"],
        year: 2022,
        journal: "Cogent Public Health",
        doi: "10.1080/23311916.2022.2026206",
        url: "https://www.tandfonline.com/doi/abs/10.1080/23311916.2022.2026206",
        summary: "Summarizes evidence on active workstations and active breaks, supporting frequent interruptions to reduce sitting time.",
        sourceKind: "source_derived",
        strength: "moderate",
        contraindications: ["Ajustar si hay limitaciones de movilidad o dolor agudo."],
        reviewedAt
      },
      {
        id: "waongenngarm-2018",
        title: "The effects of breaks on low back pain, discomfort, and work productivity in office workers",
        authors: ["Pooriput Waongenngarm", "Kantheera Areerak", "Prawit Janwantanakul"],
        year: 2018,
        journal: "Applied Ergonomics",
        doi: "10.1016/j.apergo.2017.12.003",
        pmid: "29409639",
        url: "https://pubmed.ncbi.nlm.nih.gov/29409639/",
        summary: "Finds moderate evidence in favor of active breaks with postural change for pain and discomfort without harming productivity.",
        sourceKind: "source_derived",
        strength: "moderate",
        contraindications: ["No reemplaza consejo medico en dolor lumbar severo."],
        reviewedAt
      }
    ],
    stages: [
      {
        id: "default",
        name: "Continuous cadence",
        description: "Thirty minutes sitting and three minutes of light movement or active break.",
        phases: [
          { id: "sit", label: "You can sit", kind: "sitting", durationMinutes: 30, points: 0 },
          { id: "move", label: "Walk or move", kind: "moving", durationMinutes: 3, points: 8 }
        ]
      }
    ]
  },
  {
    id: "scientific-metabolic-30-5",
    kind: "scientific",
    name: "Metabolic 30/5 Walk",
    summary: "Exact interruption of sitting every 30 minutes with 5 minutes of light walking.",
    evidenceStrength: "moderate",
    sourceKind: "source_exact",
    readOnly: true,
    tags: ["metabolic", "walking", "glucose"],
    references: [
      {
        id: "henson-2020",
        title: "Metabolic Effects of Breaking Prolonged Sitting With Standing or Light Walking",
        authors: ["J. Henson", "et al."],
        year: 2020,
        journal: "The Journals of Gerontology",
        pmid: "31700479",
        url: "https://pmc.ncbi.nlm.nih.gov/articles/PMC6909896/",
        summary: "Five minutes of light walking every 30 minutes improved glucose, insulin, and blood pressure; standing alone did not show the same effect.",
        sourceKind: "source_exact",
        strength: "moderate",
        contraindications: ["Ajustar si la persona no puede caminar repetidamente."],
        reviewedAt
      },
      {
        id: "yin-2024",
        title: "Optimal Frequency of Interrupting Prolonged Sitting for Cardiometabolic Health",
        authors: ["Mingyue Yin", "Kai Xu", "Keith M Diaz", "et al."],
        year: 2024,
        journal: "Scandinavian Journal of Medicine & Science in Sports",
        pmid: "39630056",
        doi: "10.1111/sms.14769",
        url: "https://pubmed.ncbi.nlm.nih.gov/39630056/",
        summary: "The meta-analysis suggests interrupting at least every 30 minutes to improve glucose control, with low but consistent GRADE evidence.",
        sourceKind: "source_exact",
        strength: "moderate",
        contraindications: [],
        reviewedAt
      }
    ],
    stages: [
      {
        id: "default",
        name: "Metabolic interruption",
        description: "Thirty minutes sitting and five minutes walking.",
        phases: [
          { id: "sit", label: "You can sit", kind: "sitting", durationMinutes: 30, points: 0 },
          { id: "move", label: "Walk five minutes", kind: "moving", durationMinutes: 5, points: 12 }
        ]
      }
    ]
  },
  {
    id: "scientific-balance-20-8-2",
    kind: "scientific",
    name: "Balance 20-8-2",
    summary: "Balanced pattern of sitting, standing, and moving, useful for users with a sit-stand desk.",
    evidenceStrength: "orientative",
    sourceKind: "source_exact",
    readOnly: true,
    tags: ["balanced", "desk", "ergonomics"],
    references: [
      {
        id: "ergin-2019",
        title: "The Effect of Using the 20-8-2 Pattern at an Active Workstation on Cognitive and Task Performance",
        authors: ["Gulberg Ergin"],
        year: 2019,
        journal: "Texas A&M University Thesis",
        url: "https://oaktrust.library.tamu.edu/items/5af07d26-9ea9-4be5-9b3b-c5d70cfbd783",
        summary: "The 20-8-2 pattern did not impair cognitive or task performance and increased energy expenditure; evidence is orientative because it comes from a thesis rather than a multicenter RCT.",
        sourceKind: "source_exact",
        strength: "orientative",
        contraindications: [],
        reviewedAt
      },
      {
        id: "bantoft-2016",
        title: "Effect of Standing or Walking at a Workstation on Cognitive Function",
        authors: ["Christina Bantoft", "et al."],
        year: 2016,
        journal: "Human Factors",
        pmid: "26408647",
        doi: "10.1177/0018720815605446",
        url: "https://pubmed.ncbi.nlm.nih.gov/26408647/",
        summary: "Sitting, standing, or low-intensity walking did not degrade cognitive performance in short-term use.",
        sourceKind: "source_exact",
        strength: "orientative",
        contraindications: [],
        reviewedAt
      }
    ],
    stages: [
      {
        id: "default",
        name: "Single pattern",
        description: "Twenty minutes sitting, eight standing, two moving.",
        phases: [
          { id: "sit", label: "You can sit", kind: "sitting", durationMinutes: 20, points: 0 },
          { id: "stand", label: "Time to stand", kind: "standing", durationMinutes: 8, points: 2 },
          { id: "move", label: "Walk or move", kind: "moving", durationMinutes: 2, points: 6 }
        ]
      }
    ]
  },
  {
    id: "scientific-progressive-standing",
    kind: "scientific",
    name: "Progressive Standing",
    summary: "Stage-based profile derived from the goal of accumulating 2 to 4 daily hours of standing and light activity during desk work.",
    evidenceStrength: "orientative",
    sourceKind: "source_derived",
    readOnly: true,
    tags: ["standing", "progressive", "desk"],
    references: [
      {
        id: "buckley-2015",
        title: "The sedentary office: an expert statement on the growing case for change towards better health and productivity",
        authors: ["John P Buckley", "Alan Hedge", "Thomas Yates", "et al."],
        year: 2015,
        journal: "British Journal of Sports Medicine",
        pmid: "26034192",
        doi: "10.1136/bjsports-2015-094618",
        url: "https://pubmed.ncbi.nlm.nih.gov/26034192/",
        summary: "Recommends progressing toward 2 h/day of standing or light activity and eventually 4 h/day in desk-based work; this is an expert statement.",
        sourceKind: "source_derived",
        strength: "orientative",
        contraindications: ["Progress gradually if there is foot or back discomfort."],
        reviewedAt
      }
    ],
    stages: [
      {
        id: "stage-1",
        name: "Stage 1",
        description: "Initial lower-load target.",
        phases: [
          { id: "sit", label: "You can sit", kind: "sitting", durationMinutes: 45, points: 0 },
          { id: "stand", label: "Stand up", kind: "standing", durationMinutes: 10, points: 3 },
          { id: "move", label: "Move", kind: "moving", durationMinutes: 5, points: 10 }
        ]
      },
      {
        id: "stage-2",
        name: "Stage 2",
        description: "Greater standing and light activity accumulation.",
        phases: [
          { id: "sit", label: "You can sit", kind: "sitting", durationMinutes: 30, points: 0 },
          { id: "stand", label: "Stand up", kind: "standing", durationMinutes: 20, points: 4 },
          { id: "move", label: "Move", kind: "moving", durationMinutes: 10, points: 12 }
        ]
      }
    ]
  }
];

export const scientificProfileMap = new Map(scientificProfiles.map((profile) => [profile.id, profile]));
