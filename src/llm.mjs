// Optional LLM summary. No key -> returns null and the rule-engine report
// stands on its own. This is the only network call in the project and it
// only happens when the operator explicitly provides a key.
export async function summarizeWithLlm(findings, env = process.env) {
  const key = env.LLM_API_KEY;
  if (!key || findings.length === 0) return null;
  const base = env.LLM_BASE_URL || "https://api.openai.com/v1";
  const model = env.LLM_MODEL || "gpt-4o-mini";
  try {
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Summarize e-commerce listing audit findings in one short paragraph for a shop owner. Be concrete, no fluff." },
          { role: "user", content: JSON.stringify(findings.slice(0, 50)) },
        ],
      }),
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  }
}
