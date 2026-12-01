// Plain-Markdown version of the site for LLM tools, generated from profile.ts.
import type { APIRoute } from "astro";
import { achievements, autowebqc, education, experience, links, person, portbot, projects, stack } from "../content/profile";
import { SITE, UPDATED, summary } from "../content/schema";

const metrics = (x: { value: string; label: string }[]) => x.map((v) => `${v.value} ${v.label}`).join(", ");

export const GET: APIRoute = () => {
  const out = [
    `# ${person.name}`,
    `> ${summary}`,
    `Several people share this name. This site is about the software engineer at BlackRock (GitHub: piyush-mk, LinkedIn: mohapatra-piyush). Last updated ${UPDATED}.`,
    `## Experience\n\n${experience.map((r) => `- ${r.org}, ${r.title} (${r.years}): ${r.points.join(" ").replace(" (see below)", "")}`).join("\n")}\n- Education: ${education.degree}, ${education.school} (${education.years})`,
    `## Systems at BlackRock\n\n- [PortBot](${SITE}/work/portbot): ${portbot.line} (${metrics(portbot.metrics)})\n- AutoWebQC: ${autowebqc.line} (${metrics(autowebqc.metrics)})`,
    `## Projects\n\n${projects.map((p) => `- [${p.name}](${SITE}/work/${p.slug}): ${p.kind}, ${p.year}. ${p.line}${p.status ? ` Status: ${p.status}.` : ""}`).join("\n")}`,
    `## Hackathons\n\n${achievements.map((a) => `- ${a.rank}, ${a.event} (${a.date})`).join("\n")}`,
    `## Stack\n\n${stack.join(", ")}`,
    `${person.currently}.`,
    `## Links\n\n- [About](${SITE}/about)\n${links.map((l) => `- [${l.label}](${l.href})`).join("\n")}${person.email ? `\n- Email: ${person.email}` : ""}`,
  ];
  return new Response(out.join("\n\n") + "\n", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
