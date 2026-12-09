// schema.org data built from profile.ts. Everything points at one Person @id so search engines
// can tell this Piyush Mohapatra apart from the others.
import { achievements, education, links, person, projects, type Project } from "./profile";

export const SITE = "https://piyushmoha.com";
export const UPDATED = "2026-12-09"; // bump when content changes; used for sitemap lastmod and dateModified
const id = `${SITE}/#person`;

export const summary =
  "Piyush Mohapatra is a software engineer at BlackRock in Bengaluru, India, building LLM agents and finance systems. Winner, Paytm x Sarvam AI Buildathon 2026.";

const photo = {
  "@type": "ImageObject", "@id": `${SITE}/#photo`, url: `${SITE}/piyush-mohapatra.jpg`, contentUrl: `${SITE}/piyush-mohapatra.jpg`,
  width: 740, height: 740, caption: `${person.name}, ${person.role} at BlackRock`, representativeOfPage: true,
};

const personNode = {
  "@type": "Person",
  "@id": id,
  name: person.name,
  givenName: person.first,
  familyName: person.last,
  alternateName: "piyush-mk",
  url: `${SITE}/`,
  image: photo,
  jobTitle: person.role,
  description: summary,
  disambiguatingDescription: `Software engineer at BlackRock, ${education.school} graduate (2025), creator of Advaita and InvoiceGuard.`,
  ...(person.email && { email: `mailto:${person.email}` }),
  worksFor: { "@type": "Organization", name: "BlackRock", url: "https://www.blackrock.com", sameAs: "https://en.wikipedia.org/wiki/BlackRock" },
  alumniOf: { "@type": "CollegeOrUniversity", name: education.school, sameAs: "https://en.wikipedia.org/wiki/Manipal_Institute_of_Technology" },
  address: { "@type": "PostalAddress", addressLocality: "Bengaluru", addressRegion: "Karnataka", addressCountry: "IN" },
  award: achievements.map((a) => `${a.rank}, ${a.event} (${a.date})`),
  knowsAbout: ["Software engineering", "LLM agents", "Voice AI", "Financial data systems", "Python", "TypeScript"],
  sameAs: links.map((l) => l.href),
};
const siteNode = { "@type": "WebSite", "@id": `${SITE}/#site`, url: `${SITE}/`, name: person.name, inLanguage: "en", publisher: { "@id": id } };
const graph = (...nodes: object[]) => ({ "@context": "https://schema.org", "@graph": nodes });
const page = (type: string, url: string, name: string) => ({
  "@type": type, "@id": `${url}#page`, url, name, dateModified: `${UPDATED}T00:00:00+05:30`, isPartOf: { "@id": `${SITE}/#site` }, mainEntity: { "@id": id }, primaryImageOfPage: { "@id": photo["@id"] },
});

export const homeSchema = graph(siteNode, personNode, page("ProfilePage", `${SITE}/`, `${person.name}, ${person.role} at BlackRock`));
export const aboutSchema = graph(siteNode, personNode, page("AboutPage", `${SITE}/about`, `About ${person.name}`));

export function workSchema(p: { slug: string; name: string; line: string; links?: Project["links"] }) {
  const url = `${SITE}/work/${p.slug}`;
  const same = (p.links ?? []).map((l) => l.href);
  return graph(
    siteNode,
    personNode,
    { "@type": "CreativeWork", "@id": `${url}#work`, url, name: p.name, abstract: p.line, creator: { "@id": id }, ...(same.length && { sameAs: same }) },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: person.name, item: `${SITE}/` },
        { "@type": "ListItem", position: 2, name: p.name, item: url },
      ],
    },
  );
}

export const pages = ["/", "/about", "/work/portbot", ...projects.map((p) => `/work/${p.slug}`)];
