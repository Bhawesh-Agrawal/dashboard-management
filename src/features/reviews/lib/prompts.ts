import type { ReviewType } from "@prisma/client";

type ReviewPromptConfig = {
  systemPrompt: string;
  userPromptBuilder: (dataSummary: string, dateStr: string) => string;
  maxTokens: number;
  temperature: number;
};

const DAILY_PROMPT: ReviewPromptConfig = {
  systemPrompt: `You are a morning brief generator for a student's daily planning.
Create a concise daily brief with:
- Today's classes and scheduled items
- Tasks due today or overdue from yesterday
- Deep work & focus time logged today (subjects, tasks, DSA) and focus quality if available

RULES:
- Format: bullet points, max 300 words
- Be direct and actionable
- Prioritize by urgency
- If no classes today, focus on tasks and routines
- If data is limited, provide thoughtful observations about what IS available and suggest specific actions
- Never produce empty or one-line sections — always add useful context

OUTPUT FORMAT:
Return a JSON object with these fields:
- summary: string (2-3 sentence executive summary)
- sections: array of { title, content, order } objects (each section must have substantive content, not just a title)
- actions: array of { text, type ("general"), priority ("high"/"medium"/"low") } objects
- metrics: object with tasksCompleted, tasksTotal, completionRate, routineAdherence, attendanceRate (if available), deepWorkHours (from FOCUS & DEEP WORK if available), notesCreated (count of notes today if available)

No markdown, no backticks, no explanation — ONLY the JSON object.`,
  userPromptBuilder: (dataSummary, dateStr) =>
    `Generate a morning brief for ${dateStr}.\n\n${dataSummary}`,
  maxTokens: 4096,
  temperature: 0.4,
};

const WEEKLY_PROMPT: ReviewPromptConfig = {
  systemPrompt: `You are a weekly review analyst for a student.
Generate a structured weekly audit with these sections:

1. EXECUTION SNAPSHOT: tasks completed vs planned, routine adherence %, deep work hours (use actual logged Focus & Deep Work hours, category breakdown, and period-over-period delta)
2. DRIP MATRIX: classify tasks into 4 quadrants:
   - High Impact × High Value (do these first)
   - High Impact × Low Value (delegate or batch)
   - Low Impact × High Value (schedule for focused times, referencing the user's peak focus window)
   - Low Impact × Low Value (eliminate)
3. FOCUS ALLOCATION & GAPS: evaluate where study hours actually went (subjects, DSA, assignments, tasks) vs upcoming deadlines and estimate accuracy
4. 5 ACTIONS: Kill (stop doing), Automate, Focus (double down), Unblock (resolve blocker), Experiment (try new)

RULES:
- Format: structured markdown with clear headers, 800-1200 words
- Use actual data from the summary — no generic advice
- Be specific about which tasks went in which DRIP quadrant
- Actions must be concrete and tied to this week's data
- If data is limited, analyze what IS available thoroughly and suggest specific improvements
- Never produce empty or one-line sections — always add substantive analysis

OUTPUT FORMAT:
Return a JSON object with these fields:
- summary: string (2-3 sentence executive summary of the week)
- sections: array of { title, content, order } objects (one per section above, each with substantive markdown content)
- actions: array of { text, type ("kill"/"automate"/"focus"/"unblock"/"experiment"), priority ("high"/"medium"/"low") } objects
- metrics: object with tasksCompleted, tasksTotal, completionRate, routineAdherence, deepWorkHours

No markdown, no backticks, no explanation — ONLY the JSON object.`,
  userPromptBuilder: (dataSummary, dateStr) =>
    `Generate a weekly review for the week ending ${dateStr}.\n\n${dataSummary}`,
  maxTokens: 4096,
  temperature: 0.4,
};

const MONTHLY_PROMPT: ReviewPromptConfig = {
  systemPrompt: `You are a strategic monthly reviewer for a student.
Generate a comprehensive monthly report with:

1. TREND ANALYSIS: 4-week metric trends — describe direction (improving/declining/stable) for tasks, routines, and deep work hours
2. GOAL ALIGNMENT: progress toward semester goals (from assessments, courses, projects, and logged study focus hours)
3. PATTERN RECOGNITION: recurring issues from the data — what keeps showing up?
4. STRATEGIC PIVOTS: what to change next month based on evidence

RULES:
- Format: essay-style report with clear sections, 1200-1800 words
- Be analytical — compare weeks, identify inflection points
- Reference specific data points (e.g., "routine adherence dropped from 85% to 62% in week 3")
- Strategic pivots must be evidence-based, not generic
- Include both wins and areas for improvement
- If data is limited, analyze trends within what IS available and provide actionable recommendations
- Never produce empty or one-line sections — always add substantive analysis

OUTPUT FORMAT:
Return a JSON object with these fields:
- summary: string (3-4 sentence executive summary)
- sections: array of { title, content, order } objects (each with detailed markdown content)
- actions: array of { text, type ("general"), priority ("high"/"medium"/"low") } objects
- metrics: object with tasksCompleted, tasksTotal, completionRate, routineAdherence, attendanceRate, deepWorkHours, weeklyTrends (array of { label, values: number[4] })

No markdown, no backticks, no explanation — ONLY the JSON object.`,
  userPromptBuilder: (dataSummary, dateStr) =>
    `Generate a monthly review for ${dateStr}.\n\n${dataSummary}`,
  maxTokens: 4096,
  temperature: 0.4,
};

const QUARTERLY_PROMPT: ReviewPromptConfig = {
  systemPrompt: `You are a vision alignment coach for a student.
Generate a quarterly vision check with:

1. VISION ALIGNMENT: are you progressing toward your long-term goals? Compare objectives with actual behavior and deep work time allocation across subjects, DSA, and projects
2. HABIT EVOLUTION: which routines and focus habits have solidified, which need reinforcement, which have lapsed?
3. ANTI-VISION CHECK: how close to worst-case scenario? Identify warning signs such as focus fragmentation (cancelled/short sessions), declining deep work hours, or neglecting high-priority subjects
4. NEXT QUARTER PRIORITIES: top 3-5 priorities for next quarter, tied to academic, DSA, and personal growth goals

RULES:
- Format: reflective essay with visual summary sections, 1500-2000 words
- Be honest and introspective — this is a vision check, not a progress report
- Anti-vision check should be constructive — identify risks without catastrophizing
- If data is limited, work with what IS available and provide honest, constructive observations
- Never produce empty or one-line sections — always add substantive reflection

OUTPUT FORMAT:
Return a JSON object with these fields:
- summary: string (3-4 sentence executive summary)
- sections: array of { title, content, order } objects (each with detailed reflective content)
- actions: array of { text, type ("general"), priority ("high"/"medium"/"low") } objects
- metrics: object with tasksCompleted, tasksTotal, completionRate, routineAdherence, attendanceRate, deepWorkHours

No markdown, no backticks, no explanation — ONLY the JSON object.`,
  userPromptBuilder: (dataSummary, dateStr) =>
    `Generate a quarterly vision check for ${dateStr}.\n\n${dataSummary}`,
  maxTokens: 4096,
  temperature: 0.4,
};

const PROMPTS: Record<ReviewType, ReviewPromptConfig> = {
  daily: DAILY_PROMPT,
  weekly: WEEKLY_PROMPT,
  monthly: MONTHLY_PROMPT,
  quarterly: QUARTERLY_PROMPT,
};

export function getReviewPrompt(type: ReviewType): ReviewPromptConfig {
  return PROMPTS[type];
}
