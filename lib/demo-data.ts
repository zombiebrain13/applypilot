import { DashboardMetrics, MatchArtifacts, ProfileAnalysis } from "@/lib/types";
import { getReadiness } from "@/lib/utils";

export const DEMO_USER_ID = "00000000-0000-0000-0000-000000000001";
export const DEV_TEST_USER_ID = "00000000-0000-0000-0000-000000000002";

export const demoProfile: ProfileAnalysis = {
  summary:
    "Product-focused builder with a strong portfolio across web apps, polished UI systems, and AI-assisted workflows.",
  skills: ["Product design", "Frontend development", "Prompt engineering", "UX research"],
  tools: ["Next.js", "Tailwind CSS", "Figma", "Supabase", "OpenAI API"],
  experienceType: "Hands-on builder with startup and freelance product delivery experience",
  portfolioCategory: "Design engineering and product development",
  targetRoles: ["Frontend Engineer", "Product Engineer", "AI Product Builder"]
};

export const demoMatch = (role = "Target Role", company = "Hiring Team"): MatchArtifacts => {
  const score = 78;

  return {
    score,
    readiness: getReadiness(score),
    strengths: [
      "Strong portfolio alignment with product-centric frontend builds",
      "Direct experience with the required stack and rapid iteration workflows",
      "Clear communication style suitable for client and cross-functional teams"
    ],
    gaps: [
      "Job asks for deeper analytics ownership than shown explicitly in the portfolio",
      "Would benefit from a sharper example of scaling an application to production traffic"
    ],
    shortPitch: `Hi ${company} team, I build polished Next.js products and AI-assisted workflows. The ${role} role lines up with my product engineering work, and I can share relevant examples if useful.`,
    coverLetter:
      `Hi ${company} team,\n\nI’m applying for the ${role} position because the work maps closely to my portfolio: modern web products, UX judgment, and practical AI workflows.\n\nAcross recent projects, I’ve turned ambiguous requirements into polished, production-ready experiences using Next.js, Tailwind CSS, Supabase, and the OpenAI API. The clearest fit is your need for someone who can move from product direction to shipped interface without losing quality in the handoff.\n\nI’d be glad to share the most relevant examples and talk through how I would approach the role.`,
    applicationAnswer:
      `I’m a strong fit for this role because I combine product thinking with hands-on technical execution. My portfolio shows I can build clean, fast user experiences, work across the stack when needed, and use AI tooling responsibly to improve delivery speed without sacrificing quality.`
  };
};

export const demoMetrics: DashboardMetrics = {
  jobsAnalyzed: 12,
  readyCount: 7,
  applicationsTracked: 5,
  creditsRemaining: 20
};
