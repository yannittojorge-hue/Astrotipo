// api/contador.js
// Cuántas personas hicieron el test (contactos de la lista de Astrotipo en Brevo),
// redondeado hacia abajo a la centena. Se guarda en caché un día.
export default async function handler(req, res) {
  const k = process.env.BREVO_API_KEY, id = Number(process.env.BREVO_LIST_ID);
  let n = 0;
  if (k && id) {
    try {
      const r = await fetch(`https://api.brevo.com/v3/contacts/lists/${id}`, { headers: { "api-key": k } });
      if (r.ok) { const j = await r.json(); n = Number(j.totalSubscribers || j.uniqueSubscribers || 0) + Number(j.totalBlacklisted || 0); }
    } catch {}
  }
  res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=86400");
  return res.status(200).json({ personas: Math.floor(n / 100) * 100 });
}
