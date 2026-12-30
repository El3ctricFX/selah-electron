// Link previews, ported from fetch_link_metadata in the old src-tauri/src/lib.rs
const HEADERS = {
  "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};
const request = (url, o = {}) => fetch(url, { ...o, headers: { ...HEADERS, ...o.headers }, signal: AbortSignal.timeout(15000) });

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", middot: "·" };
const decode = (s) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e) => {
  if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? all;
  const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : all;
});
const tags = (html, name) => (html.match(new RegExp(`<${name}\\b(?:"[^"]*"|'[^']*'|[^'">])*>`, "gi")) || []).map((tag) =>
Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)].map((m) => [m[1].toLowerCase(), decode(m[2] ?? m[3] ?? m[4])])));

function shorten(d) {
  if (!d) return null;
  const t = d.trim();
  if (t.length <= 300) return t;
  const stop = t.slice(0, 300).lastIndexOf(". ");
  return stop >= 0 ? t.slice(0, stop + 1) : t.slice(0, 280) + "…";
}

// The video page has the description and a thumbnail without black bars.
async function youtubePage(url) {
  const r = await request(url);
  if (!r.ok) return null;
  const metas = tags(await r.text(), "meta");
  const prop = (v) => metas.find((m) => m.property === v)?.content;
  const title = prop("og:title");
  const image = prop("og:image");
  const description = shorten(prop("og:description"));
  // consent and bot-check pages don't have all three
  if (!title || !image || !description || description.startsWith("Enjoy the videos and music you love")) return null;
  return { title, description, image, favicon: "https://www.youtube.com/favicon.ico" };
}

// Backup if the page can't be read: title and channel only.
async function youtube(url) {
  const r = await request("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(url));
  if (!r.ok) return null;
  const v = await r.json();
  if (!v.title) return null;
  return {
    title: v.title,
    description: null,
    image: v.thumbnail_url || null,
    favicon: "https://www.youtube.com/favicon.ico",
    meta: [v.author_name, "YouTube"].filter(Boolean).join(" · "),
  };
}

async function imdb(url) {
  const id = url.split("/title/")[1]?.split(/[/?#]/)[0];
  if (!id?.startsWith("tt")) return null;
  const query = `query TitleDetail($id: ID!) { title(id: $id) {
    titleText { text } releaseYear { year } runtime { seconds } ratingsSummary { aggregateRating }
    plot { plotText { plainText } } primaryImage { url }
    principalCredits { category { id } credits { name { nameText { text } } } } } }`;
    const r = await request("https://caching.graphql.imdb.com/", {
      method: "POST",
      headers: { accept: "application/graphql+json, application/json", "content-type": "application/json", origin: "https://www.imdb.com", referer: "https://www.imdb.com/", "x-imdb-client-name": "imdb-web-next", "x-imdb-user-language": "en-US", "x-imdb-user-country": "US" },
      body: JSON.stringify({ query, variables: { id } }),
    });
    if (!r.ok) return null;
    const t = (await r.json())?.data?.title;
  const title = t?.titleText?.text?.trim();
  if (!title) return null;

  const minutes = Math.floor((t.runtime?.seconds || 0) / 60);
  const h = Math.floor(minutes / 60), m = minutes % 60;
  const runtime = minutes ? [h && `${h}h`, m && `${m}m`].filter(Boolean).join(" ") : null;
  const rating = t.ratingsSummary?.aggregateRating;
  const cast = (t.principalCredits || []).filter((g) => g.category?.id === "cast")
  .flatMap((g) => g.credits || []).map((c) => c.name?.nameText?.text).filter(Boolean);
  return {
    title,
    description: shorten(t.plot?.plotText?.plainText?.trim() || (cast.length ? `Starring ${cast.join(", ")}` : null)),
    image: t.primaryImage?.url || null,
    favicon: "https://www.imdb.com/favicon.ico",
    meta: [t.releaseYear?.year, runtime, rating != null && `★ ${rating.toFixed(1)}`].filter(Boolean).join(" · ") || null,
  };
}

module.exports = async function linkMetadata(url) {
  if (!/^https?:/i.test(url)) throw new Error("Only web links");
  if (/^https?:\/\/((www|m|music)\.)?(youtube\.com|youtu\.be)\//i.test(url)) {
    const warn = (e) => (console.warn("YouTube lookup failed:", e.message), null);
    const found = (await youtubePage(url).catch(warn)) || (await youtube(url).catch(warn));
    if (found) return found;
  }
  if (url.includes("imdb.com/title/")) {
    const found = await imdb(url).catch((e) => (console.warn("IMDb lookup failed:", e.message), null));
    if (found) return found;
  }
  const html = await (await request(url)).text();
  // A bot-check page has nothing useful; let the card fall back to the address.
  if (/<title>just a moment|cf-browser-verification|cf_chl_opt|challenge-platform|__cf_chl_/i.test(html))
    return { title: null, description: null, image: null, favicon: new URL("/favicon.ico", url).href };

  const metas = tags(html, "meta"), links = tags(html, "link");
  const prop = (v) => metas.find((m) => m.property === v)?.content;
  const name = (v) => metas.find((m) => m.name === v)?.content;
  const abs = (v) => { try { return v ? new URL(v, url).href : null; } catch { return null; } };
  const title = prop("og:title") || name("twitter:title") || decode(html.match(/<title[^>]*>([^<]*)/i)?.[1] || "").trim();
  const icon = ["icon", "shortcut icon", "apple-touch-icon", "apple-touch-icon-precomposed"]
  .map((rel) => links.find((l) => l.rel === rel && l.href)).find(Boolean)?.href;
  return {
    title: title ? title.trim().replace(/ [-|] IMDb$/, "") : null,
    description: shorten(prop("og:description") || name("description") || name("twitter:description")),
    image: abs(prop("og:image") || name("twitter:image")),
    favicon: abs(icon || "/favicon.ico"),
  };
};
