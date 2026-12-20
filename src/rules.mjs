// Deterministic audit rules. These run with no API key and no network.
// Each finding: { listingId, type, severity, detail, suggestion }

const ABSURD_MATERIALS = [
  "grape leather", "mink fur", "donkey leather", "epr", "tencel denim",
  "ramie 100", "sheepskin leather", "nappa plant", "real cowhide",
];
const BRAND_TERMS = ["nike", "adidas", "gucci", "louis vuitton", "chanel", "supreme"];
const CATEGORY_WORDS = {
  hoodie: ["hoodie"], coat: ["coat"], jacket: ["jacket"], sweater: ["sweater"],
  cardigan: ["cardigan"], pants: ["pants", "trousers"], scarf: ["scarf"],
};

export function auditTitle(listing) {
  const findings = [];
  const title = String(listing.title ?? "").trim();
  const words = title.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length < 5) {
    findings.push(f(listing, "title-too-short", "high",
      `Title has only ${words.length} word(s): "${title}"`,
      "Expand to season + style + category + selling point (at least 5 words)."));
  }
  for (let i = 1; i < words.length; i++) {
    if (words[i] === words[i - 1]) {
      findings.push(f(listing, "title-repeated-word", "medium",
        `Repeated word "${words[i]}" in title (likely a dropped/merged word).`,
        "Remove the duplicate and re-read the full title before publishing."));
      break;
    }
  }
  const expected = CATEGORY_WORDS[listing.category] ?? [];
  if (expected.length && !expected.some((w) => words.includes(w))) {
    findings.push(f(listing, "title-missing-category", "high",
      `Title never names its category "${listing.category}".`,
      `Add the category word (${expected.join(" / ")}) so search can match it.`));
  }
  for (const brand of BRAND_TERMS) {
    if (title.toLowerCase().includes(brand)) {
      findings.push(f(listing, "title-brand-term", "critical",
        `Title contains brand term "${brand}".`,
        "Remove the brand name; brand-leaning titles risk delisting and penalties."));
    }
  }
  if (/\s{2,}/.test(title) || /[^\w\s%-]$/.test(title)) {
    findings.push(f(listing, "title-formatting", "low",
      "Title has double spaces or a dangling symbol.",
      "Clean up spacing/punctuation."));
  }
  return findings;
}

export function auditMaterial(listing) {
  const findings = [];
  const material = String(listing.material ?? "").trim();
  if (!material) {
    findings.push(f(listing, "material-missing", "high",
      "No material composition on the listing.",
      "Fill in the real fibre composition from the supplier sheet."));
    return findings;
  }
  const lower = material.toLowerCase();
  for (const absurd of ABSURD_MATERIALS) {
    if (lower.includes(absurd)) {
      findings.push(f(listing, "material-absurd", "critical",
        `Material "${material}" is not a real garment fibre.`,
        "Verify the true composition with the supplier; if it cannot be verified, delist and replace the product."));
    }
  }
  const percents = material.split("%").slice(0, -1)
    .map((part) => Number(part.trim().split(" ").pop()))
    .filter((n) => Number.isFinite(n));
  if (percents.length) {
    const sum = percents.reduce((a, b) => a + b, 0);
    if (Math.abs(sum - 100) > 0.5) {
      findings.push(f(listing, "material-percent-sum", "medium",
        `Material percentages add up to ${sum}%, not 100% ("${material}").`,
        "Correct the composition so the parts total 100%."));
    }
  } else {
    findings.push(f(listing, "material-no-percent", "medium",
      `Material "${material}" has no percentages.`,
      "Add fibre percentages, e.g. \"cotton 65%, polyester 35%\"."));
  }
  return findings;
}

export function auditPrice(listing) {
  const findings = [];
  const { cost, price } = listing;
  if (!(cost > 0) || !(price > 0)) {
    findings.push(f(listing, "price-missing", "critical",
      `Cost or price is missing/invalid (cost=${cost}, price=${price}).`,
      "Set both from the supplier sheet before selling."));
    return findings;
  }
  const ratio = price / cost;
  if (price <= cost) {
    findings.push(f(listing, "price-below-cost", "critical",
      `Price ${price} is at or below cost ${cost} — every sale loses money.`,
      "Raise the price above cost (target roughly 1.9x for this shop)."));
  } else if (ratio > 3) {
    findings.push(f(listing, "price-markup-extreme", "high",
      `Price ${price} is ${ratio.toFixed(1)}x cost ${cost}; likely a typo or wrong SKU price.`,
      "Check the SKU price against the supplier cost; expected markup is about 1.9x."));
  } else if (ratio < 1.2) {
    findings.push(f(listing, "price-margin-thin", "medium",
      `Price ${price} is only ${ratio.toFixed(2)}x cost ${cost}; margin will not cover fees/returns.`,
      "Raise toward the normal markup or drop the product."));
  }
  return findings;
}

export function auditSizes(listing) {
  if (!Array.isArray(listing.sizes) || listing.sizes.length === 0) {
    return [f(listing, "size-table-missing", "high",
      "No size options / size table on the listing.",
      "Add the supplier size table; never invent measurements for customers.")];
  }
  return [];
}

export function auditListing(listing) {
  return [
    ...auditTitle(listing),
    ...auditMaterial(listing),
    ...auditPrice(listing),
    ...auditSizes(listing),
  ];
}

function f(listing, type, severity, detail, suggestion) {
  return { listingId: listing.id, title: listing.title, type, severity, detail, suggestion };
}
