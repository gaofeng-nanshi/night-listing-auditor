import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { auditListing, auditTitle, auditMaterial, auditPrice } from "../src/rules.mjs";

const clean = {
  id: "T-1", title: "Winter Korean hooded fleece hoodie women loose top",
  category: "hoodie", material: "cotton 65%, polyester 35%",
  cost: 20, price: 38, sizes: ["S", "M", "L"],
};

test("clean listing has no findings", () => {
  assert.deepEqual(auditListing(clean), []);
});

test("absurd material is critical", () => {
  const f = auditMaterial({ ...clean, material: "grape leather 100%" });
  assert.equal(f[0].type, "material-absurd");
  assert.equal(f[0].severity, "critical");
});

test("material percentages must sum to 100", () => {
  const f = auditMaterial({ ...clean, material: "cotton 50%, polyester 40%" });
  assert.ok(f.some((x) => x.type === "material-percent-sum"));
});

test("short title and brand term are flagged", () => {
  assert.ok(auditTitle({ ...clean, title: "coat women", category: "coat" })
    .some((x) => x.type === "title-too-short"));
  assert.ok(auditTitle({ ...clean, title: "Nike style winter fleece hoodie men warm top" })
    .some((x) => x.type === "title-brand-term"));
});

test("repeated word in title is flagged", () => {
  const f = auditTitle({ ...clean, title: "Winter Korean fleece hoodie women casual top top" });
  assert.ok(f.some((x) => x.type === "title-repeated-word"));
});

test("price below cost and extreme markup are flagged", () => {
  assert.ok(auditPrice({ ...clean, cost: 100, price: 90 })
    .some((x) => x.type === "price-below-cost"));
  assert.ok(auditPrice({ ...clean, cost: 10, price: 90 })
    .some((x) => x.type === "price-markup-extreme"));
});

test("missing size table is flagged", () => {
  assert.ok(auditListing({ ...clean, sizes: [] })
    .some((x) => x.type === "size-table-missing"));
});

test("sample catalog: known defects are found, clean ones pass", () => {
  const listings = JSON.parse(fs.readFileSync(new URL("../data/listings.json", import.meta.url), "utf8"));
  const byId = Object.fromEntries(listings.map((l) => [l.id, auditListing(l).map((f) => f.type)]));
  assert.deepEqual(byId["SKU-001"], []);
  assert.ok(byId["SKU-006"].includes("material-absurd")); // grape leather
  assert.ok(byId["SKU-010"].includes("size-table-missing"));
  assert.ok(byId["SKU-011"].includes("price-markup-extreme"));
  assert.ok(byId["SKU-013"].includes("title-too-short"));
  assert.ok(byId["SKU-020"].includes("price-below-cost"));
  assert.ok(byId["SKU-024"].includes("title-brand-term"));
});
