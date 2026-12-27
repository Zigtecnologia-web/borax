import {
  siAirtable,
  siAsana,
  siAtlassian,
  siBitbucket,
  siBox,
  siBrave,
  siCalendly,
  siClaude,
  siClickup,
  siCloudflare,
  siConfluence,
  siDatadog,
  siDiscord,
  siDocker,
  siDropbox,
  siFigma,
  siFirebase,
  siGit,
  siGithub,
  siGitlab,
  siGmail,
  siGooglecalendar,
  siGooglechrome,
  siGooglecloud,
  siGoogledocs,
  siGoogledrive,
  siGooglemaps,
  siGooglesheets,
  siGoogleslides,
  siGrafana,
  siHubspot,
  siHuggingface,
  siIntercom,
  siJira,
  siKubernetes,
  siLinear,
  siMiro,
  siMongodb,
  siMysql,
  siNetlify,
  siNotion,
  siNpm,
  siObsidian,
  siPagerduty,
  siPostgresql,
  siPuppeteer,
  siRedis,
  siSentry,
  siShopify,
  siStripe,
  siSupabase,
  siTodoist,
  siTrello,
  siVercel,
  siYoutube,
  siZapier,
  siZoom,
  type SimpleIcon,
} from "simple-icons";

// Ordem importa: o primeiro termo encontrado no nome vence
// (ex.: "Jira" antes de "Atlassian", "Google Drive" antes de "Google").
const known: [string, SimpleIcon][] = [
  ["jira", siJira],
  ["confluence", siConfluence],
  ["atlassian", siAtlassian],
  ["github", siGithub],
  ["gitlab", siGitlab],
  ["bitbucket", siBitbucket],
  ["gmail", siGmail],
  ["google calendar", siGooglecalendar],
  ["google drive", siGoogledrive],
  ["google docs", siGoogledocs],
  ["google sheets", siGooglesheets],
  ["google slides", siGoogleslides],
  ["google maps", siGooglemaps],
  ["google cloud", siGooglecloud],
  ["chrome", siGooglechrome],
  ["notion", siNotion],
  ["figma", siFigma],
  ["linear", siLinear],
  ["asana", siAsana],
  ["hubspot", siHubspot],
  ["intercom", siIntercom],
  ["box", siBox],
  ["postgres", siPostgresql],
  ["mysql", siMysql],
  ["mongo", siMongodb],
  ["redis", siRedis],
  ["supabase", siSupabase],
  ["firebase", siFirebase],
  ["sentry", siSentry],
  ["stripe", siStripe],
  ["vercel", siVercel],
  ["netlify", siNetlify],
  ["cloudflare", siCloudflare],
  ["docker", siDocker],
  ["kubernetes", siKubernetes],
  ["grafana", siGrafana],
  ["datadog", siDatadog],
  ["pagerduty", siPagerduty],
  ["trello", siTrello],
  ["dropbox", siDropbox],
  ["zapier", siZapier],
  ["airtable", siAirtable],
  ["discord", siDiscord],
  ["zoom", siZoom],
  ["clickup", siClickup],
  ["miro", siMiro],
  ["obsidian", siObsidian],
  ["todoist", siTodoist],
  ["calendly", siCalendly],
  ["shopify", siShopify],
  ["youtube", siYoutube],
  ["hugging", siHuggingface],
  ["puppeteer", siPuppeteer],
  ["brave", siBrave],
  ["npm", siNpm],
  ["claude", siClaude],
  ["git", siGit],
];

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

export function iconFor(...names: string[]) {
  const text = " " + names.map(normalize).join(" ") + " ";
  return known.find(([key]) => text.includes(" " + key))?.[1];
}

// Marcas quase pretas somem no tema escuro: usam a cor do texto.
const dark = (hex: string) => {
  const n = parseInt(hex, 16);
  const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b < 60;
};

/** Logo do serviço, com a inicial como alternativa. */
export function Logo({ names, size = 18 }: { names: string[]; size?: number }) {
  const icon = iconFor(...names);
  const initial = (names.find(Boolean) ?? "?").trim().charAt(0).toUpperCase();
  return (
    <span
      className="mcpLogo"
      aria-hidden="true"
      style={{ width: size + 8, height: size + 8 }}
    >
      {icon ? (
        <svg
          viewBox="0 0 24 24"
          width={size}
          height={size}
          fill={dark(icon.hex) ? "currentColor" : "#" + icon.hex}
        >
          <path d={icon.path} />
        </svg>
      ) : (
        <span style={{ fontSize: size * 0.7 }}>{initial}</span>
      )}
    </span>
  );
}
